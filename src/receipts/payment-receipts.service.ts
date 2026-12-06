import { Cron, CronExpression } from '@nestjs/schedule';
import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PaymentStatus, Prisma, Role } from '@prisma/client';
import { randomUUID } from 'crypto';
import { existsSync } from 'fs';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { readPrivateUpload, resolvePrivateUpload } from '../common/private-uploads';
import { removeStoredUpload, storePrivateBuffer } from '../common/upload-storage';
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

@Injectable()
export class PaymentReceiptsService {
    private readonly logger = new Logger(PaymentReceiptsService.name);

    constructor(private readonly prisma: PrismaService) {}

    async issueForPayment(paymentId: string): Promise<ReceiptSnapshot | null> {
        const existing = await this.prisma.paymentReceipt.findUnique({ where: { paymentId } });
        if (existing) return existing;

        const payment = await this.prisma.payment.findUnique({
            where: { id: paymentId },
            include: {
                student: { select: { id: true, email: true } },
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
        const pdf = await this.createPdf(snapshot);
        const storageKey = await storePrivateBuffer(
            RECEIPT_DIRECTORY,
            `${id}.pdf`,
            pdf,
            'application/pdf',
        );
        const deliveredAt = new Date();

        try {
            return await this.prisma.$transaction(async (tx) => {
                const receipt = await tx.paymentReceipt.create({
                    data: {
                        ...snapshot,
                        storageKey,
                        deliveredAt,
                    },
                });
                await tx.notification.create({
                    data: {
                        userId: payment.studentId,
                        type: 'payment.receipt-issued',
                        titleAr: 'سند الدفع جاهز',
                        titleEn: 'Your payment receipt is ready',
                        bodyAr: `تم إصدار سند دفع الدورة ${snapshot.courseTitleAr} بمبلغ ${this.formatAmount(payment.amount, payment.currency)}.`,
                        bodyEn: `Your receipt for ${snapshot.courseTitleEn} (${this.formatAmount(payment.amount, payment.currency)}) is ready to download.`,
                        data: {
                            paymentId: payment.id,
                            receiptId: receipt.id,
                            receiptNumber,
                        },
                        dedupeKey: `payment-receipt:${payment.id}`,
                    },
                });
                return receipt;
            });
        } catch (error) {
            await this.removeGeneratedFile(storageKey);
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                const racedReceipt = await this.prisma.paymentReceipt.findUnique({ where: { paymentId } });
                if (racedReceipt) return racedReceipt;
            }
            throw error;
        }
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
        const printer = new PdfPrinter({
            NotoSansArabic: {
                normal: fontPath,
                bold: fontPath,
                italics: fontPath,
                bolditalics: fontPath,
            },
        });
        const method = snapshot.paymentMethod || snapshot.paymentProvider;
        const details = [
            ['رقم السند', snapshot.receiptNumber],
            ['رقم عملية الدفع', snapshot.paymentId],
            ['المستفيد', snapshot.studentEmail],
            ['الدورة', snapshot.courseTitleAr],
            ['Course', snapshot.courseTitleEn],
            ...(snapshot.openingNameAr ? [['الدفعة', snapshot.openingNameAr]] : []),
            ...(snapshot.openingNameEn ? [['Cohort', snapshot.openingNameEn]] : []),
            ['طريقة الدفع', method],
            ['تاريخ السداد', new Intl.DateTimeFormat('ar-SA', {
                dateStyle: 'long',
                timeStyle: 'short',
                timeZone: 'UTC',
            }).format(snapshot.paidAt)],
        ];
        const definition: TDocumentDefinitions = {
            pageSize: 'A4',
            pageMargins: [46, 48, 46, 48],
            defaultStyle: { font: 'NotoSansArabic', fontSize: 10, color: '#17243b' },
            styles: {
                brand: { fontSize: 15, bold: true, color: '#102a43' },
                title: { fontSize: 22, bold: true, color: '#102a43', margin: [0, 5, 0, 0] },
                subtitle: { fontSize: 10, color: '#62748a', margin: [0, 3, 0, 0] },
                section: { fontSize: 12, bold: true, color: '#102a43', margin: [0, 24, 0, 10] },
                label: { bold: true, color: '#52657b' },
                amountLabel: { fontSize: 11, bold: true, color: '#ffffff' },
                amountValue: { fontSize: 23, bold: true, color: '#ffffff' },
                footnote: { fontSize: 9, color: '#62748a', lineHeight: 1.5 },
            },
            content: [
                {
                    columns: [
                        {
                            width: '*',
                            stack: [
                                { text: 'LaxaLab Academy', style: 'brand' },
                                { text: 'سند قبض قيمة دورة', style: 'title', alignment: 'right' },
                                { text: 'COURSE PAYMENT RECEIPT', style: 'subtitle' },
                            ],
                        },
                        {
                            width: 150,
                            stack: [
                                {
                                    text: 'مدفوع بالكامل  ·  PAID',
                                    alignment: 'center',
                                    color: '#087443',
                                    bold: true,
                                    fontSize: 10,
                                    margin: [0, 8, 0, 0],
                                    background: '#e8f7ef',
                                },
                                {
                                    text: snapshot.receiptNumber,
                                    alignment: 'center',
                                    fontSize: 9,
                                    color: '#52657b',
                                    margin: [0, 8, 0, 0],
                                },
                            ],
                        },
                    ],
                    columnGap: 18,
                },
                {
                    canvas: [{ type: 'line', x1: 0, y1: 0, x2: 503, y2: 0, lineWidth: 1.5, lineColor: '#d8a934' }],
                    margin: [0, 20, 0, 0],
                },
                { text: 'تفاصيل السداد  ·  PAYMENT DETAILS', style: 'section' },
                {
                    table: {
                        widths: [145, '*'],
                        body: details.map(([label, value]) => [
                            { text: label, style: 'label', alignment: 'right', margin: [0, 3, 0, 3] },
                            { text: value, alignment: 'left', margin: [0, 3, 0, 3] },
                        ]),
                    },
                    layout: {
                        hLineWidth: (index: number, node: { table: { body: unknown[] } }) =>
                            index === 0 || index === node.table.body.length ? 0 : 0.5,
                        vLineWidth: () => 0,
                        hLineColor: () => '#e4eaf0',
                        paddingLeft: () => 0,
                        paddingRight: () => 0,
                        paddingTop: () => 7,
                        paddingBottom: () => 7,
                    },
                },
                {
                    table: {
                        widths: ['*'],
                        body: [[{
                            stack: [
                                { text: 'إجمالي المبلغ المستلم  ·  TOTAL PAID', style: 'amountLabel', alignment: 'center' },
                                {
                                    text: `${this.formatAmount(snapshot.amount, snapshot.currency)} ${snapshot.currency}`,
                                    style: 'amountValue',
                                    alignment: 'center',
                                    margin: [0, 7, 0, 0],
                                },
                            ],
                            fillColor: '#102a43',
                            margin: [12, 12, 12, 12],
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
                    margin: [0, 24, 0, 0],
                },
                {
                    text: [
                        { text: 'يُثبت هذا السند استلام المبلغ الموضح أعلاه مقابل قيمة الدورة. وهو سند دفع وليس فاتورة ضريبية.\\n', fontSize: 9 },
                        { text: 'This receipt confirms payment for the course listed above. It is a payment receipt, not a tax invoice.', fontSize: 8 },
                    ],
                    style: 'footnote',
                    alignment: 'center',
                    margin: [0, 25, 0, 0],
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

    private formatAmount(amount: Prisma.Decimal, currency: string) {
        return new Intl.NumberFormat('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(Number(amount)) + ` ${currency}`;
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
