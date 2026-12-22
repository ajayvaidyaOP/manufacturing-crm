export interface LineInput {
  qty: number;
  rate: number;
  discount_percent?: number | null;
  gst_rate?: number | null;
}

export interface TaxContext {
  companyState: string;
  placeOfSupply?: string | null;
  isExport?: boolean;
  freight?: number;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const normalise = (s?: string | null) => (s ?? '').trim().toLowerCase();

/**
 * GST for an Indian B2B supply.
 * - Export (under LUT) is zero-rated.
 * - Same state as the company → CGST + SGST, otherwise IGST.
 * - Freight charged with goods is a composite supply, taxed at the principal line's rate.
 */
export function computeTotals(lines: LineInput[], ctx: TaxContext) {
  const computed = lines.map((l) => {
    const gross = round2(l.qty * l.rate);
    const discount = round2((gross * (l.discount_percent ?? 0)) / 100);
    const taxable = round2(gross - discount);
    const gstRate = ctx.isExport ? 0 : (l.gst_rate ?? 18);
    return { gross, discount, amount: taxable, gstRate, tax: (taxable * gstRate) / 100 };
  });

  const freight = round2(ctx.freight ?? 0);
  const principal = computed.reduce<(typeof computed)[number] | null>((best, l) => (!best || l.amount > best.amount ? l : best), null);
  const freightTax = (freight * (principal?.gstRate ?? 0)) / 100;

  const subtotal = round2(computed.reduce((s, l) => s + l.gross, 0));
  const discountTotal = round2(computed.reduce((s, l) => s + l.discount, 0));
  const taxable = round2(subtotal - discountTotal);
  const taxTotal = round2(computed.reduce((s, l) => s + l.tax, 0) + freightTax);

  const intraState = !ctx.isExport && normalise(ctx.placeOfSupply ?? ctx.companyState) === normalise(ctx.companyState);
  const cgst = intraState ? round2(taxTotal / 2) : 0;
  const sgst = intraState ? round2(taxTotal - cgst) : 0;
  const igst = !intraState && !ctx.isExport ? taxTotal : 0;

  const exact = round2(taxable + freight + cgst + sgst + igst);
  const total = ctx.isExport ? exact : Math.round(exact);
  return {
    lineAmounts: computed.map((l) => l.amount),
    subtotal,
    discount_total: discountTotal,
    taxable,
    freight,
    cgst,
    sgst,
    igst,
    round_off: round2(total - exact),
    total,
  };
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function underThousand(n: number): string {
  const parts: string[] = [];
  if (n >= 100) parts.push(`${ONES[Math.floor(n / 100)]} Hundred`);
  const rest = n % 100;
  if (rest >= 20) parts.push([TENS[Math.floor(rest / 10)], ONES[rest % 10]].filter(Boolean).join(' '));
  else if (rest) parts.push(ONES[rest]);
  return parts.join(' ');
}

/** Indian numbering system (lakh / crore), as printed on Indian commercial documents. */
export function amountInWords(amount: number, currency = 'INR'): string {
  const whole = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - whole) * 100);
  const indian = currency === 'INR';

  const words = (n: number): string => {
    if (n === 0) return '';
    if (indian) {
      const crore = Math.floor(n / 1_00_00_000);
      const lakh = Math.floor((n % 1_00_00_000) / 1_00_000);
      const thousand = Math.floor((n % 1_00_000) / 1000);
      return [
        crore ? `${words(crore)} Crore` : '',
        lakh ? `${underThousand(lakh)} Lakh` : '',
        thousand ? `${underThousand(thousand)} Thousand` : '',
        underThousand(n % 1000),
      ].filter(Boolean).join(' ');
    }
    const billion = Math.floor(n / 1_000_000_000);
    const million = Math.floor((n % 1_000_000_000) / 1_000_000);
    const thousand = Math.floor((n % 1_000_000) / 1000);
    return [
      billion ? `${underThousand(billion)} Billion` : '',
      million ? `${underThousand(million)} Million` : '',
      thousand ? `${underThousand(thousand)} Thousand` : '',
      underThousand(n % 1000),
    ].filter(Boolean).join(' ');
  };

  const unit = indian ? 'Rupees' : currency;
  const sub = indian ? 'Paise' : 'Cents';
  const main = whole === 0 ? 'Zero' : words(whole);
  return `${unit} ${main}${paise ? ` and ${underThousand(paise)} ${sub}` : ''} Only`;
}
