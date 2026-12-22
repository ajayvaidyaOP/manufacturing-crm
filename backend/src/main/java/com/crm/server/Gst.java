package com.crm.server;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** GST computation for an Indian B2B supply, and amount-in-words (Indian numbering). */
public final class Gst {
    private Gst() {}

    public static double round2(double n) {
        return Math.round((n + Double.MIN_VALUE) * 100.0) / 100.0;
    }

    private static String norm(String s) {
        return s == null ? "" : s.trim().toLowerCase();
    }

    /**
     * Each line: {qty, rate, discount_percent?, gst_rate?}. Returns totals plus
     * "lineAmounts" (taxable amount per line, in order).
     * Export is zero-rated; same state → CGST+SGST, otherwise IGST;
     * freight with goods is a composite supply taxed at the principal line's rate.
     */
    public static Map<String, Object> computeTotals(List<Map<String, Object>> lines, String companyState,
                                                    String placeOfSupply, boolean isExport, double freightIn) {
        List<Double> lineAmounts = new ArrayList<>();
        double subtotal = 0, discountTotal = 0, taxTotal = 0;
        double bestAmount = -1;
        double principalRate = 0;
        for (Map<String, Object> l : lines) {
            double qty = Vals.num(l.get("qty"));
            double rate = Vals.num(l.get("rate"));
            double discPct = l.get("discount_percent") == null ? 0 : Vals.num(l.get("discount_percent"));
            double gross = round2(qty * rate);
            double discount = round2(gross * discPct / 100.0);
            double taxable = round2(gross - discount);
            double gstRate = isExport ? 0 : (l.get("gst_rate") == null ? 18 : Vals.num(l.get("gst_rate")));
            lineAmounts.add(taxable);
            subtotal += gross;
            discountTotal += discount;
            taxTotal += taxable * gstRate / 100.0;
            if (taxable > bestAmount) { bestAmount = taxable; principalRate = gstRate; }
        }
        double freight = round2(freightIn);
        double freightTax = freight * principalRate / 100.0;
        subtotal = round2(subtotal);
        discountTotal = round2(discountTotal);
        double taxable = round2(subtotal - discountTotal);
        taxTotal = round2(taxTotal + freightTax);

        boolean intraState = !isExport && norm(placeOfSupply != null ? placeOfSupply : companyState).equals(norm(companyState));
        double cgst = intraState ? round2(taxTotal / 2) : 0;
        double sgst = intraState ? round2(taxTotal - cgst) : 0;
        double igst = (!intraState && !isExport) ? taxTotal : 0;

        double exact = round2(taxable + freight + cgst + sgst + igst);
        double total = isExport ? exact : Math.round(exact);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("lineAmounts", lineAmounts);
        out.put("subtotal", subtotal);
        out.put("discount_total", discountTotal);
        out.put("taxable", taxable);
        out.put("freight", freight);
        out.put("cgst", cgst);
        out.put("sgst", sgst);
        out.put("igst", igst);
        out.put("round_off", round2(total - exact));
        out.put("total", total);
        return out;
    }

    private static final String[] ONES = {"", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
            "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"};
    private static final String[] TENS = {"", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"};

    private static String underThousand(long n) {
        List<String> parts = new ArrayList<>();
        if (n >= 100) parts.add(ONES[(int) (n / 100)] + " Hundred");
        long rest = n % 100;
        if (rest >= 20) {
            String t = TENS[(int) (rest / 10)];
            String o = ONES[(int) (rest % 10)];
            parts.add(o.isEmpty() ? t : t + " " + o);
        } else if (rest > 0) {
            parts.add(ONES[(int) rest]);
        }
        return String.join(" ", parts).trim();
    }

    /** Indian numbering system (lakh / crore), as printed on Indian commercial documents. */
    public static String amountInWords(double amount, String currency) {
        long whole = (long) Math.floor(Math.abs(amount));
        long paise = Math.round((Math.abs(amount) - whole) * 100);
        boolean indian = "INR".equals(currency == null ? "INR" : currency);
        String main = whole == 0 ? "Zero" : words(whole, indian);
        String unit = indian ? "Rupees" : currency;
        String sub = indian ? "Paise" : "Cents";
        return unit + " " + main + (paise > 0 ? " and " + underThousand(paise) + " " + sub : "") + " Only";
    }

    private static String words(long n, boolean indian) {
        List<String> parts = new ArrayList<>();
        if (indian) {
            long crore = n / 10000000L;
            long lakh = (n % 10000000L) / 100000L;
            long thousand = (n % 100000L) / 1000L;
            if (crore > 0) parts.add(words(crore, true) + " Crore");
            if (lakh > 0) parts.add(underThousand(lakh) + " Lakh");
            if (thousand > 0) parts.add(underThousand(thousand) + " Thousand");
            String last = underThousand(n % 1000);
            if (!last.isEmpty()) parts.add(last);
        } else {
            long billion = n / 1000000000L;
            long million = (n % 1000000000L) / 1000000L;
            long thousand = (n % 1000000L) / 1000L;
            if (billion > 0) parts.add(underThousand(billion) + " Billion");
            if (million > 0) parts.add(underThousand(million) + " Million");
            if (thousand > 0) parts.add(underThousand(thousand) + " Thousand");
            String last = underThousand(n % 1000);
            if (!last.isEmpty()) parts.add(last);
        }
        return String.join(" ", parts).trim();
    }
}
