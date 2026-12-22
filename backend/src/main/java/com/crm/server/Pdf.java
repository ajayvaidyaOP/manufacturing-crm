package com.crm.server;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Dependency-free quotation PDF writer (built-in Helvetica fonts, ASCII-safe text).
 * Layout follows the classic letterhead: company block, customer, item table,
 * GST totals, amount in words, terms, signature and page footer.
 */
public final class Pdf {
    private Pdf() {}

    private static final double PAGE_W = 595, PAGE_H = 842;
    private static final double LEFT = 40, RIGHT = 555, WIDTH = RIGHT - LEFT, BOTTOM = PAGE_H - 70;

    private static final double[] NAVY = rgb(0x15, 0x11, 0x4a);
    private static final double[] INDIGO = rgb(0x3b, 0x32, 0x85);
    private static final double[] RED = rgb(0xe3, 0x1b, 0x23);
    private static final double[] GREY = rgb(0x6b, 0x72, 0x80);
    private static final double[] LINE = rgb(0xdc, 0xdc, 0xea);
    private static final double[] ZEBRA = rgb(0xf6, 0xf6, 0xfb);
    private static final double[] DARK = rgb(0x11, 0x18, 0x27);
    private static final double[] BODY = rgb(0x37, 0x41, 0x51);
    private static final double[] WHITE = rgb(1, 1, 1);

    private static double[] rgb(int r, int g, int b) {
        return new double[]{r / 255.0, g / 255.0, b / 255.0};
    }

    private static String fmt(double v) {
        return String.format(Locale.ROOT, "%.3f", v);
    }

    // Helvetica AFM widths for ASCII 32..126 (approx), used for wrapping/alignment.
    private static final int[] W = {
            278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
            556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
            667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
            667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
            556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556,
            556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
    };

