import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { PaymentStatus, Role } from '@prisma/client';
import { PaymentReceiptsService } from '../src/receipts/payment-receipts.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { EmailService } from '../src/email/email.service';

describe('course payment receipts', () => {
    test('does not issue a receipt before payment is paid', async () => {
        let createCalls = 0;
        const prisma = {
            paymentReceipt: {
                findUnique: async () => null,
                create: async () => { createCalls += 1; },
            },
            payment: {
                findUnique: async () => ({ status: PaymentStatus.PENDING }),
            },
        };
        const service = new PaymentReceiptsService(
            prisma as unknown as PrismaService,
            { sendPaymentReceipt: async () => true } as unknown as EmailService,
            { enqueuePaymentReceipt: async () => 0 } as any,
        );

        assert.equal(await service.issueForPayment('payment-1'), null);
        assert.equal(createCalls, 0);
    });

    test('returns an existing receipt without creating another', async () => {
        const receipt = { id: 'receipt-1', paymentId: 'payment-1' };
        let paymentLookups = 0;
        let createCalls = 0;
        const prisma = {
            paymentReceipt: {
                findUnique: async () => receipt,
                create: async () => { createCalls += 1; },
            },
            payment: {
                findUnique: async () => { paymentLookups += 1; },
            },
        };
        const service = new PaymentReceiptsService(
            prisma as unknown as PrismaService,
            { sendPaymentReceipt: async () => true } as unknown as EmailService,
            { enqueuePaymentReceipt: async () => 0 } as any,
        );

        assert.equal(await service.issueForPayment('payment-1'), receipt);
        assert.equal(paymentLookups, 0);
        assert.equal(createCalls, 0);
    });

    test('prevents a student from downloading another student’s receipt', async () => {
        const prisma = {
            paymentReceipt: {
                findUnique: async () => ({ id: 'receipt-1', studentId: 'owner-1' }),
            },
        };
        const service = new PaymentReceiptsService(
            prisma as unknown as PrismaService,
            { sendPaymentReceipt: async () => true } as unknown as EmailService,
            { enqueuePaymentReceipt: async () => 0 } as any,
        );

        await assert.rejects(
            service.getPdf('receipt-1', 'student-2', Role.STUDENT),
            ForbiddenException,
        );
    });
});
