import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NotFoundException } from '@nestjs/common';
import { WhatsAppService } from '../src/whatsapp/whatsapp.service';

test('retryDelivery resets only failed deliveries for immediate processing', async () => {
    let updateArgs: any;
    const service = new WhatsAppService({
        whatsAppDelivery: {
            updateMany: async (args: any) => {
                updateArgs = args;
                return { count: 1 };
            },
        },
    } as any);

    await service.retryDelivery('delivery-1');

    assert.equal(updateArgs.where.id, 'delivery-1');
    assert.equal(updateArgs.where.status, 'FAILED');
    assert.equal(updateArgs.data.status, 'PENDING');
    assert.equal(updateArgs.data.attempts, 0);
    assert.ok(updateArgs.data.nextAttemptAt instanceof Date);
    assert.equal(updateArgs.data.claimedAt, null);
    assert.equal(updateArgs.data.lastError, null);
});

test('retryDelivery reports a missing or non-failed delivery', async () => {
    const service = new WhatsAppService({
        whatsAppDelivery: { updateMany: async () => ({ count: 0 }) },
    } as any);

    await assert.rejects(
        () => service.retryDelivery('delivery-1'),
        (error: unknown) => error instanceof NotFoundException,
    );
});

test('receipt alerts are queued only for enabled recipients with valid phone numbers', async () => {
    let createManyArgs: any;
    const service = new WhatsAppService({
        enrollment: {
            findUnique: async () => ({
                student: {
                    email: 'student@example.com',
                    language: 'ar',
                    metadata: { fullName: 'طالب تجريبي' },
                },
                course: { titleAr: 'دورة تجريبية', titleEn: 'Test course' },
            }),
        },
        whatsAppRecipient: {
            findMany: async () => [
                { id: 'recipient-1', name: 'Admin', phoneNumber: '+966512345678' },
                { id: 'recipient-2', name: 'Invalid', phoneNumber: 'not-a-phone' },
            ],
        },
        whatsAppDelivery: {
            createMany: async (args: any) => {
                createManyArgs = args;
                return { count: args.data.length };
            },
        },
    } as any);

    const queued = await service.enqueueReceiptAlerts('enrollment-1', '/private/receipt.png');

    assert.equal(queued, 1);
    assert.equal(createManyArgs.data.length, 1);
    assert.equal(createManyArgs.data[0].phoneNumber, '+966512345678');
    assert.match(createManyArgs.data[0].text, /طالب تجريبي/);
    assert.match(createManyArgs.data[0].text, /دورة تجريبية/);
    assert.match(createManyArgs.data[0].dedupeKey, /^receipt:enrollment-1:/);
    assert.equal(createManyArgs.skipDuplicates, true);
});

test('paid receipt PDFs are queued only for enabled WhatsApp recipients', async () => {
    let createManyArgs: any;
    const service = new WhatsAppService({
        whatsAppRecipient: {
            findMany: async () => [
                { id: 'finance-1', name: 'Finance', phoneNumber: '+966512345678' },
                { id: 'invalid-1', name: 'Invalid', phoneNumber: 'bad-number' },
            ],
        },
        whatsAppDelivery: {
            createMany: async (args: any) => {
                createManyArgs = args;
                return { count: args.data.length };
            },
        },
    } as any);

    const queued = await service.enqueuePaymentReceipt({
        id: 'receipt-1',
        receiptNumber: 'RCT-20261222-1234ABCD',
        studentEmail: 'student@example.com',
        courseTitleAr: 'دورة تجريبية',
        courseTitleEn: 'Test course',
        amount: '25.00',
        currency: 'YER',
        storageKey: '/uploads/private/payment-receipts/receipt-1.pdf',
    });

    assert.equal(queued, 1);
    assert.equal(createManyArgs.data.length, 1);
    assert.equal(createManyArgs.data[0].phoneNumber, '+966512345678');
    assert.equal(createManyArgs.data[0].kind, 'PAYMENT_RECEIPT');
    assert.equal(createManyArgs.data[0].mediaStorageKey, '/uploads/private/payment-receipts/receipt-1.pdf');
    assert.equal(createManyArgs.data[0].mediaFileName, 'RCT-20261222-1234ABCD.pdf');
    assert.equal(createManyArgs.data[0].mediaMimeType, 'application/pdf');
    assert.match(createManyArgs.data[0].dedupeKey, /^payment-receipt:receipt-1:finance-1$/);
    assert.equal(createManyArgs.skipDuplicates, true);
});
