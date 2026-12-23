import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as bcrypt from 'bcryptjs';
import { EnrollmentStatus, PaymentStatus, Role } from '@prisma/client';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('manual payment status correction', () => {
    test('rejecting a paid manual payment requires reauthentication and emails the reason', async () => {
        const passwordHash = await bcrypt.hash('finance-password', 4);
        const calls: string[] = [];
        let notification: Record<string, unknown> | undefined;
        const tx = {
            enrollment: {
                updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
                    assert.equal(where.status, EnrollmentStatus.APPROVED);
                    assert.equal(data.status, EnrollmentStatus.REJECTED);
                    assert.equal(data.financeOfficerNotes, 'Transfer amount does not match');
                    calls.push('enrollment-updated');
                    return { count: 1 };
                },
                findUniqueOrThrow: async () => ({ id: 'enrollment-1', status: EnrollmentStatus.REJECTED }),
            },
            payment: {
                update: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
                    assert.equal(where.id, 'payment-1');
                    assert.equal(data.status, PaymentStatus.REJECTED);
                    assert.equal(data.paidAt, null);
                    calls.push('payment-updated');
                    return { id: 'payment-1', ...data };
                },
            },
            couponRedemption: {
                findUnique: async () => null,
            },
            $executeRaw: async () => {
                calls.push('seat-released');
                return 1;
            },
        };
        const enrollment = {
            id: 'enrollment-1',
            studentId: 'student-1',
            courseId: 'course-1',
            status: EnrollmentStatus.APPROVED,
            openingId: 'opening-1',
            reservationDepositPaid: false,
            reservationDepositPaidAt: null,
            financeOfficerNotes: null,
            student: { id: 'student-1', email: 'student@example.com' },
            course: { id: 'course-1', titleAr: 'الدورة', titleEn: 'Course' },
            opening: { id: 'opening-1', price: 100, reservationDeposit: 0, currency: 'YER' },
            payments: [{
                id: 'payment-1',
                status: PaymentStatus.PAID,
                provider: 'MANUAL',
                amount: 100,
                couponId: null,
                couponCode: null,
            }],
        };
        const prisma = {
            enrollment: { findUnique: async () => enrollment },
            user: {
                findUnique: async ({ select }: { select: Record<string, boolean> }) => select.passwordHash
                    ? { passwordHash }
                    : { email: 'finance@example.com', role: Role.FINANCE },
            },
            $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx),
        };
        const service = new EnrollmentsService(
            prisma as unknown as PrismaService,
            { logAdminActivity: async () => { calls.push('audit'); } } as never,
            { notify: async (input: Record<string, unknown>) => { notification = input; } } as never,
            {
                getOrCreateRoomForOpening: async () => ({ id: 'room-1' }),
                syncRoomMembers: async () => undefined,
            } as never,
            {} as never,
            {} as never,
            {} as never,
        );

        const result = await service.review(
            'enrollment-1',
            EnrollmentStatus.REJECTED,
            'finance-1',
            undefined,
            'Transfer amount does not match',
            'finance-password',
            'payment-1',
        );

        assert.equal(result.status, EnrollmentStatus.REJECTED);
        assert.deepEqual(calls, ['enrollment-updated', 'payment-updated', 'seat-released', 'audit']);
        assert.equal(notification?.bodyAr && String(notification.bodyAr).includes('Transfer amount does not match'), true);
        assert.equal(notification?.bodyEn && String(notification.bodyEn).includes('Transfer amount does not match'), true);
        assert.deepEqual(notification?.email, { to: 'student@example.com' });
    });
});
