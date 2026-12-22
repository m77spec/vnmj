export interface ReceiptInvoiceData {
    receiptNumber: string;
    paymentId: string;
    studentName: string;
    studentEmail: string;
    studentPhone: string;
    courseTitleAr: string;
    courseDescription: string;
    paymentMethod: string;
    issuedAt: string;
    amount: string;
    subtotal: string;
    discount: string | null;
    currencyName: string;
}

export interface ReceiptInvoiceAssets {
    logoSvg: string;
    sealSvg: string;
    cairoRegular: Buffer;
    cairoSemiBold: Buffer;
    cairoBold: Buffer;
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    })[character]!);
}

function svgDataUri(svg: string): string {
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

function fontDataUri(font: Buffer): string {
    return `data:font/ttf;base64,${font.toString('base64')}`;
}

function money(amount: string, currencyName: string): string {
    return `<span class="money"><bdi class="money-value" dir="ltr">${escapeHtml(amount)}</bdi><span class="currency-name" dir="rtl">${escapeHtml(currencyName)}</span></span>`;
}

export function buildReceiptInvoiceHtml(
    invoice: ReceiptInvoiceData,
    assets: ReceiptInvoiceAssets,
): string {
    const discountRow = invoice.discount
        ? `<div class="summary-row discount-row"><span>الخصم</span>${money(`-${invoice.discount}`, invoice.currencyName)}</div>`
        : '';
    const logo = svgDataUri(assets.logoSvg);
    const seal = svgDataUri(assets.sealSvg);
    const regularFont = fontDataUri(assets.cairoRegular);
    const semiBoldFont = fontDataUri(assets.cairoSemiBold);
    const boldFont = fontDataUri(assets.cairoBold);

    return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>فاتورة دفع ${escapeHtml(invoice.receiptNumber)}</title>
  <style>
    @font-face { font-family: Cairo; src: url("${regularFont}") format("truetype"); font-style: normal; font-weight: 400; }
    @font-face { font-family: Cairo; src: url("${semiBoldFont}") format("truetype"); font-style: normal; font-weight: 600; }
    @font-face { font-family: Cairo; src: url("${boldFont}") format("truetype"); font-style: normal; font-weight: 700; }
    :root {
      color-scheme: light;
      font-family: Cairo, sans-serif;
      color: #17243b;
      background: #edf1f5;
      font-synthesis: none;
      font-optical-sizing: auto;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    * { box-sizing: border-box; }
    @page { size: A4; margin: 0; }
    html, body { margin: 0; min-width: 210mm; min-height: 297mm; }
    body { padding: 12mm 0; }
    .sheet {
      width: 210mm;
      min-height: 297mm;
      margin: 0 auto;
      padding: 15mm;
      display: flex;
      flex-direction: column;
      background: #fff;
      box-shadow: 0 8px 36px rgba(23, 36, 59, .12);
    }
    .topline { height: 2mm; margin: -15mm -15mm 11mm; background: #c6a15b; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12mm; }
    .brand { display: flex; align-items: center; gap: 4mm; min-width: 0; }
    .brand-logo { width: 19mm; height: 19mm; object-fit: contain; }
    .brand-name { font-size: 19pt; line-height: 1.2; font-weight: 700; color: #12305a; }
    .brand-subtitle { margin-top: 1.5mm; color: #65758b; font-size: 9pt; }
    .brand-contact { margin-top: 2mm; color: #65758b; font-size: 8pt; line-height: 1.7; }
    .invoice-meta { text-align: left; min-width: 54mm; }
    .invoice-title { margin: 0 0 3mm; color: #12305a; font-size: 19pt; line-height: 1.35; font-weight: 700; }
    .meta-row { margin-top: 1.5mm; color: #52657b; font-size: 9pt; }
    .meta-label { color: #77869a; }
    .status { display: inline-flex; align-items: center; margin-top: 3mm; padding: 1mm 3mm; border-radius: 20mm; color: #087443; background: #e8f5ed; font-size: 9pt; font-weight: 700; }
    .ltr { direction: ltr; unicode-bidi: isolate; display: inline-block; text-align: left; }
    .divider { height: .35mm; margin: 9mm 0 8mm; background: #e4e9ef; }
    .section-title { margin: 0 0 4mm; color: #12305a; font-size: 12pt; font-weight: 700; }
    .customer-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 3mm; }
    .customer-field { min-width: 0; padding: 3mm 4mm; border: .3mm solid #e7ebf0; border-radius: 2mm; background: #fbfcfd; }
    .field-label { margin-bottom: 1mm; color: #718096; font-size: 8pt; }
    .field-value { overflow-wrap: anywhere; color: #1d2c43; font-size: 9.5pt; font-weight: 600; }
    .items { width: 100%; margin-top: 9mm; border-collapse: separate; border-spacing: 0; border: .3mm solid #e4e9ef; border-radius: 2mm; overflow: hidden; }
    .items th { padding: 3mm 3.5mm; background: #12305a; color: #fff; font-size: 8.5pt; font-weight: 600; text-align: right; }
    .items td { padding: 4mm 3.5mm; border-top: .3mm solid #e7ebf0; font-size: 9pt; vertical-align: top; }
    .items .center { text-align: center; }
    .items .numeric { text-align: left; white-space: nowrap; }
    .item-title { color: #17243b; font-size: 10pt; font-weight: 700; }
    .item-description { margin-top: 1mm; color: #718096; font-size: 8pt; }
    .money { display: inline-flex; align-items: baseline; gap: 1.5mm; white-space: nowrap; direction: ltr; unicode-bidi: isolate; }
    .money-value { direction: ltr; unicode-bidi: isolate; }
    .currency-name { direction: rtl; unicode-bidi: isolate; font-size: .88em; }
    .summary { width: 82mm; margin: 7mm 0 0 auto; }
    .summary-row { display: flex; justify-content: space-between; align-items: center; gap: 6mm; padding: 2mm 0; font-size: 9pt; }
    .summary-row + .summary-row { border-top: .25mm solid #edf0f3; }
    .discount-row { color: #a23b3b; }
    .summary-total { margin-top: 2mm; padding: 4mm; border-radius: 2mm; background: #12305a; color: #fff; font-size: 11pt; font-weight: 700; }
    .summary-total .money { font-size: 13pt; }
    .payment-reference { margin-top: 8mm; padding: 3mm 4mm; border-right: 1mm solid #c6a15b; background: #f7f8fa; color: #53647a; font-size: 8.5pt; }
    .payment-reference .ltr { font-size: 8pt; }
    .footer { display: flex; justify-content: space-between; align-items: flex-end; gap: 8mm; margin-top: auto; padding-top: 12mm; }
    .footer-copy { max-width: 125mm; color: #68788d; font-size: 8pt; line-height: 1.8; }
    .thank-you { margin-bottom: 1.5mm; color: #12305a; font-size: 10pt; font-weight: 700; }
    .seal { width: 25mm; height: 25mm; object-fit: contain; flex: none; }
    @media screen {
      body { background: #edf1f5; }
    }
    @media print {
      :root { background: #fff; }
      html, body { width: 210mm; min-width: 0; min-height: 0; }
      body { padding: 0; }
      .sheet { width: 210mm; min-height: 297mm; margin: 0; box-shadow: none; }
      .items, .summary, .footer, .customer-grid { break-inside: avoid; page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <main class="sheet">
    <div class="topline"></div>
    <header class="header">
      <div class="brand">
        <img class="brand-logo" src="${logo}" alt="LAXALAB">
        <div>
          <div class="brand-name" dir="ltr">LAXALAB</div>
          <div class="brand-subtitle">أكاديمية تدريب</div>
          <div class="brand-contact">
            <span class="ltr" dir="ltr">laxalab.com</span><br>
            <span class="ltr" dir="ltr">info@laxalab.com</span><br>
            <span class="ltr" dir="ltr">+967 770 199 425</span>
          </div>
        </div>
      </div>
      <div class="invoice-meta">
        <h1 class="invoice-title">فاتورة دفع</h1>
        <div class="meta-row"><span class="meta-label">رقم الفاتورة: </span><bdi class="ltr" dir="ltr">${escapeHtml(invoice.receiptNumber)}</bdi></div>
        <div class="meta-row"><span class="meta-label">تاريخ الإصدار: </span><bdi dir="rtl">${escapeHtml(invoice.issuedAt)}</bdi></div>
        <span class="status">مدفوعة</span>
      </div>
    </header>

    <div class="divider"></div>

    <section aria-labelledby="customer-heading">
      <h2 class="section-title" id="customer-heading">بيانات المستفيد</h2>
      <div class="customer-grid">
        <div class="customer-field"><div class="field-label">الاسم</div><div class="field-value">${escapeHtml(invoice.studentName)}</div></div>
        <div class="customer-field"><div class="field-label">البريد الإلكتروني</div><div class="field-value ltr" dir="ltr">${escapeHtml(invoice.studentEmail)}</div></div>
        <div class="customer-field"><div class="field-label">رقم الهاتف</div><div class="field-value ltr" dir="ltr">${escapeHtml(invoice.studentPhone)}</div></div>
      </div>
    </section>

    <table class="items" aria-label="تفاصيل البرنامج والمبالغ">
      <thead><tr>
        <th style="width:39%">البرنامج التدريبي</th>
        <th style="width:25%">الوصف</th>
        <th class="center" style="width:9%">الكمية</th>
        <th class="numeric" style="width:14%">سعر الوحدة</th>
        <th class="numeric" style="width:13%">الإجمالي</th>
      </tr></thead>
      <tbody><tr>
        <td><div class="item-title">${escapeHtml(invoice.courseTitleAr)}</div></td>
        <td><div class="item-description">${escapeHtml(invoice.courseDescription)}</div></td>
        <td class="center">١</td>
        <td class="numeric">${money(invoice.subtotal, invoice.currencyName)}</td>
        <td class="numeric">${money(invoice.subtotal, invoice.currencyName)}</td>
      </tr></tbody>
    </table>

    <section class="summary" aria-label="ملخص المبالغ">
      <div class="summary-row"><span>المجموع الفرعي</span>${money(invoice.subtotal, invoice.currencyName)}</div>
      ${discountRow}
      <div class="summary-row summary-total"><span>الإجمالي النهائي</span>${money(invoice.amount, invoice.currencyName)}</div>
    </section>

    <div class="payment-reference">
      <strong>طريقة الدفع:</strong> ${escapeHtml(invoice.paymentMethod)}
      <span aria-hidden="true">　•　</span>
      <strong>رقم العملية:</strong> <bdi class="ltr" dir="ltr">${escapeHtml(invoice.paymentId)}</bdi>
    </div>

    <footer class="footer">
      <div class="footer-copy">
        <div class="thank-you">شكراً لثقتكم بـ LAXALAB</div>
        <div>هذا السند إثبات استلام للمبلغ الموضح مقابل البرنامج التدريبي، ولا يُعد فاتورة ضريبية.</div>
        <div>للاستفسارات: <span class="ltr" dir="ltr">+967 770 199 425</span> · <span class="ltr" dir="ltr">info@laxalab.com</span></div>
      </div>
      <img class="seal" src="${seal}" alt="ختم LAXALAB Academy">
    </footer>
  </main>
</body>
</html>`;
}
