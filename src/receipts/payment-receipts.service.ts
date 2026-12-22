import { Cron, CronExpression } from '@nestjs/schedule';
import {
    ConflictException,
    ForbiddenException,
    Injectable,
    Logger,
    NotFoundException,
    ServiceUnavailableException,
} from '@nestjs/common';
import { PaymentStatus, Prisma, Role } from '@prisma/client';
import { randomUUID } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { readPrivateUpload, resolvePrivateUpload } from '../common/private-uploads';
import { removeStoredUpload, storePrivateBuffer } from '../common/upload-storage';
import { EmailService } from '../email/email.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { TDocumentDefinitions } from 'pdfmake/interfaces';

interface ReceiptSnapshot {
    id: string;
    receiptNumber: string;
    paymentId: string;
    studentId: string;
    studentEmail: string;
    courseTitleAr: string;
    courseTitleEn: string;
    openingNameAr: string | null;
    openingNameEn: string | null;
    amount: Prisma.Decimal;
    currency: string;
    paymentMethod: string | null;
    paymentProvider: string;
    paidAt: Date;
    storageKey: string;
    deliveredAt: Date;
    createdAt: Date;
}

interface PdfPrinter {
    createPdfKitDocument(definition: TDocumentDefinitions): NodeJS.ReadableStream & { end(): void };
}

interface PdfPrinterConstructor {
    new(fonts: Record<string, { normal: string; bold: string; italics: string; bolditalics: string }>): PdfPrinter;
}

const PdfPrinter = require('pdfmake') as PdfPrinterConstructor;
const RECEIPT_DIRECTORY = 'private/payment-receipts';
const FONT_PATHS = [
    join(process.cwd(), 'receipt-assets', 'NotoSansArabic.ttf'),
    join(process.cwd(), 'src', 'receipts', 'assets', 'NotoSansArabic.ttf'),
];
const LOGO_PATHS = [
    join(process.cwd(), 'receipt-assets', 'LaxaLab_LAXA_Mark_Primary.svg'),
    join(process.cwd(), 'src', 'receipts', 'assets', 'LaxaLab_LAXA_Mark_Primary.svg'),
];
const SEAL_PATHS = [
    join(process.cwd(), 'receipt-assets', 'LaxaLab_Academy_Seal.svg'),
    join(process.cwd(), 'src', 'receipts', 'assets', 'LaxaLab_Academy_Seal.svg'),
];

@Injectable()
export class PaymentReceiptsService {
    private readonly logger = new Logger(PaymentReceiptsService.name);

    constructor(
        private readonly prisma: PrismaService,
        private readonly email: EmailService,
        private readonly whatsapp: WhatsAppService,
    ) {}

