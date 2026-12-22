package com.crm.server;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Quotations (with GST, approval, revise, convert, PDF) and orders (dispatch-gated fulfilment, payments). */
public final class SalesRoutes {
    private SalesRoutes() {}

    private static final List<String> FLOW = List.of("confirmed", "in_production", "inspection", "ready", "dispatched", "delivered", "closed");
    private static final int DISPATCH = FLOW.indexOf("dispatched");

    private static LinkedHashMap<String, Validate.F> itemSpec() {
        return Validate.spec(
                "product_id", Validate.F.id(),
                "description", Validate.F.reqText(500),
                "hsn_code", Validate.F.text(20),
                "unit", Validate.F.text(20),
                "qty", Validate.F.reqNum(0.001),
                "rate", Validate.F.reqNum(0),
                "discount_percent", Validate.F.optNum(0, 100),
                "gst_rate", Validate.F.optNum(0, 100));
    }

    private static LinkedHashMap<String, Validate.F> quoteSpec() {
        return Validate.spec(
                "account_id", Validate.F.reqId(),
                "contact_id", Validate.F.id(),
                "opportunity_id", Validate.F.id(),
                "subject", Validate.F.text(300),
                "quote_date", Validate.F.optDate(),
                "valid_till", Validate.F.date(),
                "place_of_supply", Validate.F.text(100),
                "is_export", Validate.F.bool(),
                "currency", Validate.F.optOneOf(Constants.CURRENCIES),
                "exchange_rate", Validate.F.optNum(0.0001),
                "freight", Validate.F.optNum(0),
                "payment_terms", Validate.F.text(1000),
                "delivery_terms", Validate.F.text(1000),
                "notes", Validate.F.text(3000),
                "owner_id", Validate.F.id(),
                "items", Validate.F.any());
    }

    private record Prepared(Map<String, Object> header, List<Map<String, Object>> lines) {}

    private static Map<String, Object> findRaw(Store s, String table, long id, String entity) {
        Map<String, Object> row = s.find(table, id);
        if (row == null) throw HttpError.notFound(entity);
        return row;
    }

    private static List<Map<String, Object>> quoteItems(Store s, long quoteId) {
        List<Map<String, Object>> items = s.where("quotation_items", i -> Vals.lng(i.get("quotation_id"), -1) == quoteId);
        items.sort(Comparator.comparingDouble(i -> Vals.num(i.get("position"))));
        return items;
    }

    private static List<Map<String, Object>> orderItemRows(Store s, long orderId) {
        List<Map<String, Object>> items = s.where("order_items", i -> Vals.lng(i.get("order_id"), -1) == orderId);
        items.sort(Comparator.comparingDouble(i -> Vals.num(i.get("position"))));
        return items;
    }

