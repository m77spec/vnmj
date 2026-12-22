import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReceiptInvoiceHtml } from '../src/receipts/receipt-invoice.template';
import { getReceiptStudentName } from '../src/receipts/student-name';

const invoice = {
    receiptNumber: 'RCT-20261222-ABC12345',
    paymentId: 'PAY-2026-001',
    studentName: 'محمد عبدالله',
    studentEmail: 'student@example.com',
    studentPhone: '+966501234567',
    courseTitleAr: 'أساسيات الأمن السيبراني',
    courseDescription: 'دفعة ديسمبر 2026',
    paymentMethod: 'بطاقة إلكترونية',
    issuedAt: '٢٢ ديسمبر ٢٠٢٦',
    amount: '900.00',
    subtotal: '1,000.00',
    discount: '100.00',
    currencyName: 'ريال سعودي',
};
const assets = {
    logoSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    sealSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    cairoRegular: Buffer.from('regular-font'),
    cairoSemiBold: Buffer.from('semibold-font'),
    cairoBold: Buffer.from('bold-font'),
};

describe('Arabic receipt invoice HTML', () => {
    test('uses native RTL HTML, A4 print styles, and bundled Cairo weights', () => {
        const html = buildReceiptInvoiceHtml(invoice, assets);

        assert.match(html, /<html lang="ar" dir="rtl">/);
        assert.match(html, /أكاديمية تدريب/);
        assert.doesNotMatch(html, /منصة التعليم والتدريب/);
        assert.match(html, /@page \{ size: A4; margin: 0; \}/);
        assert.match(html, /-webkit-print-color-adjust: exact/);
        assert.match(html, /font-weight: 400/);
        assert.match(html, /font-weight: 600/);
        assert.match(html, /font-weight: 700/);
        assert.match(html, /class="field-value ltr" dir="ltr">student@example\.com/);
        assert.match(html, /dir="ltr">PAY-2026-001/);
        assert.match(html, /dir="ltr">\+967 770 199 425/);
    });

    describe('receipt student name order', () => {
        test('prints a three-part Arabic name as given name, father name, family name', () => {
            assert.equal(
                getReceiptStudentName({ fullName: 'العتيبي عبدالله محمد' }),
                'محمد عبدالله العتيبي',
            );
        });

        test('prefers explicit Arabic name parts over a legacy full-name string', () => {
            assert.equal(
                getReceiptStudentName({
                    fullName: 'العتيبي عبدالله محمد',
                    firstNameAr: 'محمد',
                    fatherNameAr: 'عبدالله',
                    familyNameAr: 'العتيبي',
                }),
                'محمد عبدالله العتيبي',
            );
        });

        test('does not guess at the order of two-part or non-Arabic names', () => {
            assert.equal(getReceiptStudentName({ fullName: 'محمد عبدالله' }), 'محمد عبدالله');
            assert.equal(getReceiptStudentName({ fullName: 'John Smith' }), 'John Smith');
        });
    });

    test('shows a discount when present and safely escapes customer-provided content', () => {
        const html = buildReceiptInvoiceHtml({
            ...invoice,
            studentName: '<img src=x onerror=alert(1)>',
        }, assets);

        assert.match(html, /الخصم/);
        assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
        assert.doesNotMatch(html, /<img src=x onerror=alert/);
    });

    test('omits the discount line when there is no discount', () => {
        const html = buildReceiptInvoiceHtml({ ...invoice, discount: null }, assets);

        assert.doesNotMatch(html, /class="summary-row discount-row"/);
        assert.match(html, /الإجمالي النهائي/);
    });
});
