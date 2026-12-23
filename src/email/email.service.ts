import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

interface EmailAttachment {
    filename: string;
    content: Buffer;
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

@Injectable()
export class EmailService {
    private readonly logger = new Logger('EmailService');
    private readonly transporter: Transporter | null = null;
    private readonly resendApiKey: string | null;
    private readonly from: string;

    constructor() {
        this.resendApiKey = process.env.RESEND_API_KEY || null;
        const host = process.env.SMTP_HOST;
        const user = process.env.SMTP_USER;
        const pass = process.env.SMTP_PASS;
        this.from = process.env.MAIL_FROM || (user ? `Laxalab <${user}>` : 'Laxalab <no-reply@laxalab.com>');

        if (this.resendApiKey) {
            this.logger.log('Email transport configured via Resend API (HTTPS)');
        } else if (host && user && pass) {
            this.transporter = nodemailer.createTransport({
                host,
                port: Number(process.env.SMTP_PORT || 587),
                secure: process.env.SMTP_SECURE === 'true',
                connectionTimeout: 20_000,
                greetingTimeout: 20_000,
                socketTimeout: 30_000,
                auth: { user, pass },
            });
            this.logger.log(`Email transport configured via SMTP (${host})`);
        } else {
            this.logger.warn(
                'Email provider not configured (set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS).'
            );
        }
    }

    private async send(
        to: string,
        subject: string,
        html: string,
        replyTo?: string,
        attachments: EmailAttachment[] = [],
    ): Promise<boolean> {
        if (this.resendApiKey) {
            try {
                const response = await fetch('https://api.resend.com/emails', {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${this.resendApiKey}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        from: this.from,
                        to: [to],
                        subject,
                        html,
                        ...(replyTo ? { reply_to: replyTo } : {}),
                        ...(attachments.length ? {
                            attachments: attachments.map(({ filename, content }) => ({
                                filename,
                                content: content.toString('base64'),
                            })),
                        } : {}),
                    }),
                    signal: AbortSignal.timeout(20_000),
                });
                if (!response.ok) {
                    this.logger.error(`Failed to send email to ${to} (${subject}): Resend returned HTTP ${response.status}`);
                    return false;
                }
                this.logger.log(`Email sent to ${to} (${subject}) via Resend`);
                return true;
            } catch (err) {
                this.logger.error(`Failed to send email to ${to} (${subject}) via Resend`, err as Error);
                return false;
            }
        }

