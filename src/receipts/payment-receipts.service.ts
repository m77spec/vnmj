import { Cron, CronExpression } from '@nestjs/schedule';
import {
    ConflictException,
    ForbiddenException,
    Injectable,
    Logger,
    NotFoundException,
    OnModuleDestroy,
    ServiceUnavailableException,
} from '@nestjs/common';
import { PaymentStatus, Prisma, Role } from '@prisma/client';
import { randomUUID } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { Browser, chromium } from 'playwright-core';
import { PrismaService } from '../prisma/prisma.service';
import { removeStoredUpload, replacePrivateBuffer, storePrivateBuffer } from '../common/upload-storage';
import { EmailService } from '../email/email.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { buildReceiptInvoiceHtml } from './receipt-invoice.template';
import { getReceiptStudentName } from './student-name';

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

const RECEIPT_DIRECTORY = 'private/payment-receipts';
const FONT_ASSETS = {
    cairoRegular: 'Cairo-Regular.ttf',
    cairoSemiBold: 'Cairo-SemiBold.ttf',
    cairoBold: 'Cairo-Bold.ttf',
};
const CURRENCY_NAMES: Record<string, string> = {
    SAR: 'ريال سعودي',
    YER: 'ريال يمني',
    USD: 'دولار أمريكي',
    EUR: 'يورو',
    AED: 'درهم إماراتي',
    KWD: 'دينار كويتي',
};