    async issueForPayment(paymentId: string): Promise<ReceiptSnapshot | null> {
        const existing = await this.prisma.paymentReceipt.findUnique({ where: { paymentId } });
        if (existing) return existing;

        const payment = await this.prisma.payment.findUnique({
            where: { id: paymentId },
            include: {
                student: { select: { id: true, email: true, metadata: true } },
                opening: {
                    select: {
                        nameAr: true,
                        nameEn: true,
                        course: { select: { titleAr: true, titleEn: true } },
                    },
                },
                gateway: { select: { name: true } },
            },
        });
        if (!payment || payment.status !== PaymentStatus.PAID) return null;

        const paidAt = payment.paidAt ?? payment.reviewedAt ?? payment.updatedAt;
        const id = randomUUID();
        const datePart = paidAt.toISOString().slice(0, 10).replace(/-/g, '');
        const receiptNumber = `RCT-${datePart}-${id.slice(0, 8).toUpperCase()}`;
        const paymentMethod = payment.method || payment.gateway?.name || payment.provider;
        const studentName = this.getStudentName(payment.student.metadata);
        const snapshot = {
            id,
            receiptNumber,
            paymentId: payment.id,
            studentId: payment.studentId,
            studentEmail: payment.student.email,
            courseTitleAr: payment.opening.course.titleAr,
            courseTitleEn: payment.opening.course.titleEn,
            openingNameAr: payment.opening.nameAr,
            openingNameEn: payment.opening.nameEn,
            amount: payment.amount,
            currency: payment.currency,
            paymentMethod,
            paymentProvider: payment.provider,
            paidAt,
        };
        const pdf = await this.createPdf({ ...snapshot, studentName });
        const storageKey = await storePrivateBuffer(
            RECEIPT_DIRECTORY,
            `${id}.pdf`,
            pdf,
            'application/pdf',
        );
        const deliveredAt = new Date();

        let receipt: ReceiptSnapshot;
        try {
            receipt = await this.prisma.$transaction(async (tx) => {
                const created = await tx.paymentReceipt.create({
                    data: { ...snapshot, storageKey, deliveredAt },
                });
                await tx.notification.create({
                    data: {
                        userId: payment.studentId,
                        type: 'payment.receipt-issued',
                        titleAr: 'سند الدفع جاهز',
                        titleEn: 'Your payment receipt is ready',
                        bodyAr: `تم إصدار سند دفع الدورة ${snapshot.courseTitleAr} بمبلغ ${this.formatAmount(payment.amount)} ${payment.currency}.`,
                        bodyEn: `Your receipt for ${snapshot.courseTitleEn} (${this.formatAmount(payment.amount)} ${payment.currency}) is ready to download.`,
                        data: { paymentId: payment.id, receiptId: created.id, receiptNumber },
                        dedupeKey: `payment-receipt:${payment.id}`,
                    },
                });
                return created;
            });
        } catch (error) {
            await this.removeGeneratedFile(storageKey);
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                const racedReceipt = await this.prisma.paymentReceipt.findUnique({ where: { paymentId } });
                if (racedReceipt) {
                    await this.deliverReceiptChannels(racedReceipt);
                    return (await this.prisma.paymentReceipt.findUnique({ where: { id: racedReceipt.id } })) ?? racedReceipt;
                }
            }
            throw error;
        }
        await this.deliverReceiptChannels(receipt);
        return (await this.prisma.paymentReceipt.findUnique({ where: { id: receipt.id } })) ?? receipt;
    }

    async myReceipts(studentId: string) {
        await this.issueMissingReceipts({ studentId });
        return this.prisma.paymentReceipt.findMany({
            where: { studentId },
            orderBy: { paidAt: 'desc' },
            take: 100,
            select: {
                id: true,
                receiptNumber: true,
                paymentId: true,
                studentEmail: true,
                courseTitleAr: true,
                courseTitleEn: true,
                openingNameAr: true,
                openingNameEn: true,
                amount: true,
                currency: true,
                paymentMethod: true,
                paymentProvider: true,
                paidAt: true,
                deliveredAt: true,
                createdAt: true,
            },
        });
    }

    async adminList() {
        await this.issueMissingReceipts();
        return this.prisma.paymentReceipt.findMany({
            orderBy: { paidAt: 'desc' },
            take: 200,
            include: {
                student: { select: { id: true, email: true } },
            },
        });
    }

    async resendEmail(id: string) {
        const receipt = await this.prisma.paymentReceipt.findUnique({ where: { id } });
        if (!receipt) throw new NotFoundException('Payment receipt not found');
        const result = await this.deliverReceiptEmail(id, true);
        if (result === 'busy') throw new ConflictException('Receipt email delivery is already in progress');
        if (result === 'failed') {
            throw new ServiceUnavailableException('Could not send the payment receipt email. Check the delivery error and try again.');
        }
        return this.prisma.paymentReceipt.findUnique({ where: { id } });
    }

    async getPdf(id: string, requesterId: string, role: Role) {
        const receipt = await this.prisma.paymentReceipt.findUnique({ where: { id } });
        if (!receipt) throw new NotFoundException('Payment receipt not found');
        if (role === Role.STUDENT && receipt.studentId !== requesterId) {
            throw new ForbiddenException('You can only download your own payment receipts');
        }
        const path = await resolvePrivateUpload(receipt.storageKey, ['payment-receipts']);
        return { receipt, pdf: await readPrivateUpload(path) };
    }

    @Cron(CronExpression.EVERY_MINUTE)
    async retryMissingReceipts() {
        await this.issueMissingReceipts();
        await this.retryUndeliveredReceiptEmails();
    }

    private async deliverReceiptEmail(id: string, force = false): Promise<'sent' | 'already-sent' | 'busy' | 'failed'> {
        const now = new Date();
        const retryBefore = new Date(now.getTime() - 5 * 60_000);
        const staleClaimBefore = new Date(now.getTime() - 10 * 60_000);
        const claim = await this.prisma.paymentReceipt.updateMany({
            where: {
                id,
                ...(force ? {} : {
                    emailSentAt: null,
                    OR: [
                        { emailLastAttemptAt: null },
                        { emailLastAttemptAt: { lt: retryBefore } },
                    ],
                }),
                AND: [{
                    OR: [
                        { emailClaimedAt: null },
                        { emailClaimedAt: { lt: staleClaimBefore } },
                    ],
                }],
            },
            data: {
                emailClaimedAt: now,
                emailLastAttemptAt: now,
                emailAttempts: { increment: 1 },
            },
        });
        if (claim.count !== 1) {
            const current = await this.prisma.paymentReceipt.findUnique({
                where: { id },
                select: { emailSentAt: true },
            });
            return current?.emailSentAt && !force ? 'already-sent' : 'busy';
        }

        const receipt = await this.prisma.paymentReceipt.findUnique({ where: { id } });
        if (!receipt) throw new NotFoundException('Payment receipt not found');
        try {
            const path = await resolvePrivateUpload(receipt.storageKey, ['payment-receipts']);
            const pdf = await readPrivateUpload(path);
            const sent = await this.email.sendPaymentReceipt(receipt.studentEmail, {
                receiptNumber: receipt.receiptNumber,
                courseTitleAr: receipt.courseTitleAr,
                courseTitleEn: receipt.courseTitleEn,
                amount: `${this.formatAmount(receipt.amount)} ${receipt.currency}`,
                currency: receipt.currency,
                paidAt: new Intl.DateTimeFormat('ar-SA', {
                    dateStyle: 'long',
                    timeStyle: 'short',
                    timeZone: 'UTC',
                }).format(receipt.paidAt),
            }, pdf);
            if (!sent) throw new Error('Configured email provider did not accept the message');
        } catch (error) {
            await this.prisma.paymentReceipt.update({
                where: { id },
                data: {
                    emailClaimedAt: null,
                    emailLastError: (error instanceof Error ? error.message : String(error)).slice(0, 2000),
                },
            });
            this.logger.error(
                `Could not email payment receipt ${receipt.receiptNumber} to ${receipt.studentEmail}`,
                error instanceof Error ? error.stack : String(error),
            );
            return 'failed';
        }

        await this.prisma.paymentReceipt.update({
            where: { id },
            data: { emailSentAt: new Date(), emailClaimedAt: null, emailLastError: null },
        });
        return 'sent';
    }

    private async deliverReceiptChannels(receipt: ReceiptSnapshot) {
        await this.deliverReceiptEmail(receipt.id);
        try {
            await this.whatsapp.enqueuePaymentReceipt({
                id: receipt.id,
                receiptNumber: receipt.receiptNumber,
                studentEmail: receipt.studentEmail,
                courseTitleAr: receipt.courseTitleAr,
                courseTitleEn: receipt.courseTitleEn,
                amount: receipt.amount,
                currency: receipt.currency,
                storageKey: receipt.storageKey,
            });
        } catch (error) {
            this.logger.error(
                `Could not queue WhatsApp delivery for payment receipt ${receipt.receiptNumber}`,
                error instanceof Error ? error.stack : String(error),
            );
        }
    }

    private async retryUndeliveredReceiptEmails() {
        const retryBefore = new Date(Date.now() - 5 * 60_000);
        const staleClaimBefore = new Date(Date.now() - 10 * 60_000);
        const receipts = await this.prisma.paymentReceipt.findMany({
            where: {
                emailSentAt: null,
                OR: [
                    { emailLastAttemptAt: null },
                    { emailLastAttemptAt: { lt: retryBefore } },
                ],
                AND: [{
                    OR: [
                        { emailClaimedAt: null },
                        { emailClaimedAt: { lt: staleClaimBefore } },
                    ],
                }],
            },
            orderBy: { createdAt: 'asc' },
            take: 25,
            select: { id: true },
        });
        for (const receipt of receipts) {
            try {
                await this.deliverReceiptEmail(receipt.id);
            } catch (error) {
                this.logger.error(
                    `Could not retry payment receipt email ${receipt.id}`,
                    error instanceof Error ? error.stack : String(error),
                );
            }
        }
    }

    private async issueMissingReceipts(where: { studentId?: string } = {}) {
        const payments = await this.prisma.payment.findMany({
            where: {
                ...where,
                status: PaymentStatus.PAID,
                receipt: { is: null },
            },
            orderBy: { paidAt: 'asc' },
            take: 25,
            select: { id: true },
        });
        for (const payment of payments) {
            try {
                await this.issueForPayment(payment.id);
            } catch (error) {
                this.logger.error(
                    `Could not issue receipt for paid payment ${payment.id}`,
                    error instanceof Error ? error.stack : String(error),
                );
            }
        }
    }

    private async createPdf(snapshot: {
        receiptNumber: string;
        paymentId: string;
        studentEmail: string;
        studentName: string;
        courseTitleAr: string;
        courseTitleEn: string;
        openingNameAr: string | null;
        openingNameEn: string | null;
        amount: Prisma.Decimal;
        currency: string;
        paymentMethod: string | null;
        paymentProvider: string;
        paidAt: Date;
    }): Promise<Buffer> {
        const fontPath = FONT_PATHS.find((path) => existsSync(path));
        if (!fontPath) throw new Error('The bundled Arabic receipt font is missing');
        const logoPath = LOGO_PATHS.find((path) => existsSync(path));
        if (!logoPath) throw new Error('The bundled receipt logo is missing');
        const sealPath = SEAL_PATHS.find((path) => existsSync(path));
        if (!sealPath) throw new Error('The bundled academy receipt seal is missing');
        const printer = new PdfPrinter({
            NotoSansArabic: {
                normal: fontPath,
                bold: fontPath,
                italics: fontPath,
                bolditalics: fontPath,
            },
        });
        const logoSvg = readFileSync(logoPath, 'utf8');
        const sealSvg = readFileSync(sealPath, 'utf8');
        const method = this.formatPaymentMethod(snapshot.paymentMethod, snapshot.paymentProvider);
        const details: Array<[string, string, 'left' | 'right']> = [
            ['اسم المستفيد', snapshot.studentName, 'right'],
            ['البريد الإلكتروني', snapshot.studentEmail, 'left'],
            ['رقم عملية الدفع', snapshot.paymentId, 'left'],
            ['البرنامج التدريبي', snapshot.courseTitleAr, 'right'],
            ...(snapshot.openingNameAr ? [['المجموعة التدريبية', snapshot.openingNameAr, 'right'] as [string, string, 'left' | 'right']] : []),
            ['وسيلة الدفع', method, 'right'],
            ['تاريخ السداد', new Intl.DateTimeFormat('ar-SA', {
                dateStyle: 'long',
                timeStyle: 'short',
                timeZone: 'Asia/Riyadh',
            }).format(snapshot.paidAt), 'right'],
        ];
        const definition: TDocumentDefinitions = {
            pageSize: 'A4',
            pageMargins: [42, 38, 42, 48],
            defaultStyle: { font: 'NotoSansArabic', fontSize: 10, color: '#17243b' },
            styles: {
                brand: { fontSize: 17, bold: true, color: '#12305a' },
                brandSubtitle: { fontSize: 8, color: '#62748a', margin: [0, 3, 0, 0] },
                title: { fontSize: 21, bold: true, color: '#12305a', margin: [0, 12, 0, 0] },
                section: { fontSize: 12, bold: true, color: '#12305a', margin: [0, 18, 0, 9] },
                label: { fontSize: 9, bold: true, color: '#12305a' },
                amountLabel: { fontSize: 11, bold: true, color: '#e8d4a3' },
                amountValue: { fontSize: 24, bold: true, color: '#ffffff' },
                footnote: { fontSize: 8, color: '#62748a', lineHeight: 1.5 },
            },
            footer: (currentPage, pageCount) => ({
                columns: [
                    { text: `صفحة ${currentPage} من ${pageCount}`, alignment: 'left' },
                    { text: 'LaxaLab Academy  ·  سند قبض', alignment: 'right' },
                ],
                fontSize: 7,
                color: '#7b8a9b',
                margin: [44, 0, 44, 22],
            }),
            content: [
                {
                    columns: [
                        {
                            width: 132,
                            table: {
                                widths: ['*'],
                                body: [[{
                                    stack: [
                                        { text: 'تم السداد', alignment: 'center', color: '#087443', bold: true, fontSize: 12 },
                                        { text: 'حالة الدفع: مكتمل', alignment: 'center', color: '#52657b', fontSize: 8, margin: [0, 5, 0, 8] },
                                        { text: snapshot.receiptNumber, alignment: 'center', fontSize: 8, color: '#52657b' },
                                    ],
                                    fillColor: '#f0f7f2',
                                    margin: [8, 10, 8, 10],
                                }]],
                            },
                            layout: { hLineWidth: () => 0, vLineWidth: () => 0 },
                        },
                        {
                            width: '*',
                            stack: [{
                                columns: [
                                    {
                                        width: '*',
                                        stack: [
                                            { text: 'LaxaLab Academy', style: 'brand', alignment: 'right' },
                                            { text: 'منصة التعليم والتدريب', style: 'brandSubtitle', alignment: 'right' },
                                            { text: 'سند قبض إلكتروني', style: 'title', alignment: 'right' },
                                        ],
                                    },
                                    { svg: logoSvg, width: 48, margin: [10, 0, 0, 0] },
                                ],
                                columnGap: 4,
                            }],
                        },
                    ],
                    columnGap: 16,
                },
                {
                    canvas: [{ type: 'line', x1: 0, y1: 0, x2: 507, y2: 0, lineWidth: 2, lineColor: '#c6a15b' }],
                    margin: [0, 17, 0, 0],
                },
                { text: 'بيانات عملية الدفع', style: 'section', alignment: 'right' },
                {
                    table: {
                        widths: ['*', 145],
                        body: details.map(([labelAr, value, valueAlignment]) => [
                            { text: value, alignment: valueAlignment, margin: [9, 7, 9, 7] },
                            {
                                text: labelAr,
                                style: 'label',
                                alignment: 'right',
                                fillColor: '#f5f7fa',
                                margin: [7, 7, 7, 7],
                            },
                        ]),
                    },
                    layout: {
                        hLineWidth: () => 0.5,
                        vLineWidth: () => 0,
                        hLineColor: () => '#e7ebf0',
                        paddingLeft: () => 0,
                        paddingRight: () => 0,
                        paddingTop: () => 0,
                        paddingBottom: () => 0,
                    },
                },
                {
                    table: {
                        widths: ['*'],
                        body: [[{
                            stack: [
                                { text: 'المبلغ الإجمالي المستلم', style: 'amountLabel', alignment: 'center' },
                                {
                                    text: this.formatCurrency(snapshot.amount, snapshot.currency),
                                    style: 'amountValue',
                                    alignment: 'center',
                                    margin: [0, 7, 0, 0],
                                },
                            ],
                            fillColor: '#102a43',
                            margin: [10, 8, 10, 8],
                        }]],
                    },
                    layout: {
                        hLineWidth: () => 0,
                        vLineWidth: () => 0,
                        paddingLeft: () => 0,
                        paddingRight: () => 0,
                        paddingTop: () => 0,
                        paddingBottom: () => 0,
                    },
                    margin: [0, 8, 0, 0],
                },
                {
                    columns: [
                        {
                            width: '*',
                            text: 'هذا السند إثبات استلام للمبلغ الموضح مقابل البرنامج التدريبي، ولا يُعد فاتورة ضريبية.',
                            style: 'footnote',
                            alignment: 'right',
                            margin: [0, 23, 12, 0],
                        },
                        { svg: sealSvg, width: 88, alignment: 'right' },
                    ],
                    columnGap: 8,
                    margin: [0, 8, 0, 0],
                },
            ],
        };

        const document = printer.createPdfKitDocument(definition);
        return new Promise<Buffer>((resolve, reject) => {
            const chunks: Buffer[] = [];
            document.on('data', (chunk: Buffer | Uint8Array) => {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            });
            document.on('error', reject);
            document.on('end', () => resolve(Buffer.concat(chunks)));
            document.end();
        });
    }

    private formatAmount(amount: Prisma.Decimal) {
        return new Intl.NumberFormat('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(Number(amount));
    }

    private formatPaymentMethod(method: string | null, provider: string) {
        const normalizedMethod = method?.trim().toUpperCase();
        if (normalizedMethod === 'RECEIPT') return 'إيصال دفع';
        if (normalizedMethod === 'MANUAL' || provider.toUpperCase() === 'MANUAL') return 'دفع يدوي';
        if (normalizedMethod === 'STRIPE' || provider.toUpperCase() === 'STRIPE') return 'بطاقة إلكترونية';

        const customMethod = method?.trim();
        if (customMethod && /[\u0600-\u06FF]/.test(customMethod)) return customMethod;
        return 'دفع إلكتروني';
    }

    private getStudentName(metadata: Prisma.JsonValue | null) {
        if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return 'غير مسجل';

        for (const key of ['nameAr', 'fullName', 'nameEn'] as const) {
            const name = metadata[key];
            if (typeof name === 'string' && name.trim()) return name.trim();
        }

        return 'غير مسجل';
    }

    private formatCurrency(amount: Prisma.Decimal, currency: string) {
        return new Intl.NumberFormat('ar-SA', {
            style: 'currency',
            currency,
            currencyDisplay: 'name',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(Number(amount));
    }

    private async removeGeneratedFile(storageKey: string) {
        try {
            await removeStoredUpload(storageKey);
        } catch (error) {
            this.logger.error(
                `Could not remove unreferenced payment receipt file ${storageKey}`,
                error instanceof Error ? error.stack : String(error),
            );
        }
    }
}
