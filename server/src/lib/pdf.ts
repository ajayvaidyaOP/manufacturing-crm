import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import PDFDocument from 'pdfkit';
import type { Row } from '../db/index.js';
import { amountInWords } from './gst.js';

const NAVY = '#15114a';
const INDIGO = '#3b3285';
const RED = '#e31b23';
const GREY = '#6b7280';
const LINE = '#dcdcea';

const SYMBOL: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED ' };

const niceDate = (d?: string | null) =>
  d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';

export function quotationPdf(res: Response, quote: Row, company: Row, assetsDir: string) {
  const regular = path.join(assetsDir, 'fonts', 'NotoSans-Regular.ttf');
  const bold = path.join(assetsDir, 'fonts', 'NotoSans-Bold.ttf');
  const logo = path.join(assetsDir, 'brand', 'logo.png');

  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, font: regular, info: { Title: quote.quote_no, Author: company.name } });
  doc.registerFont('R', regular).registerFont('B', bold);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${String(quote.quote_no).replace(/[/\\]/g, '-')}.pdf"`);
  doc.pipe(res);

  const left = 40;
  const right = doc.page.width - 40;
  const width = right - left;
  const bottomLimit = doc.page.height - 70;
  const money = (n: number) =>
    `${SYMBOL[quote.currency] ?? `${quote.currency} `}${Number(n).toLocaleString(quote.currency === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // Letterhead
  if (fs.existsSync(logo)) doc.image(logo, left, 34, { width: 165 });
  doc.font('B').fontSize(12).fillColor(NAVY).text(company.name, 250, 32, { width: right - 250, align: 'right' });
  doc.font('R').fontSize(8).fillColor(GREY);
  const contactLines = [company.address, company.gstin && `GSTIN: ${company.gstin}`, [company.phone, company.email].filter(Boolean).join('  |  '), company.website].filter(Boolean);
  for (const line of contactLines) doc.text(String(line), 250, doc.y + 1, { width: right - 250, align: 'right' });
  const ruleY = Math.max(doc.y + 8, 90);
  doc.moveTo(left, ruleY).lineTo(right, ruleY).lineWidth(2).strokeColor(RED).stroke();

  // Title & reference block
  let y = ruleY + 14;
  doc.font('B').fontSize(18).fillColor(INDIGO).text(quote.is_export ? 'EXPORT QUOTATION' : 'QUOTATION', left, y);
  const meta: [string, string][] = [
    ['Quotation No.', quote.quote_no],
    ['Date', niceDate(quote.quote_date)],
    ['Valid Till', niceDate(quote.valid_till)],
    [quote.is_export ? 'Destination' : 'Place of Supply', quote.place_of_supply ?? '—'],
    ['Currency', quote.currency],
  ];
  let my = y;
  for (const [k, v] of meta) {
    doc.font('R').fontSize(8.5).fillColor(GREY).text(k, 340, my, { width: 80 });
    doc.font('B').fillColor(NAVY).text(v, 420, my, { width: right - 420, align: 'right' });
    my += 13;
  }

  // Customer
  const account = quote.account ?? {};
  y += 28;
  doc.font('R').fontSize(8).fillColor(GREY).text('TO', left, y);
  doc.font('B').fontSize(10.5).fillColor(NAVY).text(account.name ?? quote.account_name, left, y + 11, { width: 270 });
  doc.font('R').fontSize(8.5).fillColor('#374151');
  const addr = [account.address, [account.city, account.state, account.country !== 'India' && account.country].filter(Boolean).join(', ')];
  for (const line of addr.filter(Boolean)) doc.text(String(line), left, doc.y + 1, { width: 270 });
  if (account.gstin) doc.text(`GSTIN: ${account.gstin}`, left, doc.y + 1, { width: 270 });
  if (quote.contact) {
    const c = quote.contact;
    doc.font('B').text(`Kind Attn: ${c.name}${c.designation ? `, ${c.designation}` : ''}`, left, doc.y + 4, { width: 270 });
  }
  y = Math.max(doc.y, my) + 10;

  if (quote.subject) {
    doc.font('B').fontSize(9).fillColor(NAVY).text(`Subject: ${quote.subject}`, left, y, { width });
    y = doc.y + 6;
  }
  doc.font('R').fontSize(8.5).fillColor('#374151').text('Dear Sir/Madam, with reference to your enquiry, we are pleased to submit our offer as below:', left, y, { width });
  y = doc.y + 8;

  // Items table
  const cols = [
    { label: '#', w: 18, align: 'left' },
    { label: 'Description', w: 176, align: 'left' },
    { label: 'HSN', w: 40, align: 'left' },
    { label: 'Qty', w: 36, align: 'right' },
    { label: 'Unit', w: 30, align: 'left' },
    { label: 'Rate', w: 72, align: 'right' },
    { label: 'Disc%', w: 30, align: 'right' },
    { label: 'GST%', w: 30, align: 'right' },
    { label: 'Amount', w: width - 432, align: 'right' },
  ] as const;

  const header = () => {
    doc.rect(left, y, width, 18).fill(INDIGO);
    let x = left;
    doc.font('B').fontSize(8).fillColor('white');
    for (const c of cols) {
      doc.text(c.label, x + 4, y + 4.5, { width: c.w - 6, align: c.align, lineBreak: false });
      x += c.w;
    }
    y += 18;
  };
  header();

  quote.items.forEach((item: Row, i: number) => {
    const values = [
      String(i + 1),
      item.description,
      item.hsn_code ?? '',
      Number(item.qty).toLocaleString('en-IN'),
      item.unit ?? '',
      money(item.rate),
      item.discount_percent ? String(item.discount_percent) : '—',
      String(item.gst_rate),
      money(item.amount),
    ];
    doc.font('R').fontSize(8);
    const h = Math.max(...values.map((v, ci) => doc.heightOfString(v, { width: cols[ci].w - 6 }))) + 8;
    if (y + h > bottomLimit) {
      doc.addPage();
      y = 40;
      header();
    }
    if (i % 2 === 1) doc.rect(left, y, width, h).fill('#f6f6fb');
    let x = left;
    doc.fillColor('#111827');
    values.forEach((v, ci) => {
      doc.font('R').fontSize(8).text(v, x + 4, y + 4, { width: cols[ci].w - 6, align: cols[ci].align });
      x += cols[ci].w;
    });
    y += h;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(LINE).stroke();
  });

  // Totals
  const totals: [string, string][] = [['Subtotal', money(quote.subtotal)]];
  if (quote.discount_total) totals.push(['Discount', `- ${money(quote.discount_total)}`]);
  totals.push(['Taxable Value', money(quote.taxable)]);
  if (quote.freight) totals.push(['Freight', money(quote.freight)]);
  if (quote.cgst || quote.sgst) totals.push(['CGST', money(quote.cgst)], ['SGST', money(quote.sgst)]);
  if (quote.igst) totals.push(['IGST', money(quote.igst)]);
  if (quote.is_export) totals.push(['GST (Export under LUT)', money(0)]);
  if (quote.round_off) totals.push(['Round Off', money(quote.round_off)]);

  const blockHeight = totals.length * 14 + 30;
  if (y + blockHeight > bottomLimit) {
    doc.addPage();
    y = 40;
  }
  y += 8;
  const top = y;
  for (const [k, v] of totals) {
    doc.font('R').fontSize(8.5).fillColor(GREY).text(k, 340, y, { width: 110 });
    doc.fillColor('#111827').text(v, 450, y, { width: right - 450 - 4, align: 'right' });
    y += 14;
  }
  doc.rect(336, y + 2, right - 336, 22).fill(NAVY);
  doc.font('B').fontSize(10.5).fillColor('white').text('Grand Total', 344, y + 6.5);
  doc.text(money(quote.total), 420, y + 6.5, { width: right - 420 - 6, align: 'right' });
  const totalsEnd = y + 30;

  doc.font('R').fontSize(8).fillColor(GREY).text('Amount in words', left, top);
  doc.font('B').fontSize(9).fillColor(NAVY).text(amountInWords(quote.total, quote.currency), left, top + 12, { width: 280 });
  y = Math.max(totalsEnd, doc.y) + 12;

  // Terms
  const section = (title: string, body?: string | null) => {
    if (!body) return;
    doc.font('R').fontSize(8.5);
    const h = doc.heightOfString(body, { width }) + 18;
    if (y + h > bottomLimit) {
      doc.addPage();
      y = 40;
    }
    doc.font('B').fontSize(9).fillColor(INDIGO).text(title, left, y);
    doc.font('R').fontSize(8.5).fillColor('#374151').text(body, left, y + 13, { width });
    y = doc.y + 8;
  };
  section('Payment Terms', quote.payment_terms);
  section('Delivery', quote.delivery_terms);
  section('Notes', quote.notes);
  section('Terms & Conditions', String(company.quoteTerms ?? '').split('\n').filter(Boolean).map((t, i) => `${i + 1}. ${t}`).join('\n'));
  section('Bank Details', company.bankDetails);

  if (y + 80 > bottomLimit) {
    doc.addPage();
    y = 40;
  }
  doc.font('B').fontSize(9).fillColor(NAVY).text(`For ${company.name}`, 340, y + 6, { width: right - 340, align: 'right' });
  doc.font('R').fontSize(8.5).fillColor(GREY).text(quote.owner_name ? `Prepared by: ${quote.owner_name}` : '', left, y + 52);
  doc.text('Authorised Signatory', 340, y + 52, { width: right - 340, align: 'right' });

  // Footer + watermark on every page
  const draft = quote.status === 'draft' || quote.approval_status === 'pending';
  const range = doc.bufferedPageRange();
  for (let p = 0; p < range.count; p++) {
    doc.switchToPage(p);
    doc.page.margins.bottom = 0;
    if (draft) {
      doc.save();
      doc.rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] });
      doc.font('B').fontSize(110).fillColor(RED).opacity(0.07).text('DRAFT', 0, doc.page.height / 2 - 70, { width: doc.page.width, align: 'center', lineBreak: false });
      doc.restore();
    }
    const fy = doc.page.height - 40;
    doc.moveTo(left, fy - 8).lineTo(right, fy - 8).lineWidth(1).strokeColor(INDIGO).stroke();
    doc.font('R').fontSize(7.5).fillColor(GREY);
    doc.text(`${company.name}  •  Keeping Railway On Track`, left, fy, { lineBreak: false });
    doc.text(`Page ${p + 1} of ${range.count}`, right - 80, fy, { width: 80, align: 'right', lineBreak: false });
  }
  doc.end();
}