    private static double textWidth(String s, double size) {
        double w = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            int idx = c - 32;
            w += (idx >= 0 && idx < W.length ? W[idx] : 556) * size / 1000.0;
        }
        return w;
    }

    static String sanitize(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\u20B9' -> sb.append("Rs.");
                case '\u20AC' -> sb.append("EUR ");
                case '\u00A3' -> sb.append("GBP ");
                case '\u2013', '\u2014' -> sb.append('-');
                case '\u00B7', '\u2022' -> sb.append('-');
                case '\u2018', '\u2019' -> sb.append('\'');
                case '\u201C', '\u201D' -> sb.append('"');
                case '\u2026' -> sb.append("...");
                default -> {
                    if (c >= 32 && c < 127) sb.append(c);
                    else if (c == '\n' || c == '\t') sb.append(' ');
                    else sb.append('?');
                }
            }
        }
        return sb.toString();
    }

    private static String escape(String s) {
        return sanitize(s).replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)");
    }

    private static List<String> wrap(String text, double size, double maxWidth) {
        List<String> lines = new ArrayList<>();
        if (text == null || text.isEmpty()) return lines;
        for (String para : text.split("\n")) {
            if (para.isBlank()) { lines.add(""); continue; }
            StringBuilder cur = new StringBuilder();
            for (String word : para.split(" ")) {
                if (word.isEmpty()) continue;
                String trial = cur.length() == 0 ? word : cur + " " + word;
                if (textWidth(trial, size) > maxWidth && cur.length() > 0) {
                    lines.add(cur.toString());
                    cur = new StringBuilder(word);
                } else {
                    cur = new StringBuilder(trial);
                }
                while (textWidth(cur.toString(), size) > maxWidth && cur.length() > 1) {
                    int cut = cur.length() - 1;
                    while (cut > 1 && textWidth(cur.substring(0, cut), size) > maxWidth) cut--;
                    lines.add(cur.substring(0, cut));
                    cur = new StringBuilder(cur.substring(cut));
                }
            }
            if (cur.length() > 0) lines.add(cur.toString());
        }
        return lines;
    }

    private static String groupIndian(long n) {
        String s = String.valueOf(Math.abs(n));
        if (s.length() <= 3) return (n < 0 ? "-" : "") + s;
        StringBuilder sb = new StringBuilder(s.substring(0, s.length() - 3));
        // insert commas every 2 from the right of the head part
        int headLen = s.length() - 3;
        StringBuilder grouped = new StringBuilder();
        int first = headLen % 2 == 0 ? 2 : 1;
        grouped.append(s, 0, Math.min(first, headLen));
        for (int i = first; i < headLen; i += 2) {
            grouped.append(',').append(s, i, Math.min(i + 2, headLen));
        }
        grouped.append(',').append(s.substring(headLen));
        return (n < 0 ? "-" : "") + grouped;
    }

    private static String money(double amount, String currency) {
        String sym = switch (currency == null ? "INR" : currency) {
            case "INR" -> "Rs. ";
            case "USD" -> "$";
            case "EUR" -> "EUR ";
            case "GBP" -> "GBP ";
            case "AED" -> "AED ";
            default -> currency + " ";
        };
        boolean inr = "INR".equals(currency) || currency == null;
        long cents = Math.round(amount * 100.0);
        long whole = cents / 100;
        long frac = Math.abs(cents % 100);
        String grouped;
        if (inr) {
            grouped = groupIndian(whole);
        } else {
            grouped = String.format(Locale.US, "%,d", whole);
        }
        return sym + grouped + "." + String.format("%02d", frac);
    }

    private static String niceDate(String d) {
        if (d == null || d.isBlank()) return "-";
        try {
            return LocalDate.parse(d.trim()).format(DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH));
        } catch (Exception e) {
            return d;
        }
    }

    // ---- page builder ----

    private static final class Doc {
        final List<List<String>> pages = new ArrayList<>();
        List<String> cur = new ArrayList<>();

        Doc() { pages.add(cur); }

        void op(String s) { cur.add(s); }

        void newPage() {
            cur = new ArrayList<>();
            pages.add(cur);
        }

        void fill(double[] c) { op(fmt(c[0]) + " " + fmt(c[1]) + " " + fmt(c[2]) + " rg"); }
        void stroke(double[] c) { op(fmt(c[0]) + " " + fmt(c[1]) + " " + fmt(c[2]) + " RG"); }

        void text(double x, double yTop, double size, boolean bold, double[] color, String s, double alignRightX) {
            String t = sanitize(s == null ? "" : s);
            double tx = x;
            if (alignRightX > 0) tx = alignRightX - textWidth(t, size);
            fill(color);
            op("BT /" + (bold ? "F2" : "F1") + " " + fmt(size) + " Tf " + fmt(tx) + " " + fmt(PAGE_H - yTop)
                    + " Td (" + escape(t) + ") Tj ET");
        }

        void text(double x, double yTop, double size, boolean bold, double[] color, String s) {
            text(x, yTop, size, bold, color, s, -1);
        }

        /** Rectangle given top-origin y. */
        void rect(double x, double yTop, double w, double h, double[] fillColor) {
            fill(fillColor);
            op(fmt(x) + " " + fmt(PAGE_H - yTop - h) + " " + fmt(w) + " " + fmt(h) + " re f");
        }

        void hline(double x1, double x2, double yTop, double width, double[] color) {
            stroke(color);
            op(fmt(width) + " w " + fmt(x1) + " " + fmt(PAGE_H - yTop) + " m " + fmt(x2) + " " + fmt(PAGE_H - yTop) + " l S");
        }
    }

    public static byte[] quotationPdf(Map<String, Object> quote, Map<String, Object> company) {
        Doc doc = new Doc();
        String currency = Vals.str(quote.get("currency"), "INR");
        boolean isExport = Vals.truthy(quote.get("is_export"));

        // Letterhead
        doc.text(250, 44, 12, true, NAVY, Vals.str(company.get("name"), ""), RIGHT);
        double y = 58;
        List<String> contactLines = new ArrayList<>();
        if (notBlank(company.get("address"))) contactLines.add(Vals.str(company.get("address")));
        if (notBlank(company.get("gstin"))) contactLines.add("GSTIN: " + Vals.str(company.get("gstin")));
        String phoneEmail = joinNonBlank("  |  ", Vals.str(company.get("phone")), Vals.str(company.get("email")));
        if (!phoneEmail.isEmpty()) contactLines.add(phoneEmail);
        if (notBlank(company.get("website"))) contactLines.add(Vals.str(company.get("website")));
        for (String line : contactLines) {
            doc.text(250, y, 8, false, GREY, line, RIGHT);
            y += 11;
        }
        double ruleY = Math.max(y + 8, 90);
        doc.hline(LEFT, RIGHT, ruleY, 2, RED);

        double titleY = ruleY + 24;
        doc.text(LEFT, titleY, 18, true, INDIGO, isExport ? "EXPORT QUOTATION" : "QUOTATION");
        String[][] meta = {
                {"Quotation No.", Vals.str(quote.get("quote_no"), "-")},
                {"Date", niceDate(Vals.getStr(quote, "quote_date"))},
                {"Valid Till", niceDate(Vals.getStr(quote, "valid_till"))},
                {isExport ? "Destination" : "Place of Supply", vstr(quote.get("place_of_supply"))},
                {"Currency", currency},
        };
        double my = titleY - 4;
        for (String[] kv : meta) {
            doc.text(340, my, 8.5, false, GREY, kv[0]);
            doc.text(420, my, 8.5, true, NAVY, kv[1], RIGHT);
            my += 13;
        }

        // Customer block
        @SuppressWarnings("unchecked")
        Map<String, Object> account = quote.get("account") instanceof Map ? (Map<String, Object>) quote.get("account") : Map.of();
        @SuppressWarnings("unchecked")
        Map<String, Object> contact = quote.get("contact") instanceof Map ? (Map<String, Object>) quote.get("contact") : null;
        y = Math.max(titleY + 10, my) + 18;
        doc.text(LEFT, y, 8, false, GREY, "TO");
        y += 13;
        String custName = Vals.str(account.get("name"), Vals.str(quote.get("account_name"), ""));
        for (String line : wrap(custName, 10.5, 270)) {
            doc.text(LEFT, y, 10.5, true, NAVY, line);
            y += 14;
        }
        List<String> addrLines = new ArrayList<>();
        if (notBlank(account.get("address"))) addrLines.add(Vals.str(account.get("address")));
        String cityLine = joinNonBlank(", ", Vals.str(account.get("city")), Vals.str(account.get("state")),
                "India".equals(Vals.str(account.get("country"))) ? "" : Vals.str(account.get("country")));
        if (!cityLine.isEmpty()) addrLines.add(cityLine);
        for (String a : addrLines) {
            for (String line : wrap(a, 8.5, 270)) {
                doc.text(LEFT, y, 8.5, false, BODY, line);
                y += 11;
            }
        }
        if (notBlank(account.get("gstin"))) {
            doc.text(LEFT, y, 8.5, false, BODY, "GSTIN: " + Vals.str(account.get("gstin")));
            y += 11;
        }
        if (contact != null) {
            String attn = "Kind Attn: " + Vals.str(contact.get("name"), "")
                    + (notBlank(contact.get("designation")) ? ", " + Vals.str(contact.get("designation")) : "");
            doc.text(LEFT, y + 3, 8.5, true, BODY, attn);
            y += 14;
        }
        y += 6;

        if (notBlank(quote.get("subject"))) {
            for (String line : wrap("Subject: " + Vals.str(quote.get("subject")), 9, WIDTH)) {
                doc.text(LEFT, y, 9, true, NAVY, line);
                y += 12;
            }
            y += 2;
        }
        for (String line : wrap("Dear Sir/Madam, with reference to your enquiry, we are pleased to submit our offer as below:", 8.5, WIDTH)) {
            doc.text(LEFT, y, 8.5, false, BODY, line);
            y += 11;
        }
        y += 6;

        // Items table
        double[] cols = {18, 176, 40, 36, 30, 72, 30, 30, WIDTH - 432};
        String[] labels = {"#", "Description", "HSN", "Qty", "Unit", "Rate", "Disc%", "GST%", "Amount"};
        boolean[] rightAlign = {false, false, false, true, false, true, true, true, true};

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = quote.get("items") instanceof List ? (List<Map<String, Object>>) quote.get("items") : List.of();

        y = drawHeader(doc, y, cols, labels);
        for (int i = 0; i < items.size(); i++) {
            Map<String, Object> item = items.get(i);
            List<String> descLines = wrap(Vals.str(item.get("description"), ""), 8, cols[1] - 8);
            int lineCount = Math.max(1, descLines.size());
            double rowH = lineCount * 10 + 8;
            if (y + rowH > BOTTOM) {
                doc.newPage();
                y = 40;
                y = drawHeader(doc, y, cols, labels);
            }
            double rowTop = y;
            if (i % 2 == 1) doc.rect(LEFT, rowTop, WIDTH, rowH, ZEBRA);
            String[] values = {
                    String.valueOf(i + 1),
                    null, // description drawn from wrapped lines
                    vstr(item.get("hsn_code")),
                    trimNum(Vals.num(item.get("qty"))),
                    vstr(item.get("unit")),
                    money(Vals.num(item.get("rate")), currency),
                    Vals.num(item.get("discount_percent")) != 0 ? trimNum(Vals.num(item.get("discount_percent"))) : "-",
                    trimNum(Vals.num(item.get("gst_rate"))),
                    money(Vals.num(item.get("amount")), currency),
            };
            double x = LEFT;
            for (int c = 0; c < cols.length; c++) {
                double cellX = x + 4;
                if (c == 1) {
                    for (int li = 0; li < descLines.size(); li++) {
                        doc.text(cellX, rowTop + 12 + li * 10, 8, false, DARK, descLines.get(li));
                    }
                } else {
                    String v = values[c];
                    if (rightAlign[c]) doc.text(cellX, rowTop + 12, 8, false, DARK, v, x + cols[c] - 2);
                    else doc.text(cellX, rowTop + 12, 8, false, DARK, v);
                }
                x += cols[c];
            }
            y = rowTop + rowH;
            doc.hline(LEFT, RIGHT, y, 0.5, LINE);
        }

        // Totals
        List<String[]> totals = new ArrayList<>();
        totals.add(new String[]{"Subtotal", money(Vals.num(quote.get("subtotal")), currency)});
        if (Vals.num(quote.get("discount_total")) != 0) totals.add(new String[]{"Discount", "- " + money(Vals.num(quote.get("discount_total")), currency)});
        totals.add(new String[]{"Taxable Value", money(Vals.num(quote.get("taxable")), currency)});
        if (Vals.num(quote.get("freight")) != 0) totals.add(new String[]{"Freight", money(Vals.num(quote.get("freight")), currency)});
        if (Vals.num(quote.get("cgst")) != 0 || Vals.num(quote.get("sgst")) != 0) {
            totals.add(new String[]{"CGST", money(Vals.num(quote.get("cgst")), currency)});
            totals.add(new String[]{"SGST", money(Vals.num(quote.get("sgst")), currency)});
        }
        if (Vals.num(quote.get("igst")) != 0) totals.add(new String[]{"IGST", money(Vals.num(quote.get("igst")), currency)});
        if (isExport) totals.add(new String[]{"GST (Export under LUT)", money(0, currency)});
        if (Vals.num(quote.get("round_off")) != 0) totals.add(new String[]{"Round Off", money(Vals.num(quote.get("round_off")), currency)});

        double blockH = totals.size() * 14 + 30;
        if (y + blockH > BOTTOM) {
            doc.newPage();
            y = 40;
        }
        y += 8;
        double totalsTop = y;
        for (String[] t : totals) {
            doc.text(340, y, 8.5, false, GREY, t[0]);
            doc.text(450, y, 8.5, false, DARK, t[1], RIGHT - 4);
            y += 14;
        }
        doc.rect(336, y + 2, RIGHT - 336, 22, NAVY);
        doc.text(344, y + 17, 10.5, true, WHITE, "Grand Total");
        doc.text(420, y + 17, 10.5, true, WHITE, money(Vals.num(quote.get("total")), currency), RIGHT - 6);
        double totalsEnd = y + 30;

        doc.text(LEFT, totalsTop, 8, false, GREY, "Amount in words");
        double wy = totalsTop + 12;
        for (String line : wrap(Gst.amountInWords(Vals.num(quote.get("total")), currency), 9, 280)) {
            doc.text(LEFT, wy, 9, true, NAVY, line);
            wy += 12;
        }
        y = Math.max(totalsEnd, wy) + 12;

        y = section(doc, y, "Payment Terms", Vals.str(quote.get("payment_terms")));
        y = section(doc, y, "Delivery", Vals.str(quote.get("delivery_terms")));
        y = section(doc, y, "Notes", Vals.str(quote.get("notes")));
        List<String> termLines = new ArrayList<>();
        String terms = Vals.str(company.get("quoteTerms"), "");
        int idx = 1;
        for (String t : terms.split("\n")) {
            if (!t.isBlank()) termLines.add((idx++) + ". " + t.trim());
        }
        y = section(doc, y, "Terms & Conditions", String.join("\n", termLines));
        y = section(doc, y, "Bank Details", Vals.str(company.get("bankDetails")));

        if (y + 80 > BOTTOM) {
            doc.newPage();
            y = 40;
        }
        doc.text(340, y + 14, 9, true, NAVY, "For " + Vals.str(company.get("name"), ""), RIGHT);
        if (notBlank(quote.get("owner_name"))) doc.text(LEFT, y + 58, 8.5, false, GREY, "Prepared by: " + Vals.str(quote.get("owner_name")));
        doc.text(340, y + 58, 8.5, false, GREY, "Authorised Signatory", RIGHT);

        boolean draft = "draft".equals(Vals.getStr(quote, "status")) || "pending".equals(Vals.getStr(quote, "approval_status"));

        return assemble(doc.pages, draft, Vals.str(company.get("name"), ""), Vals.str(quote.get("quote_no"), "quotation"));
    }

    /** Shared letterhead; returns the y of the red rule under the company block. */
    private static double letterhead(Doc doc, Map<String, Object> company) {
        doc.text(250, 44, 12, true, NAVY, Vals.str(company.get("name"), ""), RIGHT);
        double y = 58;
        List<String> contactLines = new ArrayList<>();
        if (notBlank(company.get("address"))) contactLines.add(Vals.str(company.get("address")));
        if (notBlank(company.get("gstin"))) contactLines.add("GSTIN: " + Vals.str(company.get("gstin")));
        String phoneEmail = joinNonBlank("  |  ", Vals.str(company.get("phone")), Vals.str(company.get("email")));
        if (!phoneEmail.isEmpty()) contactLines.add(phoneEmail);
        if (notBlank(company.get("website"))) contactLines.add(Vals.str(company.get("website")));
        for (String line : contactLines) {
            doc.text(250, y, 8, false, GREY, line, RIGHT);
            y += 11;
        }
        double ruleY = Math.max(y + 8, 90);
        doc.hline(LEFT, RIGHT, ruleY, 2, RED);
        return ruleY;
    }

    /** GST tax invoice from a confirmed order (same layout family as the quotation). */
    public static byte[] invoicePdf(Map<String, Object> order, Map<String, Object> account, Map<String, Object> company) {
        Doc doc = new Doc();
        String currency = Vals.str(order.get("currency"), "INR");
        if (account == null) account = Map.of();
        double ruleY = letterhead(doc, company);

        String orderNo = Vals.str(order.get("order_no"), "-");
        String invNo = orderNo.startsWith("CO/") ? "INV/" + orderNo.substring(3) : "INV/" + orderNo;
        double titleY = ruleY + 24;
        doc.text(LEFT, titleY, 18, true, INDIGO, "TAX INVOICE");
        String place = notBlank(order.get("place_of_supply")) ? Vals.str(order.get("place_of_supply")) : "-";
        String[][] meta = {
                {"Invoice No.", invNo},
                {"Invoice Date", niceDate(Vals.getStr(order, "order_date"))},
                {"Order No.", orderNo},
                {"Customer PO", Vals.str(order.get("po_number"), "-")},
                {"Place of Supply", place},
                {"Currency", currency},
        };
        double my = titleY - 4;
        for (String[] kv : meta) {
            doc.text(340, my, 8.5, false, GREY, kv[0]);
            doc.text(420, my, 8.5, true, NAVY, kv[1], RIGHT);
            my += 13;
        }

        // Buyer block
        double y = Math.max(titleY + 10, my) + 18;
        doc.text(LEFT, y, 8, false, GREY, "BILL TO");
        y += 13;
        for (String line : wrap(Vals.str(account.get("name"), Vals.str(order.get("account_name"), "")), 10.5, 270)) {
            doc.text(LEFT, y, 10.5, true, NAVY, line);
            y += 14;
        }
        List<String> addrLines = new ArrayList<>();
        if (notBlank(account.get("address"))) addrLines.add(Vals.str(account.get("address")));
        String cityLine = joinNonBlank(", ", Vals.str(account.get("city")), Vals.str(account.get("state")),
                "India".equals(Vals.str(account.get("country"))) ? "" : Vals.str(account.get("country")));
        if (!cityLine.isEmpty()) addrLines.add(cityLine);
        for (String a : addrLines) {
            for (String line : wrap(a, 8.5, 270)) {
                doc.text(LEFT, y, 8.5, false, BODY, line);
                y += 11;
            }
        }
        if (notBlank(account.get("gstin"))) {
            doc.text(LEFT, y, 8.5, false, BODY, "GSTIN: " + Vals.str(account.get("gstin")));
            y += 11;
        }
        y += 8;

        // Items table
        double[] cols = {18, 176, 40, 36, 30, 72, 30, 30, WIDTH - 432};
        String[] labels = {"#", "Description", "HSN", "Qty", "Unit", "Rate", "Disc%", "GST%", "Amount"};
        boolean[] rightAlign = {false, false, false, true, false, true, true, true, true};
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = order.get("items") instanceof List ? (List<Map<String, Object>>) order.get("items") : List.of();
        y = drawHeader(doc, y, cols, labels);
        for (int i = 0; i < items.size(); i++) {
            Map<String, Object> item = items.get(i);
            List<String> descLines = wrap(Vals.str(item.get("description"), ""), 8, cols[1] - 8);
            double rowH = Math.max(1, descLines.size()) * 10 + 8;
            if (y + rowH > BOTTOM) {
                doc.newPage();
                y = 40;
                y = drawHeader(doc, y, cols, labels);
            }
            double rowTop = y;
            if (i % 2 == 1) doc.rect(LEFT, rowTop, WIDTH, rowH, ZEBRA);
            String[] values = {
                    String.valueOf(i + 1),
                    null,
                    vstr(item.get("hsn_code")),
                    trimNum(Vals.num(item.get("qty"))),
                    vstr(item.get("unit")),
                    money(Vals.num(item.get("rate")), currency),
                    Vals.num(item.get("discount_percent")) != 0 ? trimNum(Vals.num(item.get("discount_percent"))) : "-",
                    trimNum(Vals.num(item.get("gst_rate"))),
                    money(Vals.num(item.get("amount")), currency),
            };
            double x = LEFT;
            for (int c = 0; c < cols.length; c++) {
                double cellX = x + 4;
                if (c == 1) {
                    for (int li = 0; li < descLines.size(); li++) {
                        doc.text(cellX, rowTop + 12 + li * 10, 8, false, DARK, descLines.get(li));
                    }
                } else if (rightAlign[c]) {
                    doc.text(cellX, rowTop + 12, 8, false, DARK, values[c], x + cols[c] - 2);
                } else {
                    doc.text(cellX, rowTop + 12, 8, false, DARK, values[c]);
                }
                x += cols[c];
            }
            y = rowTop + rowH;
            doc.hline(LEFT, RIGHT, y, 0.5, LINE);
        }

        // Totals
        List<String[]> totals = new ArrayList<>();
        totals.add(new String[]{"Subtotal", money(Vals.num(order.get("subtotal")), currency)});
        if (Vals.num(order.get("discount_total")) != 0) totals.add(new String[]{"Discount", "- " + money(Vals.num(order.get("discount_total")), currency)});
        totals.add(new String[]{"Taxable Value", money(Vals.num(order.get("taxable")), currency)});
        if (Vals.num(order.get("freight")) != 0) totals.add(new String[]{"Freight", money(Vals.num(order.get("freight")), currency)});
        if (Vals.num(order.get("cgst")) != 0 || Vals.num(order.get("sgst")) != 0) {
            totals.add(new String[]{"CGST", money(Vals.num(order.get("cgst")), currency)});
            totals.add(new String[]{"SGST", money(Vals.num(order.get("sgst")), currency)});
        }
        if (Vals.num(order.get("igst")) != 0) totals.add(new String[]{"IGST", money(Vals.num(order.get("igst")), currency)});
        if (Vals.num(order.get("round_off")) != 0) totals.add(new String[]{"Round Off", money(Vals.num(order.get("round_off")), currency)});
        double received = Vals.num(order.get("amount_received"));
        double balance = Gst.round2(Vals.num(order.get("total")) - received);
        if (received != 0) totals.add(new String[]{"Received so far", money(received, currency)});
        if (balance != 0) totals.add(new String[]{"Balance Due", money(balance, currency)});

        double blockH = totals.size() * 14 + 30;
        if (y + blockH > BOTTOM) {
            doc.newPage();
            y = 40;
        }
        y += 8;
        double totalsTop = y;
        for (String[] t : totals) {
            doc.text(340, y, 8.5, false, GREY, t[0]);
            doc.text(450, y, 8.5, false, DARK, t[1], RIGHT - 4);
            y += 14;
        }
        doc.rect(336, y + 2, RIGHT - 336, 22, NAVY);
        doc.text(344, y + 17, 10.5, true, WHITE, "Grand Total");
        doc.text(420, y + 17, 10.5, true, WHITE, money(Vals.num(order.get("total")), currency), RIGHT - 6);
        double totalsEnd = y + 30;

        doc.text(LEFT, totalsTop, 8, false, GREY, "Amount in words");
        double wy = totalsTop + 12;
        for (String line : wrap(Gst.amountInWords(Vals.num(order.get("total")), currency), 9, 280)) {
            doc.text(LEFT, wy, 9, true, NAVY, line);
            wy += 12;
        }
        y = Math.max(totalsEnd, wy) + 12;

        y = section(doc, y, "Payment Terms", Vals.str(order.get("payment_terms")));
        y = section(doc, y, "Delivery", Vals.str(order.get("delivery_terms")));
        y = section(doc, y, "Notes", Vals.str(order.get("notes")));
        y = section(doc, y, "Bank Details", Vals.str(company.get("bankDetails")));

        if (y + 80 > BOTTOM) {
            doc.newPage();
            y = 40;
        }
        doc.text(340, y + 14, 9, true, NAVY, "For " + Vals.str(company.get("name"), ""), RIGHT);
        doc.text(340, y + 58, 8.5, false, GREY, "Authorised Signatory", RIGHT);

        return assemble(doc.pages, false, Vals.str(company.get("name"), ""), invNo);
    }

    /** Payment receipt for a single payment received against an order. */
    public static byte[] receiptPdf(Map<String, Object> order, Map<String, Object> payment, Map<String, Object> company) {
        Doc doc = new Doc();
        String currency = Vals.str(order.get("currency"), "INR");
        double ruleY = letterhead(doc, company);

        String receiptNo = "RCPT/" + Vals.str(payment.get("id"), "-");
        double titleY = ruleY + 24;
        doc.text(LEFT, titleY, 18, true, INDIGO, "PAYMENT RECEIPT");
        String[][] meta = {
                {"Receipt No.", receiptNo},
                {"Date", niceDate(Vals.getStr(payment, "paid_on"))},
                {"Order No.", Vals.str(order.get("order_no"), "-")},
                {"Customer PO", Vals.str(order.get("po_number"), "-")},
        };
        double my = titleY - 4;
        for (String[] kv : meta) {
            doc.text(340, my, 8.5, false, GREY, kv[0]);
            doc.text(420, my, 8.5, true, NAVY, kv[1], RIGHT);
            my += 13;
        }

        double y = Math.max(titleY + 10, my) + 10;
        double amount = Vals.num(payment.get("amount"));
        String thanks = "Received with thanks from M/s " + Vals.str(order.get("account_name"), "")
                + " the sum of " + money(amount, currency) + " towards Order " + Vals.str(order.get("order_no"), "") + ".";
        for (String line : wrap(thanks, 10, WIDTH)) {
            doc.text(LEFT, y, 10, false, BODY, line);
            y += 14;
        }
        y += 10;

        double received = Vals.num(order.get("amount_received"));
        double balance = Gst.round2(Vals.num(order.get("total")) - received);
        List<String[]> rows = new ArrayList<>();
        rows.add(new String[]{"Amount received", money(amount, currency)});
        if (notBlank(payment.get("mode"))) rows.add(new String[]{"Mode", Vals.str(payment.get("mode"))});
        if (notBlank(payment.get("reference"))) rows.add(new String[]{"Reference (UTR / Cheque No.)", Vals.str(payment.get("reference"))});
        rows.add(new String[]{"Order total", money(Vals.num(order.get("total")), currency)});
        rows.add(new String[]{"Total received so far", money(received, currency)});
        rows.add(new String[]{"Balance due", money(balance, currency)});
        for (String[] r : rows) {
            doc.text(LEFT, y, 9, false, GREY, r[0]);
            doc.text(250, y, 9, true, DARK, r[1]);
            y += 16;
        }
        y += 6;
        doc.text(LEFT, y, 8, false, GREY, "Amount in words");
        y += 12;
        for (String line : wrap(Gst.amountInWords(amount, currency), 9.5, WIDTH)) {
            doc.text(LEFT, y, 9.5, true, NAVY, line);
            y += 13;
        }

        if (y + 80 > BOTTOM) {
            doc.newPage();
            y = 40;
        }
        doc.text(340, y + 20, 9, true, NAVY, "For " + Vals.str(company.get("name"), ""), RIGHT);
        doc.text(340, y + 64, 8.5, false, GREY, "Authorised Signatory", RIGHT);

        return assemble(doc.pages, false, Vals.str(company.get("name"), ""), receiptNo);
    }

    private static double drawHeader(Doc doc, double y, double[] cols, String[] labels) {
        doc.rect(LEFT, y, WIDTH, 18, INDIGO);
        double x = LEFT;
        for (int i = 0; i < cols.length; i++) {
            doc.text(x + 4, y + 12.5, 8, true, WHITE, labels[i]);
            x += cols[i];
        }
        return y + 18;
    }

    private static double section(Doc doc, double y, String title, String body) {
        if (body == null || body.isBlank()) return y;
        List<String> lines = wrap(body, 8.5, WIDTH);
        double h = lines.size() * 11 + 18;
        if (y + h > BOTTOM) {
            doc.newPage();
            y = 40;
        }
        doc.text(LEFT, y, 9, true, INDIGO, title);
        y += 13;
        for (String line : lines) {
            doc.text(LEFT, y, 8.5, false, BODY, line);
            y += 11;
        }
        return y + 8;
    }

    private static boolean notBlank(Object v) {
        String s = Vals.str(v);
        return s != null && !s.isBlank();
    }

    private static String vstr(Object v) {
        String s = Vals.str(v);
        return s == null ? "" : s;
    }

    private static String trimNum(double d) {
        if (d == Math.rint(d) && Math.abs(d) < 1e15) return String.valueOf((long) d);
        String s = String.valueOf(d);
        return s;
    }

    private static String joinNonBlank(String sep, String... parts) {
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (p == null || p.isBlank()) continue;
            if (sb.length() > 0) sb.append(sep);
            sb.append(p.trim());
        }
        return sb.toString();
    }

    private static byte[] assemble(List<List<String>> pages, boolean draft, String companyName, String title) {
        int pageCount = pages.size();
        // Object layout: 1 catalog, 2 pages, 3 font regular, 4 font bold, 5 extgstate,
        // then per page: page object + content object.
        int firstPageObj = 6;
        List<byte[]> objects = new ArrayList<>();
        objects.add(null); // 1 catalog (filled below)
        StringBuilder kids = new StringBuilder();
        for (int i = 0; i < pageCount; i++) {
            if (i > 0) kids.append(' ');
            kids.append((firstPageObj + i * 2) + " 0 R");
        }
        objects.add(("<< /Type /Pages /Kids [" + kids + "] /Count " + pageCount + " >>").getBytes(StandardCharsets.ISO_8859_1));
        objects.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>".getBytes(StandardCharsets.ISO_8859_1));
        objects.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>".getBytes(StandardCharsets.ISO_8859_1));
        objects.add("<< /Type /ExtGState /CA 0.07 /ca 0.07 >>".getBytes(StandardCharsets.ISO_8859_1));

        for (int i = 0; i < pageCount; i++) {
            int contentObj = firstPageObj + i * 2 + 1;
            String pageObj = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
                    + "/Resources << /Font << /F1 3 0 R /F2 4 0 R >> /ExtGState << /GS1 5 0 R >> >> "
                    + "/Contents " + contentObj + " 0 R >>";
            objects.add(pageObj.getBytes(StandardCharsets.ISO_8859_1));

            List<String> ops = new ArrayList<>(pages.get(i));
            // Footer
            double fy = PAGE_H - 40;
            ops.add(colorOp(INDIGO, false));
            ops.add(fmt(1) + " w " + fmt(LEFT) + " " + fmt(fy - 8) + " m " + fmt(RIGHT) + " " + fmt(fy - 8) + " l S");
            String left = companyName + "  |  CRM";
            String right = "Page " + (i + 1) + " of " + pageCount;
            ops.add(textOp(LEFT, fy, 7.5, false, GREY, left));
            double rx = RIGHT - textWidth(sanitize(right), 7.5);
            ops.add(textOp(rx, fy, 7.5, false, GREY, right));
            if (draft) {
                double w = textWidth("DRAFT", 110);
                double th = Math.toRadians(35);
                double a = Math.cos(th), b = -Math.sin(th), c = Math.sin(th), d = Math.cos(th);
                ops.add("q /GS1 gs");
                ops.add("1 0 0 1 " + fmt(PAGE_W / 2) + " " + fmt(PAGE_H / 2) + " cm");
                ops.add(fmt(a) + " " + fmt(b) + " " + fmt(c) + " " + fmt(d) + " 0 0 cm");
                ops.add("BT /F2 110 Tf " + fmt(RED[0]) + " " + fmt(RED[1]) + " " + fmt(RED[2]) + " rg "
                        + fmt(-w / 2) + " -35 Td (DRAFT) Tj ET");
                ops.add("Q");
            }
            String content = String.join("\n", ops) + "\n";
            byte[] contentBytes = content.getBytes(StandardCharsets.ISO_8859_1);
            ByteArrayOutputStream stream = new ByteArrayOutputStream();
            try {
                stream.write(("<< /Length " + contentBytes.length + " >>\nstream\n").getBytes(StandardCharsets.ISO_8859_1));
                stream.write(contentBytes);
                stream.write("endstream".getBytes(StandardCharsets.ISO_8859_1));
            } catch (Exception e) {
                throw new RuntimeException(e);
            }
            objects.add(stream.toByteArray());
        }
        objects.set(0, ("<< /Type /Catalog /Pages 2 0 R >>").getBytes(StandardCharsets.ISO_8859_1));

        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            out.write("%PDF-1.4\n".getBytes(StandardCharsets.ISO_8859_1));
            List<Long> offsets = new ArrayList<>();
            offsets.add(0L); // object 0 unused
            for (int i = 0; i < objects.size(); i++) {
                offsets.add((long) out.size());
                out.write(((i + 1) + " 0 obj\n").getBytes(StandardCharsets.ISO_8859_1));
                out.write(objects.get(i));
                out.write("\nendobj\n".getBytes(StandardCharsets.ISO_8859_1));
            }
            long xrefPos = out.size();
            int n = objects.size() + 1;
            StringBuilder xref = new StringBuilder();
            xref.append("xref\n0 ").append(n).append('\n');
            xref.append("0000000000 65535 f \n");
            for (int i = 1; i < n; i++) {
                xref.append(String.format("%010d 00000 n \n", offsets.get(i)));
            }
            xref.append("trailer\n<< /Size ").append(n).append(" /Root 1 0 R /Info << /Title (")
                    .append(escape(title)).append(") /Author (").append(escape(companyName)).append(") >> >>\n");
            xref.append("startxref\n").append(xrefPos).append("\n%%EOF\n");
            out.write(xref.toString().getBytes(StandardCharsets.ISO_8859_1));
            return out.toByteArray();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    private static String colorOp(double[] c, boolean stroke) {
        return fmt(c[0]) + " " + fmt(c[1]) + " " + fmt(c[2]) + (stroke ? " RG" : " rg");
    }

    private static String textOp(double x, double yTop, double size, boolean bold, double[] color, String s) {
        return "BT /" + (bold ? "F2" : "F1") + " " + fmt(size) + " Tf " + colorOp(color, false)
                + " " + fmt(x) + " " + fmt(PAGE_H - yTop) + " Td (" + escape(s) + ") Tj ET";
    }
}
