import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as bcrypt from 'bcryptjs';
import { ForbiddenException } from '@nestjs/common';
import { PaymentsService } from '../src/commerce/payments.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { verifyCurrentPassword } from '../src/common/verify-current-password';

describe('finance payments ledger', () => {
    test('returns a limited student profile and never exposes the private receipt path', async () => {
        let paymentSelection: Record<string, unknown> | undefined;
        const prisma = {
            payment: {
                findMany: async (args: { select: Record<string, unknown> }) => {
                    paymentSelection = args.select;
                    return [{
                    id: 'payment-1',
                    amount: '125.00',
                    currency: 'YER',
                    status: 'PENDING',
                    provider: 'MANUAL',
                    method: 'bank',
                    createdAt: new Date('2026-01-01T00:00:00Z'),
                    paidAt: null,
                    reviewedAt: null,
                    enrollmentId: 'enrollment-1',
                    receiptFileUrl: 'private/receipts/receipt.png',
                    student: { id: 'student-1', email: 'student@example.com', metadata: { nameAr: 'اسم الطالب' } },
                    opening: { id: 'opening-1', nameAr: 'دفعة', nameEn: 'Batch', course: { id: 'course-1', titleAr: 'دورة', titleEn: 'Course' } },
                    enrollment: { id: 'enrollment-1', status: 'PENDING', reviewedAt: null, reviewedBy: null, course: { id: 'course-1', titleAr: 'دورة', titleEn: 'Course' } },
                    }];
                },
            },
        };
        const service = new PaymentsService(
            prisma as unknown as PrismaService,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );

        const [payment] = await service.listAll();
        assert.equal(payment.student.fullName, 'اسم الطالب');
        assert.equal(payment.student.email, 'student@example.com');
        assert.equal(payment.hasReceipt, true);
        assert.equal('receiptFileUrl' in payment, false);
        assert.ok(paymentSelection?.coupon);
        assert.ok(paymentSelection?.couponCode);
        assert.ok(paymentSelection?.redemption);
        assert.equal((paymentSelection?.opening as { select: { price: boolean } }).select.price, true);
    });
});

describe('finance current-password confirmation', () => {
    test('accepts the current password and rejects an incorrect one', async () => {
        const passwordHash = await bcrypt.hash('correct-password', 4);
        const prisma = {
            user: {
                findUnique: async () => ({ passwordHash }),
            },
        };

        await verifyCurrentPassword(prisma as unknown as PrismaService, 'finance-1', 'correct-password');
        await assert.rejects(
            verifyCurrentPassword(prisma as unknown as PrismaService, 'finance-1', 'wrong-password'),
            ForbiddenException,
        );
    });
});
