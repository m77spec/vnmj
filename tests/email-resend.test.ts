import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EmailService } from '../src/email/email.service';

test('Resend API sends mail over HTTPS with the configured sender and reply-to', async () => {
    const saved = {
        apiKey: process.env.RESEND_API_KEY,
        smtpHost: process.env.SMTP_HOST,
        smtpUser: process.env.SMTP_USER,
        smtpPass: process.env.SMTP_PASS,
        mailFrom: process.env.MAIL_FROM,
        nodeEnv: process.env.NODE_ENV,
        fetch: globalThis.fetch,
    };
    const requests: { url: string; init?: RequestInit }[] = [];

    process.env.RESEND_API_KEY = 're_test_key';
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    process.env.MAIL_FROM = 'Laxalab <no-reply@notify.laxalab.com>';
    process.env.NODE_ENV = 'test';
    globalThis.fetch = (async (input, init) => {
        requests.push({ url: String(input), init });
        return new Response(null, { status: 202 });
    }) as typeof fetch;

    try {
        const service = new EmailService();
        await service.sendEmailVerification('student@example.com', 'https://laxalab.com/verify-email?token=sample');
        await service.sendPasswordReset('student@example.com', 'https://laxalab.com/reset-password?token=sample');

        assert.equal(requests.length, 2);
        assert.equal(requests[0].url, 'https://api.resend.com/emails');
        assert.equal(requests[0].init?.method, 'POST');
        const headers = new Headers(requests[0].init?.headers);
        assert.equal(headers.get('Authorization'), 'Bearer re_test_key');
        const verification = JSON.parse(String(requests[0].init?.body));
        assert.equal(verification.subject, 'Verify your email — Laxalab');
        assert.match(verification.html, /Verify my email/);
        const reset = JSON.parse(String(requests[1].init?.body));
        assert.equal(reset.subject, 'Reset your Laxalab password');
        assert.equal(reset.from, 'Laxalab <no-reply@notify.laxalab.com>');
        assert.deepEqual(reset.to, ['student@example.com']);
        assert.match(reset.html, /Reset password/);
    } finally {
        if (saved.apiKey === undefined) delete process.env.RESEND_API_KEY;
        else process.env.RESEND_API_KEY = saved.apiKey;
        if (saved.smtpHost === undefined) delete process.env.SMTP_HOST;
        else process.env.SMTP_HOST = saved.smtpHost;
        if (saved.smtpUser === undefined) delete process.env.SMTP_USER;
        else process.env.SMTP_USER = saved.smtpUser;
        if (saved.smtpPass === undefined) delete process.env.SMTP_PASS;
        else process.env.SMTP_PASS = saved.smtpPass;
        if (saved.mailFrom === undefined) delete process.env.MAIL_FROM;
        else process.env.MAIL_FROM = saved.mailFrom;
        if (saved.nodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = saved.nodeEnv;
        globalThis.fetch = saved.fetch;
    }
});