    private static Map<String, Object> fullQuote(Store s, long id) {
        Map<String, Object> raw = findRaw(s, "quotations", id, "Quotation");
        Map<String, Object> out = Presenters.quotation(s, raw);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> i : quoteItems(s, id)) items.add(Presenters.copy(i));
        out.put("items", items);
        Map<String, Object> account = s.find("accounts", raw.get("account_id"));
        out.put("account", account == null ? null : Presenters.copy(account));
        Map<String, Object> contact = raw.get("contact_id") == null ? null : s.find("contacts", raw.get("contact_id"));
        out.put("contact", contact == null ? null : Presenters.copy(contact));
        return out;
    }

    private static Map<String, Object> fullOrder(Store s, long id) {
        Map<String, Object> raw = findRaw(s, "orders", id, "Order");
        Map<String, Object> out = Presenters.order(s, raw);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> i : orderItemRows(s, id)) items.add(Presenters.orderItem(s, i));
        out.put("items", items);
        List<Map<String, Object>> payments = s.where("payments", p -> Vals.lng(p.get("order_id"), -1) == id);
        payments.sort(Comparator.comparing((Map<String, Object> p) -> Vals.str(p.get("paid_on"), ""))
                .thenComparingLong(p -> Vals.lng(p.get("id"), 0)));
        List<Map<String, Object>> payOut = new ArrayList<>();
        for (Map<String, Object> p : payments) payOut.add(Presenters.copy(p));
        out.put("payments", payOut);
        List<Map<String, Object>> history = s.where("audit_log", a -> "order".equals(a.get("entity"))
                && Vals.lng(a.get("entity_id"), -1) == id);
        history.sort((a, b) -> Long.compare(Vals.lng(b.get("id"), 0), Vals.lng(a.get("id"), 0)));
        List<Map<String, Object>> histOut = new ArrayList<>();
        for (Map<String, Object> h : history.subList(0, Math.min(30, history.size()))) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("user_name", h.get("user_name"));
            m.put("action", h.get("action"));
            m.put("summary", h.get("summary"));
            m.put("created_at", h.get("created_at"));
            histOut.add(m);
        }
        out.put("history", histOut);
        return out;
    }

    /** Validates references, computes GST and decides whether discount approval is needed. */
    private static Prepared prepareQuote(Store s, MiniHttp.Ctx ctx, Map<String, Object> input, List<Map<String, Object>> items) {
        Map<String, Object> company = s.company();
        Map<String, Object> policy = s.policy();
        Long accountId = Vals.lngObj(input.get("account_id"));
        Map<String, Object> account = accountId == null ? null : s.find("accounts", accountId);
        if (account == null) throw HttpError.badRequest("Choose a customer", Map.of("account_id", "Required"));
        Long contactId = Vals.lngObj(input.get("contact_id"));
        if (contactId != null) {
            Map<String, Object> contact = s.find("contacts", contactId);
            if (contact == null || Vals.lngObj(contact.get("account_id")) == null
                    || !Vals.lngObj(contact.get("account_id")).equals(accountId)) {
                throw HttpError.badRequest("Contact does not belong to this customer", Map.of("contact_id", "Invalid"));
            }
        }
        Long oppId = Vals.lngObj(input.get("opportunity_id"));
        if (oppId != null) {
            Map<String, Object> opp = s.find("opportunities", oppId);
            if (opp == null || Vals.lngObj(opp.get("account_id")) == null
                    || !Vals.lngObj(opp.get("account_id")).equals(accountId)) {
                throw HttpError.badRequest("Deal does not belong to this customer", Map.of("opportunity_id", "Invalid"));
            }
        }

        boolean isExport = input.containsKey("is_export") && input.get("is_export") != null
                ? Vals.truthy(input.get("is_export"))
                : !"India".equals(Vals.str(account.get("country"), "India"));
        String currency = Vals.str(input.get("currency"), "INR");
        if (!"INR".equals(currency) && Vals.num(input.get("exchange_rate")) == 0) {
            throw HttpError.badRequest("Enter the exchange rate to INR", Map.of("exchange_rate", "Required"));
        }
        String placeOfSupply = isExport ? Vals.str(account.get("country"))
                : firstNonBlank(Vals.str(input.get("place_of_supply")), Vals.str(account.get("state")), Vals.str(company.get("state")));
        Map<String, Object> totals = Gst.computeTotals(items, Vals.str(company.get("state")), placeOfSupply,
                isExport, Vals.num(input.get("freight")));

        double maxDiscount = 0;
        for (Map<String, Object> i : items) maxDiscount = Math.max(maxDiscount, Vals.num(i.get("discount_percent")));
        boolean needsApproval = maxDiscount > Vals.num(policy.get("maxDiscountPercent"), 10);
        boolean approver = Auth.can(ctx.user.role(), "quotations", 'a');

        @SuppressWarnings("unchecked")
        List<Double> lineAmounts = (List<Double>) totals.get("lineAmounts");

        Map<String, Object> header = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : input.entrySet()) {
            if (!e.getKey().equals("items")) header.put(e.getKey(), e.getValue());
        }
        for (String k : List.of("subtotal", "discount_total", "taxable", "freight", "cgst", "sgst", "igst", "round_off", "total")) {
            header.put(k, totals.get(k));
        }
        String quoteDate = Vals.str(input.get("quote_date"), TimeUtil.today());
        header.put("quote_date", quoteDate);
        header.put("valid_till", Vals.str(input.get("valid_till")) != null ? input.get("valid_till") : TimeUtil.addDays(quoteDate, 30));
        header.put("is_export", isExport ? 1L : 0L);
        header.put("currency", currency);
        header.put("exchange_rate", "INR".equals(currency) ? 1L : input.get("exchange_rate"));
        header.put("place_of_supply", placeOfSupply);
        header.put("approval_status", !needsApproval ? "not_required" : approver ? "approved" : "pending");
        header.put("approved_by", needsApproval && approver ? ctx.user.id() : null);
        if (!header.containsKey("owner_id") || header.get("owner_id") == null) {
            header.put("owner_id", account.get("owner_id") != null ? account.get("owner_id") : ctx.user.employeeId());
        }

        List<Map<String, Object>> lines = new ArrayList<>();
        for (int i = 0; i < items.size(); i++) {
            Map<String, Object> line = new LinkedHashMap<>(items.get(i));
            line.put("position", (long) (i + 1));
            if (line.get("discount_percent") == null) line.put("discount_percent", 0L);
            line.put("gst_rate", isExport ? 0L : (line.get("gst_rate") == null ? 18L : line.get("gst_rate")));
            line.put("amount", Gst.round2(lineAmounts.get(i)));
            lines.add(line);
        }
        return new Prepared(header, lines);
    }

    private static String firstNonBlank(String... vals) {
        for (String v : vals) if (v != null && !v.isBlank()) return v;
        return null;
    }

    private static void writeLines(Store s, long quoteId, List<Map<String, Object>> lines) {
        for (Map<String, Object> i : quoteItems(s, quoteId)) {
            s.deleteRow("quotation_items", Vals.lng(i.get("id"), -1));
        }
        for (Map<String, Object> line : lines) {
            Map<String, Object> row = new LinkedHashMap<>(line);
            row.put("quotation_id", quoteId);
            s.insert("quotation_items", row);
        }
    }

    private static void linkDeal(Store s, Object opportunityId, double inrValue) {
        Long oppId = Vals.lngObj(opportunityId);
        if (oppId == null) return;
        Map<String, Object> opp = s.find("opportunities", oppId);
        if (opp == null) return;
        Map<String, Object> patch = new LinkedHashMap<>();
        String stage = Vals.getStr(opp, "stage");
        if ("enquiry".equals(stage) || "technical".equals(stage)) patch.putAll(CrmRoutes.stagePatch("quotation"));
        if (Vals.num(opp.get("value")) == 0) patch.put("value", Gst.round2(inrValue));
        if (!patch.isEmpty()) s.update("opportunities", oppId, patch);
    }

    private static List<Map<String, Object>> parseItems(Map<String, Object> body) {
        Object raw = body.get("items");
        List<Map<String, Object>> rawItems = Validate.asMapList(raw);
        if (rawItems.isEmpty()) {
            throw HttpError.badRequest("Add at least one item", Map.of("items", "Add at least one item"));
        }
        if (rawItems.size() > 100) {
            throw HttpError.badRequest("A quotation can have at most 100 items", Map.of("items", "Too many items"));
        }
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> item : rawItems) {
            items.add(Validate.validate(item, itemSpec(), false));
        }
        return items;
    }

    private static boolean reqBool(Map<String, Object> body, String key) {
        Object v = body.get(key);
        if (!(v instanceof Boolean b)) {
            throw HttpError.badRequest("Invalid value for " + key, Map.of(key, "Required"));
        }
        return b;
    }

    private static String numStr(Object v) {
        double d = Vals.num(v);
        if (d == Math.rint(d) && Math.abs(d) < 1e15) return String.valueOf((long) d);
        return String.valueOf(d);
    }

    public static void register(MiniHttp.Router r) {
        /* ---------- quotations ---------- */
        LinkedHashMap<String, Resource.FilterFn> quoteFilters = new LinkedHashMap<>();
        quoteFilters.put("status", Resource.eq("status"));
        quoteFilters.put("account_id", Resource.eq("account_id"));
        quoteFilters.put("approval_status", Resource.eq("approval_status"));

        r.get("/quotations", "quotations", 'r', ctx -> MiniHttp.Reply.ok(Resource.page(ctx, "quotations",
                (s, c, raw) -> Presenters.quotation(s, raw),
                List.of("quote_no", "subject", "account_name"), quoteFilters,
                Map.of("date", "quote_date", "total", "total", "account", "account_name", "number", "quote_no"),
                Resource.byKeyDefault("quote_date", true), "owner_id", null)));

        r.get("/quotations/:id", "quotations", 'r', ctx -> MiniHttp.Reply.ok(fullQuote(ctx.store, ctx.idParam())));

        r.post("/quotations", "quotations", 'c', ctx -> {
            Store s = ctx.store;
            Map<String, Object> input = Validate.validate(ctx.body(), quoteSpec(), false);
            Prepared p = prepareQuote(s, ctx, input, parseItems(ctx.body()));
            Map<String, Object> header = new LinkedHashMap<>(p.header());
            header.put("quote_no", Records.docNumber(s, "QT", Vals.str(header.get("quote_date"))));
            header.put("status", "draft");
            Map<String, Object> row = s.insert("quotations", header);
            long id = Vals.lng(row.get("id"), -1);
            writeLines(s, id, p.lines());
            linkDeal(s, header.get("opportunity_id"),
                    Vals.num(header.get("taxable")) * Vals.num(header.get("exchange_rate"), 1));
            Records.audit(s, ctx.user, "create", "quotation", id, Vals.str(row.get("quote_no")));
            return MiniHttp.Reply.created(fullQuote(s, id));
        });

        r.put("/quotations/:id", "quotations", 'u', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> existing = findRaw(s, "quotations", id, "Quotation");
            Resource.assertCanEdit(ctx.user, existing);
            if (!"draft".equals(existing.get("status"))) {
                throw HttpError.conflict("Only draft quotations can be edited. Use \"Revise\" for sent quotes.");
            }
            Map<String, Object> input = Validate.validate(ctx.body(), quoteSpec(), false);
            if (input.get("owner_id") == null) input.put("owner_id", existing.get("owner_id"));
            Prepared p = prepareQuote(s, ctx, input, parseItems(ctx.body()));
            s.update("quotations", id, p.header());
            writeLines(s, id, p.lines());
            linkDeal(s, p.header().get("opportunity_id"),
                    Vals.num(p.header().get("taxable")) * Vals.num(p.header().get("exchange_rate"), 1));
            Records.audit(s, ctx.user, "update", "quotation", id, Vals.getStr(existing, "quote_no"));
            return MiniHttp.Reply.ok(fullQuote(s, id));
        });

        r.post("/quotations/:id/status", "quotations", 'u', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> quote = findRaw(s, "quotations", id, "Quotation");
            Resource.assertCanEdit(ctx.user, quote);
            Map<String, Object> input = Validate.validate(ctx.body(),
                    Validate.spec("status", Validate.F.reqOneOf(List.of("sent", "accepted", "rejected"))), false);
            String status = Vals.str(input.get("status"));
            String current = Vals.getStr(quote, "status");
            boolean allowed = ("draft".equals(current) && List.of("sent", "rejected").contains(status))
                    || ("sent".equals(current) && List.of("accepted", "rejected").contains(status));
            if (!allowed) throw HttpError.conflict("A " + current + " quotation cannot be marked " + status);
            String approval = Vals.getStr(quote, "approval_status");
            if (!"rejected".equals(status) && ("pending".equals(approval) || "rejected".equals(approval))) {
                throw HttpError.conflict("This quotation needs manager approval for its discount first");
            }
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("status", status);
            s.update("quotations", id, patch);
            Records.audit(s, ctx.user, status, "quotation", id, Vals.getStr(quote, "quote_no"));
            return MiniHttp.Reply.ok(fullQuote(s, id));
        });

        r.post("/quotations/:id/approval", "quotations", 'a', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> quote = findRaw(s, "quotations", id, "Quotation");
            boolean approve = reqBool(ctx.body(), "approve");
            if (!"pending".equals(quote.get("approval_status"))) {
                throw HttpError.conflict("There is no pending approval on this quotation");
            }
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("approval_status", approve ? "approved" : "rejected");
            patch.put("approved_by", ctx.user.id());
            s.update("quotations", id, patch);
            Records.audit(s, ctx.user, approve ? "approve" : "reject", "quotation", id, Vals.getStr(quote, "quote_no"));
            return MiniHttp.Reply.ok(fullQuote(s, id));
        });

        r.post("/quotations/:id/revise", "quotations", 'c', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> quote = findRaw(s, "quotations", id, "Quotation");
            Resource.assertCanEdit(ctx.user, quote);
            String current = Vals.getStr(quote, "status");
            if ("accepted".equals(current) || "revised".equals(current)) {
                throw HttpError.conflict("An " + current + " quotation cannot be revised");
            }
            long revision = Vals.lng(quote.get("revision"), 0) + 1;
            String base = Vals.str(quote.get("quote_no"), "").replaceFirst("-R\\d+$", "");
            Map<String, Object> copy = new LinkedHashMap<>();
            for (Map.Entry<String, Object> e : quote.entrySet()) {
                if (List.of("id", "created_at", "updated_at").contains(e.getKey())) continue;
                copy.put(e.getKey(), e.getValue());
            }
            copy.put("quote_no", base + "-R" + revision);
            copy.put("revision", revision);
            copy.put("parent_id", id);
            copy.put("status", "draft");
            copy.put("quote_date", TimeUtil.today());
            copy.put("valid_till", TimeUtil.addDays(TimeUtil.today(), 30));
            copy.put("approval_status", "not_required".equals(copy.get("approval_status")) ? "not_required" : "pending");
            copy.put("approved_by", null);
            Map<String, Object> row = s.insert("quotations", copy);
            long newId = Vals.lng(row.get("id"), -1);
            for (Map<String, Object> line : quoteItems(s, id)) {
                Map<String, Object> nl = new LinkedHashMap<>();
                for (Map.Entry<String, Object> e : line.entrySet()) {
                    if (List.of("id", "quotation_id").contains(e.getKey())) continue;
                    nl.put(e.getKey(), e.getValue());
                }
                nl.put("quotation_id", newId);
                s.insert("quotation_items", nl);
            }
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("status", "revised");
            s.update("quotations", id, patch);
            Records.audit(s, ctx.user, "revise", "quotation", newId, base + "-R" + revision);
            return MiniHttp.Reply.created(fullQuote(s, newId));
        });

        r.post("/quotations/:id/convert", "orders", 'c', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> quote = findRaw(s, "quotations", id, "Quotation");
            Resource.assertCanEdit(ctx.user, quote);
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                    "po_number", Validate.F.text(100),
                    "po_date", Validate.F.date(),
                    "delivery_due", Validate.F.date(),
                    "inspection_agency", Validate.F.optOneOf(Constants.INSPECTION_AGENCIES)), false);
            String current = Vals.getStr(quote, "status");
            if (!List.of("sent", "accepted").contains(current)) {
                throw HttpError.conflict("Send the quotation before converting it to an order");
            }
            Map<String, Object> existingOrder = s.firstWhere("orders",
                    o -> Vals.lngObj(o.get("quotation_id")) != null && Vals.lngObj(o.get("quotation_id")) == id);
            if (existingOrder != null) throw HttpError.conflict("An order already exists for this quotation");
            String agency = Vals.str(input.get("inspection_agency"), "none");

            Map<String, Object> order = new LinkedHashMap<>();
            order.put("order_no", Records.docNumber(s, "SO"));
            order.put("quotation_id", id);
            order.put("account_id", quote.get("account_id"));
            order.put("opportunity_id", quote.get("opportunity_id"));
            order.put("po_number", input.get("po_number"));
            order.put("po_date", input.get("po_date"));
            order.put("order_date", TimeUtil.today());
            order.put("delivery_due", input.get("delivery_due"));
            order.put("inspection_agency", agency);
            order.put("inspection_status", "none".equals(agency) ? "not_required" : "pending");
            order.put("currency", quote.get("currency"));
            order.put("exchange_rate", quote.get("exchange_rate"));
            order.put("total", quote.get("total"));
            order.put("total_inr", Gst.round2(Vals.num(quote.get("total")) * Vals.num(quote.get("exchange_rate"), 1)));
            order.put("owner_id", quote.get("owner_id"));
            Map<String, Object> row = s.insert("orders", order);
            long orderId = Vals.lng(row.get("id"), -1);
            for (Map<String, Object> l : quoteItems(s, id)) {
                Map<String, Object> oi = new LinkedHashMap<>();
                oi.put("order_id", orderId);
                oi.put("position", l.get("position"));
                oi.put("product_id", l.get("product_id"));
                oi.put("description", l.get("description"));
                oi.put("unit", l.get("unit"));
                oi.put("qty", l.get("qty"));
                oi.put("rate", l.get("rate"));
                oi.put("discount_percent", l.get("discount_percent"));
                oi.put("gst_rate", l.get("gst_rate"));
                oi.put("amount", l.get("amount"));
                s.insert("order_items", oi);
            }
            Map<String, Object> qp = new LinkedHashMap<>();
            qp.put("status", "accepted");
            s.update("quotations", id, qp);
            if (quote.get("opportunity_id") != null) {
                Map<String, Object> oppPatch = CrmRoutes.stagePatch("won");
                oppPatch.put("value", Gst.round2(Vals.num(quote.get("taxable")) * Vals.num(quote.get("exchange_rate"), 1)));
                s.update("opportunities", Vals.lng(quote.get("opportunity_id"), -1), oppPatch);
            }
            Records.audit(s, ctx.user, "create", "order", orderId, "From " + Vals.getStr(quote, "quote_no"));
            return MiniHttp.Reply.created(Presenters.order(s, s.find("orders", orderId)));
        });

        r.get("/quotations/:id/pdf", "quotations", 'r', ctx -> {
            Store s = ctx.store;
            Map<String, Object> quote = fullQuote(s, ctx.idParam());
            byte[] pdf = Pdf.quotationPdf(quote, s.company());
            return MiniHttp.Reply.bytes(pdf, "application/pdf", Vals.str(quote.get("quote_no"), "quotation") + ".pdf");
        });

        r.get("/orders/:id/invoice", "orders", 'r', ctx -> {
            Store s = ctx.store;
            Map<String, Object> order = fullOrder(s, ctx.idParam());
            Map<String, Object> account = s.find("accounts", Vals.lng(order.get("account_id"), -1));
            byte[] pdf = Pdf.invoicePdf(order, account, s.company());
            return MiniHttp.Reply.bytes(pdf, "application/pdf", Vals.str(order.get("order_no"), "order") + "-invoice.pdf");
        });

        r.get("/orders/:id/payments/:paymentId/receipt", "payments", 'r', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> order = fullOrder(s, id);
            long paymentId = ctx.idParam("paymentId");
            Map<String, Object> payment = s.find("payments", paymentId);
            if (payment == null || Vals.lng(payment.get("order_id"), -1) != id) throw HttpError.notFound("Payment");
            byte[] pdf = Pdf.receiptPdf(order, payment, s.company());
            return MiniHttp.Reply.bytes(pdf, "application/pdf", "receipt-" + paymentId + ".pdf");
        });

        /* ---------- orders ---------- */
        LinkedHashMap<String, Resource.FilterFn> orderFilters = new LinkedHashMap<>();
        orderFilters.put("status", Resource.eq("status"));
        orderFilters.put("account_id", Resource.eq("account_id"));
        orderFilters.put("open", (value, presented, c) ->
                !List.of("delivered", "closed", "cancelled").contains(Vals.getStr(presented, "status")));
        orderFilters.put("due", (value, presented, c) ->
                !"cancelled".equals(presented.get("status")) && Vals.num(presented.get("balance")) > 0.5);

        r.get("/orders", "orders", 'r', ctx -> MiniHttp.Reply.ok(Resource.page(ctx, "orders",
                (s, c, raw) -> Presenters.order(s, raw),
                List.of("order_no", "po_number", "account_name", "lr_no"), orderFilters,
                Map.of("date", "order_date", "total", "total_inr", "account", "account_name", "delivery", "delivery_due"),
                Resource.byKeyDefault("order_date", true), "owner_id", null)));

        r.get("/orders/:id", "orders", 'r', ctx -> MiniHttp.Reply.ok(fullOrder(ctx.store, ctx.idParam())));

        r.patch("/orders/:id", "orders", 'u', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> order = findRaw(s, "orders", id, "Order");
            Map<String, Object> patch = Validate.validate(ctx.body(), Validate.spec(
                    "status", Validate.F.optOneOf(Constants.ORDER_STATUSES),
                    "inspection_agency", Validate.F.optOneOf(Constants.INSPECTION_AGENCIES),
                    "inspection_status", Validate.F.optOneOf(List.of("pending", "passed", "rejected", "not_required")),
                    "inspection_cert_no", Validate.F.text(100),
                    "transporter", Validate.F.text(150),
                    "lr_no", Validate.F.text(100),
                    "eway_bill_no", Validate.F.text(50),
                    "po_number", Validate.F.text(100),
                    "po_date", Validate.F.date(),
                    "delivery_due", Validate.F.date(),
                    "notes", Validate.F.text(3000)), true);
            String current = Vals.getStr(order, "status");
            if ("cancelled".equals(current) || "closed".equals(current)) {
                throw HttpError.conflict("This order is " + current + " and can no longer change");
            }
            if (patch.containsKey("inspection_agency") && patch.get("inspection_agency") != null
                    && !patch.get("inspection_agency").equals(order.get("inspection_agency"))) {
                if (FLOW.indexOf(current) >= DISPATCH) throw HttpError.conflict("Inspection agency cannot change after dispatch");
                patch.put("inspection_status", "none".equals(patch.get("inspection_agency")) ? "not_required" : "pending");
            }

            String target = Vals.str(patch.get("status"));
            if (target != null && !target.equals(current)) {
                int from = FLOW.indexOf(current);
                int to = FLOW.indexOf(target);
                if ("cancelled".equals(target)) {
                    if (from >= DISPATCH) throw HttpError.conflict("Dispatched orders cannot be cancelled");
                } else {
                    if (to < from && from >= DISPATCH) throw HttpError.conflict("Dispatched orders cannot move back");
                    if (to > DISPATCH && from < DISPATCH) throw HttpError.conflict("Mark the order dispatched first");
                    if ("closed".equals(target) && !"delivered".equals(current)) {
                        throw HttpError.conflict("Only delivered orders can be closed");
                    }
                }
                if ("dispatched".equals(target)) {
                    Map<String, Object> merged = new LinkedHashMap<>(order);
                    merged.putAll(patch);
                    dispatch(s, merged);
                    patch.put("dispatched_on", TimeUtil.today());
                }
                if ("delivered".equals(target)) patch.put("delivered_on", TimeUtil.today());
            }
            s.update("orders", id, patch);
            String summary = (target != null && !target.equals(current))
                    ? current + " \u2192 " + target
                    : "Updated " + String.join(", ", patch.keySet());
            Records.audit(s, ctx.user, "update", "order", id, summary);
            return MiniHttp.Reply.ok(fullOrder(s, id));
        });

        r.patch("/orders/:id/items/:itemId", "orders", 'u', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> order = findRaw(s, "orders", id, "Order");
            String current = Vals.getStr(order, "status");
            if (FLOW.indexOf(current) >= DISPATCH || "cancelled".equals(current)) {
                throw HttpError.conflict("Lots cannot change after dispatch");
            }
            long itemId = ctx.idParam("itemId");
            Map<String, Object> item = s.find("order_items", itemId);
            if (item == null || Vals.lng(item.get("order_id"), -1) != id) throw HttpError.notFound("Order item");
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec("batch_id", Validate.F.id()), true);
            Long batchId = Vals.lngObj(input.get("batch_id"));
            if (batchId != null) {
                Map<String, Object> batch = s.find("batches", batchId);
                if (batch == null || !Resource.valueEquals(batch.get("product_id"), item.get("product_id"))) {
                    throw HttpError.badRequest("That lot is for a different product", Map.of("batch_id", "Invalid"));
                }
                if (!"passed".equals(batch.get("qc_status"))) {
                    throw HttpError.badRequest("Lot " + Vals.getStr(batch, "batch_no") + " has not passed QC", Map.of("batch_id", "Invalid"));
                }
            }
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("batch_id", batchId);
            s.update("order_items", itemId, patch, false);
            return MiniHttp.Reply.ok(fullOrder(s, id));
        });

        r.post("/orders/:id/payments", "payments", 'c', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> order = findRaw(s, "orders", id, "Order");
            if ("cancelled".equals(order.get("status"))) throw HttpError.conflict("Order is cancelled");
            Map<String, Object> payment = Validate.validate(ctx.body(), Validate.spec(
                    "paid_on", Validate.F.reqDate(),
                    "amount", Validate.F.reqNum(0.01),
                    "mode", Validate.F.optOneOf(List.of("NEFT/RTGS", "Cheque", "LC", "Wire (SWIFT)", "UPI", "Cash")),
                    "reference", Validate.F.text(150)), false);
            double balance = Gst.round2(Vals.num(order.get("total")) - Vals.num(order.get("amount_received")));
            if (Vals.num(payment.get("amount")) > balance + 1) {
                throw HttpError.badRequest("Amount exceeds the balance of " + numStr(balance), Map.of("amount", "Too high"));
            }
            Map<String, Object> row = new LinkedHashMap<>(payment);
            row.put("order_id", id);
            s.insert("payments", row);
            refreshReceived(s, id);
            Map<String, Object> after = s.find("orders", id);
            double afterBalance = Gst.round2(Vals.num(after.get("total")) - Vals.num(after.get("amount_received")));
            if ("delivered".equals(after.get("status")) && afterBalance <= 0.5) {
                Map<String, Object> patch = new LinkedHashMap<>();
                patch.put("status", "closed");
                s.update("orders", id, patch);
            }
            Records.audit(s, ctx.user, "payment", "order", id,
                    "Received " + Vals.str(order.get("currency"), "INR") + " " + numStr(payment.get("amount")));
            return MiniHttp.Reply.created(fullOrder(s, id));
        });

        r.delete("/orders/:id/payments/:paymentId", "payments", 'd', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> order = findRaw(s, "orders", id, "Order");
            long paymentId = ctx.idParam("paymentId");
            Map<String, Object> payment = s.find("payments", paymentId);
            if (payment == null || Vals.lng(payment.get("order_id"), -1) != id) throw HttpError.notFound("Payment");
            if ("closed".equals(order.get("status")) && !"admin".equals(ctx.user.role())) {
                throw HttpError.forbidden("Only an admin can reopen a closed order");
            }
            s.deleteRow("payments", paymentId);
            refreshReceived(s, id);
            if ("closed".equals(order.get("status"))) {
                Map<String, Object> patch = new LinkedHashMap<>();
                patch.put("status", "delivered");
                s.update("orders", id, patch);
            }
            Records.audit(s, ctx.user, "delete", "order", id, "Removed payment of " + numStr(payment.get("amount")));
            return MiniHttp.Reply.ok(fullOrder(s, id));
        });
    }

    /** Hard gates before goods leave the plant, then stock comes off the right lots. */
    private static void dispatch(Store s, Map<String, Object> order) {
        String agency = Vals.str(order.get("inspection_agency"), "none");
        if (!"none".equals(agency) && !"passed".equals(order.get("inspection_status"))) {
            throw HttpError.conflict(agency + " inspection must be marked passed before dispatch");
        }
        String date = TimeUtil.today();
        long orderId = Vals.lng(order.get("id"), -1);
        for (Map<String, Object> item : orderItemRows(s, orderId)) {
            Long productId = Vals.lngObj(item.get("product_id"));
            if (productId == null) continue;
            Map<String, Object> product = s.find("products", productId);
            if (product == null || Vals.truthy(product.get("is_service"))) continue;
            double qty = Vals.num(item.get("qty"));
            if (Vals.truthy(product.get("batch_tracked"))) {
                Long batchId = Vals.lngObj(item.get("batch_id"));
                if (batchId == null) {
                    throw HttpError.conflict("Allocate a production lot to \"" + Vals.getStr(item, "description") + "\" before dispatch");
                }
                Map<String, Object> batch = s.find("batches", batchId);
                if (batch == null) throw HttpError.conflict("Allocated lot no longer exists");
                if (!"passed".equals(batch.get("qc_status"))) {
                    throw HttpError.conflict("Lot " + Vals.getStr(batch, "batch_no") + " has not passed QC");
                }
                if (!"none".equals(agency) && !"passed".equals(batch.get("inspection_status"))) {
                    throw HttpError.conflict("Lot " + Vals.getStr(batch, "batch_no") + " is awaiting inspection clearance");
                }
                String expiry = Vals.getStr(batch, "expiry_date");
                if (expiry != null && expiry.compareTo(date) < 0) {
                    throw HttpError.conflict("Lot " + Vals.getStr(batch, "batch_no") + " has expired");
                }
                if (Vals.num(batch.get("qty_available")) < qty) {
                    throw HttpError.conflict("Lot " + Vals.getStr(batch, "batch_no") + " has only "
                            + numStr(batch.get("qty_available")) + " left");
                }
                Map<String, Object> patch = new LinkedHashMap<>();
                patch.put("qty_available", Presenters.numOut(Vals.num(batch.get("qty_available")) - qty));
                s.update("batches", batchId, patch, false);
            } else {
                if (Vals.num(product.get("stock_qty")) < qty) {
                    throw HttpError.conflict("Not enough stock of " + Vals.getStr(product, "name")
                            + " (only " + numStr(product.get("stock_qty")) + ")");
                }
                Map<String, Object> patch = new LinkedHashMap<>();
                patch.put("stock_qty", Presenters.numOut(Vals.num(product.get("stock_qty")) - qty));
                s.update("products", productId, patch, false);
            }
        }
    }

    private static void refreshReceived(Store s, long orderId) {
        double paid = 0;
        for (Map<String, Object> p : s.table("payments")) {
            if (Vals.lng(p.get("order_id"), -1) == orderId) paid += Vals.num(p.get("amount"));
        }
        Map<String, Object> patch = new LinkedHashMap<>();
        patch.put("amount_received", Gst.round2(paid));
        s.update("orders", orderId, patch);
    }
}
