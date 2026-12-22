import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { CourseOpeningStatus } from '@prisma/client';
import { PaymentsService } from '../src/commerce/payments.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { EmailService } from '../src/email/email.service';
import { AuditService } from '../src/audit/audit.service';
import { ChatService } from '../src/chat/chat.service';
import { FinanceService } from '../src/finance/finance.service';
import { PaymentReceiptsService } from '../src/receipts/payment-receipts.service';

test('rejects Stripe checkout before creating a payment when Stripe is not configured', async () => {
    const savedStripeKey = process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_SECRET_KEY;

    let paymentCreateCalls = 0;
    const prisma = {
        payment: {
            create: async () => {
                paymentCreateCalls += 1;
                return { id: 'payment-1' };
            },
        },
    };
    const service = new PaymentsService(
        prisma as unknown as PrismaService,
        {} as NotificationsService,
        {} as EmailService,
        {} as AuditService,
        {} as ChatService,
        {} as FinanceService,
        {} as PaymentReceiptsService,
    );
    Object.assign(service, {
        resolveOpening: async () => ({
            id: 'opening-1',
            courseId: 'course-1',
            course: { titleEn: 'Course' },
            status: CourseOpeningStatus.OPEN,
            isPublished: true,
            enrollmentDeadline: null,
            maxStudents: null,
            seatsTaken: 0,
            price: 100,
            currency: 'SAR',
        }),
    });

    try {
        await assert.rejects(
            service.checkout('student-1', 'opening-1', { provider: 'STRIPE' }),
            (error: unknown) => error instanceof BadRequestException
                && error.message === 'Online payments are not configured. Please use the manual payment method.',
        );
        assert.equal(paymentCreateCalls, 0);
    } finally {
        if (savedStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
        else process.env.STRIPE_SECRET_KEY = savedStripeKey;
    }
});
