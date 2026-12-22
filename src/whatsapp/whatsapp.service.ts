import { BadGatewayException, BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { CourseInterestStatus, EnrollmentStatus, Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { readPrivateUpload, resolvePrivateUpload } from '../common/private-uploads';

type AudienceSegment = 'students' | 'interested';
type AudienceRecipient = { id: string; name: string; phoneNumber: string; course: string };

function normalizePhone(value: string): string | null {
    const digits = value.trim().replace(/[\s()-]/g, '').replace(/^\+/, '');
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

function metadataRecord(value: Prisma.JsonValue | null): Record<string, Prisma.JsonValue> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, Prisma.JsonValue>
        : {};
}

function displayName(value: Prisma.JsonValue | null, fallback: string): string {
    const name = metadataRecord(value).fullName;
    return typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : fallback;
}

function interpolateMessage(text: string, recipient: AudienceRecipient): string {
    return text
        .replace(/\{name\}/gi, recipient.name || '')
        .replace(/\{course\}/gi, recipient.course || '')
        .replace(/\{phone\}/gi, recipient.phoneNumber || '');
}

@Injectable()
export class WhatsAppService {
    private readonly logger = new Logger(WhatsAppService.name);
    private readonly bridgeUrl = (process.env.WHATSAPP_BRIDGE_URL || 'http://127.0.0.1:3101').replace(/\/+$/, '');
    private readonly bridgeToken = process.env.WHATSAPP_BRIDGE_TOKEN || process.env.JWT_SECRET || '';
    private readonly bridgeOwner = process.env.ADMIN_SURFACE === '1';

    constructor(private readonly prisma: PrismaService) {}

    async status() {
        return this.request('/internal/status');
    }

    async connect() {
        return this.request('/internal/connect', { method: 'POST' });
    }

    async logout() {
        return this.request('/internal/logout', { method: 'POST' });
    }

    async chats() {
        return this.request('/internal/chats');
    }

    async messages(jid: string) {
        return this.request(`/internal/chats/${encodeURIComponent(jid)}/messages?limit=100`);
    }

    async sendMessage(chatJid: string, text: string) {
        return this.request('/internal/messages', {
            method: 'POST',
            body: JSON.stringify({ chatJid, text }),
        });
    }

    async sendDirectMessage(input: { phoneNumber: string; displayName?: string; text: string; consentConfirmed: true }) {
        const personalizedText = input.text
            .replace(/\{name\}/gi, input.displayName?.trim() || '')
            .replace(/\{phone\}/gi, input.phoneNumber);
        return this.request('/internal/direct-messages', {
            method: 'POST',
            body: JSON.stringify({ ...input, text: personalizedText }),
        }, 30_000);
    }

    async sendMedia(input: { chatJid: string; fileBase64: string; fileName: string; mimeType: string; caption: string }) {
        return this.request('/internal/media', {
            method: 'POST',
            body: JSON.stringify(input),
        }, 60_000);
    }

    async addGroupParticipants(input: { groupJid: string; phoneNumbers: string[] }) {
        return this.request('/internal/group-participants', {
            method: 'POST',
            body: JSON.stringify(input),
        }, 30_000);
    }

    async listCourses() {
        return this.prisma.course.findMany({
            where: { archivedAt: null },
            orderBy: { titleEn: 'asc' },
            select: { id: true, titleAr: true, titleEn: true },
        });
    }

    async audienceRecipients(segment: AudienceSegment, courseId?: string): Promise<AudienceRecipient[]> {
        if (segment === 'interested') {
            const interests = await this.prisma.courseInterest.findMany({
                where: {
                    contactMethod: 'PHONE',
                    status: { in: [CourseInterestStatus.PENDING, CourseInterestStatus.CONTACTED] },
                    ...(courseId ? { courseId } : {}),
                },
                select: {
                    id: true,
                    contactValue: true,
                    course: { select: { titleAr: true, titleEn: true } },
                },
                orderBy: { createdAt: 'desc' },
                take: 500,
            });
            return this.uniqueRecipients(interests.map((interest) => ({
                id: interest.id,
                name: interest.contactValue,
                phoneNumber: interest.contactValue,
                course: interest.course.titleAr || interest.course.titleEn,
            })));
        }

        const enrollments = await this.prisma.enrollment.findMany({
            where: {
                status: { in: [EnrollmentStatus.PENDING, EnrollmentStatus.APPROVED] },
                ...(courseId ? { courseId } : {}),
                student: { isActive: true, role: 'STUDENT' },
            },
            select: {
                student: { select: { id: true, email: true, metadata: true } },
                course: { select: { titleAr: true, titleEn: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 1000,
        });
        return this.uniqueRecipients(enrollments.flatMap((enrollment) => {
            const phone = metadataRecord(enrollment.student.metadata).phone;
            if (typeof phone !== 'string') return [];
            return [{
                id: enrollment.student.id,
                name: displayName(enrollment.student.metadata, enrollment.student.email),
                phoneNumber: phone,
                course: enrollment.course.titleAr || enrollment.course.titleEn,
            }];
        }));
    }

    async enqueueCampaign(input: {
        segment: AudienceSegment;
        courseId?: string;
        recipientIds?: string[];
        manualRecipients?: Array<{ phoneNumber: string; name?: string; course?: string }>;
        delaySeconds?: number;
        text: string;
    }) {
        const recipientIds = input.recipientIds ?? [];
        const audience = await this.audienceRecipients(input.segment, input.courseId);
        const selected = audience.filter((recipient) => recipientIds.includes(recipient.id));
        if (selected.length !== new Set(recipientIds).size) {
            throw new BadRequestException('One or more selected WhatsApp recipients are no longer available');
        }

        const manual: AudienceRecipient[] = (input.manualRecipients ?? []).flatMap((recipient, index) => {
            const phoneNumber = normalizePhone(recipient.phoneNumber);
            if (!phoneNumber) return [];
            return [{
                id: `manual-${index}-${phoneNumber}`,
                name: recipient.name?.trim() || phoneNumber,
                phoneNumber,
                course: recipient.course?.trim() || '',
            }];
        });
        const combined = this.uniqueRecipients([...selected, ...manual]);
        if (combined.length === 0) throw new BadRequestException('Add at least one WhatsApp recipient');
        if (combined.length > 100) throw new BadRequestException('WhatsApp campaigns are limited to 100 unique recipients');

        const campaignId = randomUUID();
        const delaySeconds = Math.min(3600, Math.max(5, input.delaySeconds ?? 30));
        const now = Date.now();
        const result = await this.prisma.whatsAppDelivery.createMany({
            data: combined.map((recipient, index) => ({
                dedupeKey: `campaign:${campaignId}:${index}`,
                kind: 'CAMPAIGN',
                recipientName: recipient.name,
                phoneNumber: recipient.phoneNumber,
                text: interpolateMessage(input.text.trim(), recipient),
                nextAttemptAt: new Date(now + index * delaySeconds * 1000),
            })),
        });
        return {
            campaignId,
            queued: result.count,
            delaySeconds,
            skippedDuplicates: selected.length + manual.length - combined.length,
        };
    }

    async listNotificationRecipients() {
        return this.prisma.whatsAppRecipient.findMany({
            orderBy: { createdAt: 'desc' },
            select: { id: true, name: true, phoneNumber: true, receiptAlertsEnabled: true, consentConfirmedAt: true },
        });
    }

    async addNotificationRecipient(input: {
        name: string;
        phoneNumber: string;
        receiptAlertsEnabled: boolean;
    }) {
        const phoneNumber = normalizePhone(input.phoneNumber);
        if (!phoneNumber) throw new BadRequestException('Enter a valid international phone number');
        return this.prisma.whatsAppRecipient.upsert({
            where: { phoneNumber },
            create: {
                name: input.name.trim(),
                phoneNumber,
                receiptAlertsEnabled: input.receiptAlertsEnabled,
                consentConfirmedAt: new Date(),
            },
            update: {
                name: input.name.trim(),
                receiptAlertsEnabled: input.receiptAlertsEnabled,
                consentConfirmedAt: new Date(),
            },
            select: { id: true, name: true, phoneNumber: true, receiptAlertsEnabled: true, consentConfirmedAt: true },
        });
    }

    async updateNotificationRecipient(id: string, input: { name?: string; receiptAlertsEnabled?: boolean }) {
        const result = await this.prisma.whatsAppRecipient.updateMany({
            where: { id },
            data: {
                ...(input.name !== undefined ? { name: input.name.trim() } : {}),
                ...(input.receiptAlertsEnabled !== undefined ? { receiptAlertsEnabled: input.receiptAlertsEnabled } : {}),
            },
        });
        if (result.count !== 1) throw new NotFoundException('WhatsApp notification recipient not found');
        return this.prisma.whatsAppRecipient.findUniqueOrThrow({
            where: { id },
            select: { id: true, name: true, phoneNumber: true, receiptAlertsEnabled: true, consentConfirmedAt: true },
        });
    }

    async removeNotificationRecipient(id: string) {
        const result = await this.prisma.whatsAppRecipient.deleteMany({ where: { id } });
        if (result.count !== 1) throw new NotFoundException('WhatsApp notification recipient not found');
        return { ok: true };
    }

    async listDeliveries() {
        return this.prisma.whatsAppDelivery.findMany({
            orderBy: { createdAt: 'desc' },
            take: 50,
            select: {
                id: true,
                kind: true,
                recipientName: true,
                phoneNumber: true,
                status: true,
                attempts: true,
                lastError: true,
                sentAt: true,
                createdAt: true,
            },
        });
    }

    async retryDelivery(id: string) {
        const result = await this.prisma.whatsAppDelivery.updateMany({
            where: { id, status: 'FAILED' },
            data: {
                status: 'PENDING',
                attempts: 0,
                nextAttemptAt: new Date(),
                claimedAt: null,
                lastError: null,
            },
        });
        if (result.count !== 1) throw new NotFoundException('Failed WhatsApp delivery not found');
        return { ok: true };
    }

    async enqueueReceiptAlerts(enrollmentId: string, receiptUrl: string) {
        const [enrollment, recipients] = await Promise.all([
            this.prisma.enrollment.findUnique({
                where: { id: enrollmentId },
                select: {
                    student: { select: { email: true, language: true, metadata: true } },
                    course: { select: { titleAr: true, titleEn: true } },
                },
            }),
            this.prisma.whatsAppRecipient.findMany({
                where: { receiptAlertsEnabled: true },
                select: { id: true, name: true, phoneNumber: true },
            }),
        ]);
        if (!enrollment || recipients.length === 0) return 0;
        const studentName = displayName(enrollment.student.metadata, enrollment.student.email);
        const courseName = enrollment.course.titleAr || enrollment.course.titleEn;
        const text = enrollment.student.language === 'ar'
            ? `إشعار تسجيل جديد\nالطالب: ${studentName}\nالدورة: ${courseName}\nتم استلام إيصال الدفع، وهو بانتظار المراجعة.`
            : `New course registration\nStudent: ${studentName}\nCourse: ${courseName}\nA payment receipt was submitted and is awaiting review.`;
        const receiptHash = createHash('sha256').update(receiptUrl).digest('hex');
        const result = await this.prisma.whatsAppDelivery.createMany({
            data: recipients.flatMap((recipient) => {
                const phoneNumber = normalizePhone(recipient.phoneNumber);
                if (!phoneNumber) return [];
                return [{
                    dedupeKey: `receipt:${enrollmentId}:${receiptHash}:${recipient.id}`,
                    kind: 'RECEIPT_ALERT',
                    recipientName: recipient.name,
                    phoneNumber,
                    text,
                }];
            }),
            skipDuplicates: true,
        });
        return result.count;
    }

    async enqueuePaymentReceipt(receipt: {
        id: string;
        receiptNumber: string;
        studentEmail: string;
        courseTitleAr: string;
        courseTitleEn: string;
        amount: Prisma.Decimal | number | string;
        currency: string;
        storageKey: string;
    }) {
        const recipients = await this.prisma.whatsAppRecipient.findMany({
            where: { receiptAlertsEnabled: true },
            select: { id: true, name: true, phoneNumber: true },
        });
        if (recipients.length === 0) return 0;
        const text = [
            `Payment receipt / سند دفع: ${receipt.receiptNumber}`,
            `Student / الطالب: ${receipt.studentEmail}`,
            `Course / الدورة: ${receipt.courseTitleEn || receipt.courseTitleAr}`,
            `Amount / المبلغ: ${receipt.amount} ${receipt.currency}`,
        ].join('\n');
        const result = await this.prisma.whatsAppDelivery.createMany({
            data: recipients.flatMap((recipient) => {
                const phoneNumber = normalizePhone(recipient.phoneNumber);
                if (!phoneNumber) return [];
                return [{
                    dedupeKey: `payment-receipt:${receipt.id}:${recipient.id}`,
                    kind: 'PAYMENT_RECEIPT',
                    recipientName: recipient.name,
                    phoneNumber,
                    text,
                    mediaStorageKey: receipt.storageKey,
                    mediaFileName: `${receipt.receiptNumber}.pdf`,
                    mediaMimeType: 'application/pdf',
                }];
            }),
            skipDuplicates: true,
        });
        return result.count;
    }

    @Cron(CronExpression.EVERY_5_SECONDS)
    async processNextDelivery() {
        if (!this.bridgeOwner) return;
        const now = new Date();
        const staleClaim = new Date(now.getTime() - 2 * 60_000);
        const delivery = await this.prisma.whatsAppDelivery.findFirst({
            where: {
                OR: [
                    { status: 'PENDING', nextAttemptAt: { lte: now } },
                    { status: 'PROCESSING', claimedAt: { lt: staleClaim } },
                ],
            },
            orderBy: { createdAt: 'asc' },
        });
        if (!delivery) return;
        const claimed = await this.prisma.whatsAppDelivery.updateMany({
            where: { id: delivery.id, status: delivery.status, claimedAt: delivery.claimedAt },
            data: { status: 'PROCESSING', claimedAt: now },
        });
        if (claimed.count !== 1) return;

        try {
            if (delivery.mediaStorageKey || delivery.mediaFileName || delivery.mediaMimeType) {
                if (!delivery.mediaStorageKey || !delivery.mediaFileName || !delivery.mediaMimeType) {
                    throw new Error('WhatsApp media delivery is missing required file metadata');
                }
                const resolvedPath = await resolvePrivateUpload(delivery.mediaStorageKey, ['payment-receipts']);
                const file = await readPrivateUpload(resolvedPath);
                const chatJid = `${delivery.phoneNumber.replace(/\D/g, '')}@s.whatsapp.net`;
                await this.sendMedia({
                    chatJid,
                    fileBase64: file.toString('base64'),
                    fileName: delivery.mediaFileName,
                    mimeType: delivery.mediaMimeType,
                    caption: delivery.text,
                });
            } else {
                await this.sendDirectMessage({
                    phoneNumber: delivery.phoneNumber,
                    displayName: delivery.recipientName,
                    text: delivery.text,
                    consentConfirmed: true,
                });
            }
            await this.prisma.whatsAppDelivery.update({
                where: { id: delivery.id },
                data: { status: 'SENT', sentAt: new Date(), claimedAt: null, lastError: null },
            });
        } catch (error) {
            const attempts = delivery.attempts + 1;
            const failed = attempts >= 5;
            const message = error instanceof Error ? error.message.slice(0, 500) : 'Unknown WhatsApp delivery error';
            await this.prisma.whatsAppDelivery.update({
                where: { id: delivery.id },
                data: {
                    status: failed ? 'FAILED' : 'PENDING',
                    attempts,
                    nextAttemptAt: new Date(Date.now() + Math.min(60 * 2 ** (attempts - 1), 3600) * 1000),
                    claimedAt: null,
                    lastError: message,
                },
            });
            this.logger.warn(`WhatsApp delivery ${delivery.id} ${failed ? 'failed permanently' : 'will retry'} (attempt ${attempts}).`);
        }
    }

    private uniqueRecipients(recipients: AudienceRecipient[]): AudienceRecipient[] {
        const byPhone = new Map<string, AudienceRecipient>();
        for (const recipient of recipients) {
            const phoneNumber = normalizePhone(recipient.phoneNumber);
            if (phoneNumber && !byPhone.has(phoneNumber)) {
                byPhone.set(phoneNumber, { ...recipient, phoneNumber });
            }
        }
        return [...byPhone.values()];
    }

    private async request(path: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<unknown> {
        if (!this.bridgeOwner) {
            throw new ServiceUnavailableException('WhatsApp is available only through the admin API');
        }
        if (!this.bridgeToken) {
            throw new ServiceUnavailableException('WhatsApp bridge authentication is not configured');
        }

        let response: Response;
        try {
            const headers = new Headers(init.headers);
            headers.set('Authorization', `Bearer ${this.bridgeToken}`);
            headers.set('Accept', 'application/json');
            if (init.body) headers.set('Content-Type', 'application/json');
            response = await fetch(`${this.bridgeUrl}${path}`, {
                ...init,
                signal: AbortSignal.timeout(timeoutMs),
                headers,
            });
        } catch {
            throw new ServiceUnavailableException('WhatsApp bridge is unavailable');
        }

        let body: unknown;
        try {
            body = await response.json();
        } catch {
            throw new BadGatewayException('WhatsApp bridge returned an invalid response');
        }
        if (!response.ok) {
            const message = typeof body === 'object' && body !== null && 'message' in body
                && typeof body.message === 'string'
                ? body.message
                : 'WhatsApp bridge request failed';
            if (response.status === 503) throw new ServiceUnavailableException(message);
            throw new BadGatewayException(message);
        }
        return body;
    }
}
