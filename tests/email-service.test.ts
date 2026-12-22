import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EmailService } from '../src/email/email.service';

describe('Resend receipt email delivery', () => {
    test('sends the receipt PDF as a base64 attachment', async () => {
        const previousApiKey = process.env.RESEND_API_KEY;
        const previousFrom = process.env.MAIL_FROM;
        const previousFetch = globalThis.fetch;
        let requestBody: Record<string, unknown> | undefined;
        process.env.RESEND_API_KEY = 'test-api-key';
        process.env.MAIL_FROM = 'LaxaLab <billing@example.test>';
        globalThis.fetch = async (_input, init) => {
            requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
            return new Response(JSON.stringify({ id: 'email-1' }), { status: 200 });
        };

        try {
            const email = new EmailService();
            const sent = await email.sendPaymentReceipt('student@example.test', {
                receiptNumber: 'RCT-20261222-1234ABCD',
                courseTitleAr: 'دورة',
                courseTitleEn: 'Course',
                amount: '25.00',
                currency: 'YER',
                paidAt: '2026-12-22',
            }, Buffer.from('%PDF-test'));

            assert.equal(sent, true);
            assert.deepEqual(requestBody?.to, ['student@example.test']);
            assert.deepEqual(requestBody?.attachments, [{
                filename: 'RCT-20261222-1234ABCD.pdf',
                content: Buffer.from('%PDF-test').toString('base64'),
            }]);
        } finally {
            if (previousApiKey === undefined) delete process.env.RESEND_API_KEY;
            else process.env.RESEND_API_KEY = previousApiKey;
            if (previousFrom === undefined) delete process.env.MAIL_FROM;
            else process.env.MAIL_FROM = previousFrom;
            globalThis.fetch = previousFetch;
        }
    });
});