        if (!this.transporter) {
            if (process.env.NODE_ENV === 'production') {
                this.logger.error(`Cannot send email to ${to} (${subject}): no email provider is configured`);
            } else {
                this.logger.verbose(`[DEV] Email to ${to} | Subject: ${subject}\n${html}`);
            }
            return false;
        }
        try {
            await this.transporter.sendMail({ from: this.from, to, subject, html, replyTo, attachments });
            this.logger.log(`Email sent to ${to} (${subject})`);
            return true;
        } catch (err) {
            this.logger.error(`Failed to send email to ${to} (${subject})`, err as Error);
            return false;
        }
    }

    private layout(title: string, body: string): string {
        const safe = (s: string) => s.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return `
        <!DOCTYPE html>
        <html dir="auto" lang="en">
        <head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${safe(title)}</title></head>
        <body style="margin:0;padding:0;background:#f4f6f8;font-family:Segoe UI,Arial,sans-serif;color:#17222b">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:24px 12px">
            <tr><td align="center">
              <table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e6ebf0">
                <tr style="background:#0f2a43">
                  <td style="padding:28px 32px;text-align:center">
                    <span style="font-size:24px;font-weight:800;color:#ffffff;letter-spacing:1px">LAXALAB</span>
                  </td>
                </tr>
                <tr><td style="padding:32px">
                  <h1 style="margin:0 0 12px;font-size:20px;color:#0f2a43">${safe(title)}</h1>
                  ${body}
                </td></tr>
                <tr style="background:#f9fbfc">
                  <td style="padding:20px 32px;text-align:center;color:#8a97a3;font-size:12px">
                    &copy; ${new Date().getFullYear()} Laxalab. All rights reserved.
                  </td></tr>
              </table>
            </td></tr>
          </table>
        </body></html>`;
    }

    private actionButton(url: string, label: string): string {
        const safeUrl = url.replace(/"/g, '%22');
        return `<p style="margin:24px 0"><a href="${safeUrl}" style="display:inline-block;padding:13px 28px;background:#0f2a43;color:#ffffff;border-radius:10px;text-decoration:none;font-weight:700">${label}</a></p>`;
    }

    async sendPasswordReset(to: string, resetUrl: string): Promise<void> {
        const html = this.layout(
            'Reset your password',
            `<p style="color:#3d4a56;line-height:1.7">We received a request to reset your password. Click the button below within 1 hour to choose a new password. If you did not request this, you can ignore this email.</p>${this.actionButton(resetUrl, 'Reset password')}`
        );
        await this.sendAuthEmail(to, 'Reset your Laxalab password', html);
    }

    async sendEmailVerification(to: string, verifyUrl: string): Promise<void> {
        const html = this.layout(
            'Verify your email address',
            `<p style="color:#3d4a56;line-height:1.7">Welcome to Laxalab. Please confirm your email address by clicking the button below to secure your account and start learning.</p>${this.actionButton(verifyUrl, 'Verify my email')}`
        );
        await this.sendAuthEmail(to, 'Verify your email — Laxalab', html);
    }

    private async sendAuthEmail(to: string, subject: string, html: string): Promise<void> {
        const sent = await this.send(to, subject, html);
        if (!sent && process.env.NODE_ENV === 'production') {
            throw new ServiceUnavailableException('Email delivery is temporarily unavailable. Please try again later.');
        }
    }

    async sendNotification(to: string, subject: string, body: string, actionUrl?: string, actionLabel?: string): Promise<void> {
        const action = actionUrl && actionLabel ? this.actionButton(actionUrl, actionLabel) : '';
        const html = this.layout(subject, `<p style="color:#3d4a56;line-height:1.7">${body.replace(/\n/g, '<br/>')}</p>${action}`);
        await this.send(to, `${subject} — Laxalab`, html);
    }

    /** Bilingual (AR + EN) notification email using the notification's localized fields. */
    async sendLocalized(
        to: string,
        subjectAr: string,
        bodyAr: string,
        subjectEn: string,
        bodyEn: string,
        actionUrl?: string,
        actionLabelAr?: string,
        actionLabelEn?: string,
    ): Promise<void> {
        let action = '';
        if (actionUrl && (actionLabelAr || actionLabelEn)) {
            const label = [actionLabelAr, actionLabelEn].filter(Boolean).join(' / ');
            action = this.actionButton(actionUrl, label);
        }
        const safeSubjectAr = escapeHtml(subjectAr);
        const safeSubjectEn = escapeHtml(subjectEn);
        const safeBodyAr = escapeHtml(bodyAr || '').replace(/\n/g, '<br/>');
        const safeBodyEn = escapeHtml(bodyEn || '').replace(/\n/g, '<br/>');
        const html = this.layout(
            `${safeSubjectEn} | ${safeSubjectAr}`,
            `<div dir="rtl" lang="ar" style="border-bottom:1px solid #e6ebf0;padding-bottom:16px;margin-bottom:16px">
              <div style="font-weight:700;color:#0f2a43;margin-bottom:6px">${safeSubjectAr}</div>
              <p style="color:#3d4a56;line-height:1.7;margin:0">${safeBodyAr}</p>
            </div>
            <div dir="ltr" lang="en" style="padding-bottom:16px">
              <div style="font-weight:700;color:#0f2a43;margin-bottom:6px">${safeSubjectEn}</div>
              <p style="color:#3d4a56;line-height:1.7;margin:0">${safeBodyEn}</p>
            </div>
            ${action}`
        );
        await this.send(to, `${subjectEn} | ${subjectAr} — Laxalab`, html);
    }

    async sendPaymentReceipt(
        to: string,
        receipt: {
            receiptNumber: string;
            courseTitleAr: string;
            courseTitleEn: string;
            amount: string;
            currency: string;
            paidAt: string;
        },
        pdf: Buffer,
    ): Promise<boolean> {
        const escape = (value: string) => value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
        const body = `
            <div dir="rtl" lang="ar" style="border-bottom:1px solid #e6ebf0;padding-bottom:16px;margin-bottom:16px">
              <p style="color:#3d4a56;line-height:1.7">تم استلام دفعتك وإصدار سند الدفع المرفق للدورة <strong>${escape(receipt.courseTitleAr)}</strong>.</p>
              <p style="color:#3d4a56;line-height:1.7">رقم السند: ${escape(receipt.receiptNumber)}<br/>المبلغ: ${escape(receipt.amount)} ${escape(receipt.currency)}<br/>تاريخ السداد: ${escape(receipt.paidAt)}</p>
            </div>
            <div dir="ltr" lang="en" style="padding-bottom:16px">
              <p style="color:#3d4a56;line-height:1.7">Your payment was received. The payment receipt for <strong>${escape(receipt.courseTitleEn)}</strong> is attached.</p>
              <p style="color:#3d4a56;line-height:1.7">Receipt number: ${escape(receipt.receiptNumber)}<br/>Amount: ${escape(receipt.amount)} ${escape(receipt.currency)}<br/>Paid at: ${escape(receipt.paidAt)}</p>
            </div>`;
        const html = this.layout('Payment receipt | سند الدفع', body);
        return this.send(
            to,
            `Payment receipt ${receipt.receiptNumber} | سند الدفع`,
            html,
            undefined,
            [{ filename: `${receipt.receiptNumber}.pdf`, content: pdf }],
        );
    }

    /** Contact-form message routed to the configured admin inbox (dev-logged when unconfigured). */
    async sendContactEmail(contactValue: string, contactMethod: 'email' | 'phone', name: string, subject: string, message: string): Promise<void> {
        const escape = (s: string) => String(s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
        const adminEmail = process.env.ADMIN_EMAIL;
        if (!adminEmail) {
            this.logger.warn(`Contact form notification not sent: ADMIN_EMAIL is not configured (${contactMethod}: ${contactValue})`);
            return;
        }
        const html = this.layout(
            'Contact form submission',
            `<p><strong>Name:</strong> ${escape(name)}</p>
             <p><strong>${contactMethod === 'email' ? 'Email' : 'Phone'}:</strong> ${escape(contactValue)}</p>
             <p><strong>Subject:</strong> ${escape(subject)}</p>
             <p style="color:#3d4a56;line-height:1.7">${escape(message).replace(/\n/g, '<br/>')}</p>`
        );
        await this.send(adminEmail, `Contact: ${escape(subject) || 'Message'} — Laxalab`, html, contactMethod === 'email' ? contactValue : undefined);
    }
}