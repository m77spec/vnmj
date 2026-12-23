import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EnrollmentStatus, PaymentStatus } from '@prisma/client';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuditService } from '../src/audit/audit.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { ChatService } from '../src/chat/chat.service';
import { FinanceService } from '../src/finance/finance.service';
import { PaymentReceiptsService } from '../src/receipts/payment-receipts.service';
import { WhatsAppService } from '../src/whatsapp/whatsapp.service';

describe('resubmitting a rejected enrollment payment', () => {
    test('reopens the rejected enrollment and creates a fresh pending payment with the new receipt', async () => {
        const calls: string[] = [];
        const existingEnrollment = {
            id: 'enrollment-1',
            studentId: 'student-1',
            courseId: 'course-1',
            status: EnrollmentStatus.REJECTED,
            receiptFileUrl: 'private/receipts/old.png',
        };
        const reopenedEnrollment = {
            ...existingEnrollment,
            openingId: 'opening-1',
            status: EnrollmentStatus.PENDING,
            receiptFileUrl: 'private/receipts/new.png',
        };
        let enrollmentLookupCount = 0;
        const tx = {
            $queryRaw: async () => {
                calls.push('claim-seat');
                return [{ id: 'opening-1' }];
            },
            paymentGateway: {
                findUnique: async () => ({ id: 'gateway-1', isActive: true }),
            },
            enrollment: {
                findUnique: async () => {
                    enrollmentLookupCount += 1;
                    return enrollmentLookupCount === 1 ? existingEnrollment : reopenedEnrollment;
                },
                updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
                    calls.push('reopen-enrollment');
                    assert.deepEqual(where, {
                        id: 'enrollment-1',
                        status: { in: [EnrollmentStatus.REJECTED, EnrollmentStatus.REVOKED] },
                    });
                    assert.equal(data.openingId, 'opening-1');
                    assert.equal(data.receiptFileUrl, 'private/receipts/new.png');
                    assert.equal(data.status, EnrollmentStatus.PENDING);
                    assert.equal(data.financeOfficerNotes, null);
                    assert.equal(data.reviewedAt, null);
                    assert.equal(data.reviewedById, null);
                    return { count: 1 };
                },
                findUniqueOrThrow: async () => reopenedEnrollment,
            },
            payment: {
                findFirst: async () => ({
                    id: 'payment-rejected-1',
                    status: PaymentStatus.REJECTED,
                    provider: 'MANUAL',
                }),
                create: async ({ data }: { data: Record<string, unknown> }) => {
                    calls.push('create-new-payment');
                    assert.equal(data.studentId, 'student-1');
                    assert.equal(data.openingId, 'opening-1');
                    assert.equal(data.enrollmentId, 'enrollment-1');
                    assert.equal(data.provider, 'MANUAL');
                    assert.equal(data.receiptFileUrl, 'private/receipts/new.png');
                    return { id: 'payment-new-1', ...data };
                },
            },
            auditLog: {
                create: async () => { calls.push('audit'); },
            },
        };
        const prisma = {
            courseOpening: {
                findUnique: async () => ({
                    id: 'opening-1',
                    courseId: 'course-1',
                    status: 'OPEN',
                    isPublished: true,
                    enrollmentDeadline: null,
                    maxStudents: 10,
                    seatsTaken: 2,
                    price: 250,
                    currency: 'YER',
                    reservationDeposit: 0,
                    course: { id: 'course-1', titleEn: 'Course', titleAr: 'دورة' },
                }),
            },
            $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx),
        };
        const service = new EnrollmentsService(
            prisma as unknown as PrismaService,
            {} as AuditService,
            {} as NotificationsService,
            {} as ChatService,
            {} as FinanceService,
            {} as PaymentReceiptsService,
            { enqueueReceiptAlerts: async () => { calls.push('notify'); } } as unknown as WhatsAppService,
        );

        const result = await service.enrollWithReceipt(
            'opening-1',
            'private/receipts/new.png',
            'student-1',
            '127.0.0.1',
            'gateway-1',
        );

        assert.deepEqual(result, reopenedEnrollment);
        assert.deepEqual(calls, ['claim-seat', 'reopen-enrollment', 'create-new-payment', 'audit', 'notify']);
    });
});