@Injectable()
export class PaymentReceiptsService implements OnModuleDestroy {
    private readonly logger = new Logger(PaymentReceiptsService.name);
    private browserPromise: Promise<Browser> | null = null;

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
            select: {
                id: true,
                status: true,
                paidAt: true,
                reviewedAt: true,
                updatedAt: true,
                studentId: true,
                amount: true,
                currency: true,
                method: true,
                provider: true,
                couponCode: true,
                student: { select: { id: true, email: true, metadata: true } },
                opening: {
                    select: {
                        nameAr: true,
                        nameEn: true,
                        price: true,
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
        const pdf = await this.createPdf({
            ...snapshot,
            studentName,
            studentPhone: this.getStudentPhone(payment.student.metadata),
            openingPrice: payment.opening.price,
            couponCode: payment.couponCode,
        });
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
        const receipt = await this.prisma.paymentReceipt.findUnique({
            where: { id },
            include: {
                student: { select: { metadata: true } },
                payment: { select: { couponCode: true, opening: { select: { price: true } } } },
            },
        });
        if (!receipt) throw new NotFoundException('Payment receipt not found');
        if (role === Role.STUDENT && receipt.studentId !== requesterId) {
            throw new ForbiddenException('You can only download your own payment receipts');
        }
        const pdf = await this.createPdf({
            ...receipt,
            studentName: this.getStudentName(receipt.student.metadata),
            studentPhone: this.getStudentPhone(receipt.student.metadata),
            openingPrice: receipt.payment.opening.price,
            couponCode: receipt.payment.couponCode,
        });
        await replacePrivateBuffer(receipt.storageKey, pdf, 'application/pdf');
        return { receipt, pdf };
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

        const receipt = await this.prisma.paymentReceipt.findUnique({
            where: { id },
            include: {
                student: { select: { metadata: true } },
                payment: { select: { couponCode: true, opening: { select: { price: true } } } },
            },
        });
        if (!receipt) throw new NotFoundException('Payment receipt not found');
        try {
            const pdf = await this.createPdf({
                ...receipt,
                studentName: this.getStudentName(receipt.student.metadata),
                studentPhone: this.getStudentPhone(receipt.student.metadata),
                openingPrice: receipt.payment.opening.price,
                couponCode: receipt.payment.couponCode,
            });
            await replacePrivateBuffer(receipt.storageKey, pdf, 'application/pdf');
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
        studentPhone: string;
        courseTitleAr: string;
        courseTitleEn: string;
        openingNameAr: string | null;
        openingNameEn: string | null;
        amount: Prisma.Decimal;
        openingPrice: Prisma.Decimal;
        couponCode: string | null;
        currency: string;
        paymentMethod: string | null;
        paymentProvider: string;
        paidAt: Date;
    }): Promise<Buffer> {
        const findAsset = (filename: string) => [
            join(process.cwd(), 'receipt-assets', filename),
            join(process.cwd(), 'src', 'receipts', 'assets', filename),
        ].find((path) => existsSync(path));
        const readAsset = (filename: string) => {
            const path = findAsset(filename);
            if (!path) throw new Error(`The bundled receipt asset ${filename} is missing`);
            return readFileSync(path, 'utf8');
        };
        const readFontAsset = (filename: string) => {
            const path = findAsset(filename);
            if (!path) throw new Error(`The bundled receipt font ${filename} is missing`);
            return readFileSync(path);
        };
        const hasDiscount = Boolean(snapshot.couponCode)
            && snapshot.openingPrice.greaterThan(snapshot.amount);
        const formatDate = new Intl.DateTimeFormat('ar-SA', {
            dateStyle: 'long',
            timeZone: 'Asia/Riyadh',
        });
        const currencyName = CURRENCY_NAMES[snapshot.currency.toUpperCase()]
            ?? snapshot.currency.toUpperCase();
        const html = buildReceiptInvoiceHtml({
            receiptNumber: snapshot.receiptNumber,
            paymentId: snapshot.paymentId,
            studentName: snapshot.studentName,
            studentEmail: snapshot.studentEmail,
            studentPhone: snapshot.studentPhone || 'غير مسجل',
            courseTitleAr: snapshot.courseTitleAr,
            courseDescription: snapshot.openingNameAr || 'برنامج تدريبي',
            paymentMethod: this.formatPaymentMethod(snapshot.paymentMethod, snapshot.paymentProvider),
            issuedAt: formatDate.format(snapshot.paidAt),
            amount: this.formatAmount(snapshot.amount),
            subtotal: this.formatAmount(hasDiscount ? snapshot.openingPrice : snapshot.amount),
            discount: hasDiscount
                ? this.formatAmount(snapshot.openingPrice.minus(snapshot.amount))
                : null,
            currencyName,
        }, {
            logoSvg: readAsset('LaxaLab_LAXA_Mark_Primary.svg'),
            sealSvg: readAsset('LaxaLab_Academy_Seal.svg'),
            cairoRegular: readFontAsset(FONT_ASSETS.cairoRegular),
            cairoSemiBold: readFontAsset(FONT_ASSETS.cairoSemiBold),
            cairoBold: readFontAsset(FONT_ASSETS.cairoBold),
        });
        const executablePath = [
            process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
            process.env.CHROMIUM_PATH,
            process.platform === 'win32' && process.env.ProgramFiles
                ? join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe')
                : undefined,
            process.platform === 'win32' && process.env['ProgramFiles(x86)']
                ? join(process.env['ProgramFiles(x86)']!, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
                : undefined,
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
        ].find((path) => path && existsSync(path));
        if (!executablePath) throw new Error('Chromium is required to generate payment receipt PDFs');

        const browser = await this.getBrowser(executablePath);
        const page = await browser.newPage();
        try {
            await page.setContent(html, { waitUntil: 'load', timeout: 30_000 });
            const fontsReady = await page.evaluate(async () => {
                await document.fonts.ready;
                return ['400', '600', '700'].every((weight) => document.fonts.check(`${weight} 12px Cairo`));
            });
            if (!fontsReady) throw new Error('Cairo Arabic fonts could not be loaded for the receipt');

            const pdf = await page.pdf({
                format: 'A4',
                printBackground: true,
                preferCSSPageSize: true,
                margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
            });
            return Buffer.from(pdf);
        } finally {
            await page.close();
        }
    }

    private async getBrowser(executablePath: string): Promise<Browser> {
        if (!this.browserPromise) {
            this.browserPromise = chromium.launch({
                executablePath,
                headless: true,
                args: ['--no-sandbox', '--disable-dev-shm-usage'],
            });
        }
        try {
            return await this.browserPromise;
        } catch (error) {
            this.browserPromise = null;
            throw error;
        }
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
        return getReceiptStudentName(metadata);
    }

    private getStudentPhone(metadata: Prisma.JsonValue | null): string {
        if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return '';
        const phone = metadata.phone;
        return typeof phone === 'string' ? phone.trim() : '';
    }

    async onModuleDestroy() {
        if (!this.browserPromise) return;
        const browser = await this.browserPromise;
        await browser.close();
        this.browserPromise = null;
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
