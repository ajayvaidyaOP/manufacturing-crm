package com.crm.server;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Products & stock, production lots with QC/inspection, service tickets, AMC contracts and the weld register. */
public final class OpsRoutes {
    private OpsRoutes() {}

    static final String WELDER_CERT = "Welding Certification";
    static final String TESTER_CERT = "NDT Level-II";

    private static void assertEligible(Store s, long employeeId, String date, String cert) {
        List<String> issues = HrLib.assignmentIssues(s, employeeId, date, cert);
        if (!issues.isEmpty()) {
            throw HttpError.badRequest(String.join(". ", issues), Map.of("assigned_to", issues.get(0)));
        }
    }

    private static Map<String, Object> mustFind(Store s, String table, long id, String entity) {
        Map<String, Object> row = s.find(table, id);
        if (row == null) throw HttpError.notFound(entity);
        return row;
    }

    public static void register(MiniHttp.Router r) {
        /* ---------------- products ---------------- */
        Resource.Cfg productCfg = new Resource.Cfg();
        productCfg.module = "products";
        productCfg.table = "products";
        productCfg.entity = "product";
        productCfg.createSpec = Validate.spec(
                "sku", Validate.F.reqText(50),
                "name", Validate.F.reqText(200),
                "category", Validate.F.reqOneOf(Constants.PRODUCT_CATEGORIES),
                "description", Validate.F.text(3000),
                "unit", Validate.F.optText(20),
                "hsn_code", Validate.F.text(20),
                "gst_rate", Validate.F.optNum(0, 100),
                "price", Validate.F.optNum(0),
                "stock_qty", Validate.F.optNum(0),
                "reorder_level", Validate.F.optNum(0),
                "batch_tracked", Validate.F.bool(),
                "is_service", Validate.F.bool(),
                "shelf_life_months", Validate.F.num(1, 120),
                "spec_ref", Validate.F.text(100),
                "rdso_approved", Validate.F.bool(),
                "image", Validate.F.text(300),
                "active", Validate.F.bool());
        productCfg.presenter = (s, ctx, raw) -> Presenters.product(s, raw);
        productCfg.searchKeys = List.of("name", "sku", "hsn_code");
        productCfg.filters.put("category", Resource.eq("category"));
        productCfg.filters.put("active", Resource.eq("active"));
        productCfg.filters.put("batch_tracked", Resource.eq("batch_tracked"));
        productCfg.filters.put("low", (value, presented, ctx) -> {
            Object avail = presented.get("available");
            return Vals.truthy(presented.get("active")) && Vals.num(presented.get("reorder_level")) > 0
                    && avail != null && Vals.num(avail) <= Vals.num(presented.get("reorder_level"));
        });
        productCfg.sorts = Map.of("name", "name", "category", "category", "price", "price", "stock", "available");
        productCfg.defaultSort = Comparator
                .comparing((Map<String, Object> row) -> Vals.str(row.get("category"), ""))
                .thenComparing(row -> Vals.str(row.get("name"), ""));
        productCfg.title = row -> row.get("sku") + " " + row.get("name");
        new Resource(productCfg).register(r, "/products");

        /* ---------------- production lots & QC ---------------- */
        Resource.Cfg batchCfg = new Resource.Cfg();
        batchCfg.module = "batches";
        batchCfg.table = "batches";
        batchCfg.entity = "batch";
        batchCfg.createSpec = Validate.spec(
                "product_id", Validate.F.reqId(),
                "mfg_date", Validate.F.reqDate(),
                "rail_section", Validate.F.oneOf(Constants.RAIL_SECTIONS),
                "rail_grade", Validate.F.oneOf(Constants.RAIL_GRADES),
                "qty_produced", Validate.F.reqNum(1),
                "remarks", Validate.F.text(1000));
        batchCfg.updateSpec = Validate.spec(
                "rail_section", Validate.F.oneOf(Constants.RAIL_SECTIONS),
                "rail_grade", Validate.F.oneOf(Constants.RAIL_GRADES),
                "hardness", Validate.F.num(0, 1000),
                "transverse_load", Validate.F.num(0, 100000),
                "deflection", Validate.F.num(0, 1000),
                "spectro_ok", Validate.F.bool(),
                "macro_ok", Validate.F.bool(),
                "qc_status", Validate.F.optOneOf(List.of("pending", "passed", "failed")),
                "inspection_status", Validate.F.optOneOf(List.of("pending", "passed", "rejected")),
                "inspection_cert_no", Validate.F.text(100),
                "inspected_on", Validate.F.date(),
                "remarks", Validate.F.text(1000));
        batchCfg.presenter = (s, ctx, raw) -> Presenters.batch(s, raw);
        batchCfg.searchKeys = List.of("batch_no", "product_name", "inspection_cert_no");
        batchCfg.filters.put("product_id", Resource.eq("product_id"));
        batchCfg.filters.put("qc_status", Resource.eq("qc_status"));
        batchCfg.filters.put("inspection_status", Resource.eq("inspection_status"));
        batchCfg.filters.put("usable", (value, presented, ctx) -> {
            String expiry = Vals.getStr(presented, "expiry_date");
            return "passed".equals(presented.get("qc_status")) && Vals.num(presented.get("qty_available")) > 0
                    && (expiry == null || expiry.compareTo(TimeUtil.today()) >= 0);
        });
        batchCfg.sorts = Map.of("date", "mfg_date", "expiry", "expiry_date", "batch", "batch_no");
        batchCfg.defaultSort = Resource.byKeyDefault("mfg_date", true);
        batchCfg.title = row -> "Lot " + row.get("batch_no");
        batchCfg.beforeCreate = (s, ctx, data) -> {
            Long pid = Vals.lngObj(data.get("product_id"));
            Map<String, Object> product = pid == null ? null : s.find("products", pid);
            if (product == null || !Vals.truthy(product.get("batch_tracked"))) {
                throw HttpError.badRequest("This product is not lot-tracked", Map.of("product_id", "Invalid"));
            }
            String mfg = Vals.getStr(data, "mfg_date");
            if (mfg != null && mfg.compareTo(TimeUtil.today()) > 0) {
                throw HttpError.badRequest("Manufacturing date cannot be in the future", Map.of("mfg_date", "Invalid"));
            }
            String period = mfg.substring(2, 4) + mfg.substring(5, 7);
            long value = s.nextCounter("batch:" + period);
            Map<String, Object> out = new LinkedHashMap<>(data);
            out.put("batch_no", "LOT-" + period + "-" + String.format("%03d", value));
            out.put("expiry_date", Vals.num(product.get("shelf_life_months")) > 0
                    ? TimeUtil.addMonths(mfg, (int) Vals.num(product.get("shelf_life_months"))) : null);
            out.put("qty_available", data.get("qty_produced"));
            return out;
        };
        batchCfg.beforeUpdate = (s, ctx, data, existing) -> {
            Map<String, Object> next = new LinkedHashMap<>(existing);
            next.putAll(data);
            if ("passed".equals(data.get("qc_status"))) {
                List<String> missing = new ArrayList<>();
                if (next.get("hardness") == null) missing.add("hardness");
                if (next.get("transverse_load") == null) missing.add("transverse load");
                if (!Vals.truthy(next.get("spectro_ok"))) missing.add("spectro analysis OK");
                if (!Vals.truthy(next.get("macro_ok"))) missing.add("macro/micro analysis OK");
                if (!missing.isEmpty()) {
                    throw HttpError.badRequest("Record " + String.join(", ", missing) + " before passing QC",
                            Map.of("qc_status", "Incomplete"));
                }
            }
            if ("passed".equals(data.get("inspection_status"))) {
                if (!"passed".equals(next.get("qc_status"))) {
                    throw HttpError.badRequest("A lot must pass in-house QC before inspection can pass");
                }
                if (Vals.str(next.get("inspection_cert_no")) == null) {
                    throw HttpError.badRequest("Enter the inspection certificate number", Map.of("inspection_cert_no", "Required"));
                }
                Map<String, Object> out = new LinkedHashMap<>(data);
                out.put("inspected_on", Vals.str(next.get("inspected_on")) != null ? next.get("inspected_on") : TimeUtil.today());
                return out;
            }
            if ("failed".equals(data.get("qc_status")) && "passed".equals(next.get("inspection_status"))) {
                Map<String, Object> out = new LinkedHashMap<>(data);
                out.put("inspection_status", "rejected");
                return out;
            }
            return data;
        };
        new Resource(batchCfg).register(r, "/batches");

        /* ---------------- service tickets ---------------- */
        r.get("/tickets/candidates", "tickets", 'r', ctx -> {
            String date = ctx.q("date", TimeUtil.today());
            String type = ctx.q("type");
            String cert = ctx.q("cert", type == null ? null : Constants.TICKET_CERT.get(type));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("date", date);
            out.put("required_cert", cert);
            out.put("candidates", HrLib.fieldCandidates(ctx.store, date, cert));
            return MiniHttp.Reply.ok(out);
        });

        Resource.Cfg ticketCfg = new Resource.Cfg();
        ticketCfg.module = "tickets";
        ticketCfg.table = "tickets";
        ticketCfg.entity = "ticket";
        ticketCfg.createSpec = Validate.spec(
                "account_id", Validate.F.reqId(),
                "contract_id", Validate.F.id(),
                "product_id", Validate.F.id(),
                "type", Validate.F.reqOneOf(Constants.TICKET_TYPES),
                "title", Validate.F.reqText(300),
                "description", Validate.F.text(3000),
                "site_location", Validate.F.text(300),
                "priority", Validate.F.optOneOf(Constants.TICKET_PRIORITIES),
                "status", Validate.F.optOneOf(Constants.TICKET_STATUSES),
                "assigned_to", Validate.F.id(),
                "scheduled_date", Validate.F.date(),
                "required_cert", Validate.F.oneOf(Constants.CERT_TYPES),
                "resolution", Validate.F.text(3000));
        ticketCfg.presenter = (s, ctx, raw) -> Presenters.ticket(s, raw);
        ticketCfg.searchKeys = List.of("ticket_no", "title", "account_name", "site_location");
        ticketCfg.filters.put("status", Resource.eq("status"));
        ticketCfg.filters.put("type", Resource.eq("type"));
        ticketCfg.filters.put("priority", Resource.eq("priority"));
        ticketCfg.filters.put("assigned_to", Resource.eq("assigned_to"));
        ticketCfg.filters.put("account_id", Resource.eq("account_id"));
        ticketCfg.filters.put("contract_id", Resource.eq("contract_id"));
        ticketCfg.filters.put("open", (value, presented, ctx) ->
                !List.of("resolved", "closed").contains(Vals.getStr(presented, "status")));
        ticketCfg.filters.put("assigned_me", (value, presented, ctx) ->
                Resource.valueEquals(presented.get("assigned_to"), ctx.user.employeeId()));
        ticketCfg.sorts = Map.of("scheduled", "scheduled_date", "priority", "priority_rank", "created", "created_at");
        ticketCfg.defaultSort = Comparator
                .comparingInt((Map<String, Object> row) -> List.of("resolved", "closed").contains(Vals.getStr(row, "status")) ? 1 : 0)
                .thenComparing(Resource.byKeyDefault("priority_rank", false))
                .thenComparing(Resource.byKeyDefault("scheduled_date", false));
        ticketCfg.title = row -> row.get("ticket_no") + " " + row.get("title");
        ticketCfg.beforeCreate = (s, ctx, data) -> {
            String required = Vals.str(data.get("required_cert"));
            if (required == null) required = Constants.TICKET_CERT.get(Vals.getStr(data, "type"));
            if (data.get("assigned_to") != null) {
                assertEligible(s, Vals.lng(data.get("assigned_to"), -1),
                        Vals.str(data.get("scheduled_date"), TimeUtil.today()), required);
            }
            Map<String, Object> out = new LinkedHashMap<>(data);
            out.put("ticket_no", Records.docNumber(s, "SR"));
            out.put("owner_id", ctx.user.employeeId());
            out.put("required_cert", required);
            if (!out.containsKey("status") || out.get("status") == null) {
                out.put("status", data.get("assigned_to") != null ? "assigned" : "open");
            }
            return out;
        };
        ticketCfg.beforeUpdate = (s, ctx, data, existing) -> {
            Long me = ctx.user.employeeId();
            if (Auth.OWNER_RESTRICTED.contains(ctx.user.role())
                    && existing.get("assigned_to") != null
                    && !Resource.valueEquals(existing.get("assigned_to"), me)
                    && !Resource.valueEquals(existing.get("owner_id"), me)) {
                throw HttpError.forbidden("This job is assigned to someone else");
            }
            Map<String, Object> next = new LinkedHashMap<>(existing);
            next.putAll(data);
            boolean reassigned = (data.containsKey("assigned_to") && !Resource.valueEquals(data.get("assigned_to"), existing.get("assigned_to")))
                    || (data.containsKey("scheduled_date") && !Resource.valueEquals(data.get("scheduled_date"), existing.get("scheduled_date")))
                    || (data.containsKey("required_cert") && !Resource.valueEquals(data.get("required_cert"), existing.get("required_cert")));
            if (reassigned && next.get("assigned_to") != null) {
                assertEligible(s, Vals.lng(next.get("assigned_to"), -1),
                        Vals.str(next.get("scheduled_date"), TimeUtil.today()), Vals.str(next.get("required_cert")));
            }
            Map<String, Object> patch = new LinkedHashMap<>(data);
            String existingStatus = Vals.getStr(existing, "status");
            if (data.containsKey("assigned_to") && Vals.truthy(data.get("assigned_to"))
                    && "open".equals(existingStatus) && !data.containsKey("status")) {
                patch.put("status", "assigned");
            }
            if (data.containsKey("assigned_to") && !Vals.truthy(data.get("assigned_to"))
                    && "assigned".equals(existingStatus)) {
                patch.put("status", "open");
            }
            List<String> done = List.of("resolved", "closed");
            String dataStatus = Vals.str(data.get("status"));
            if (dataStatus != null && done.contains(dataStatus) && !done.contains(existingStatus)) {
                if (Vals.str(next.get("resolution")) == null) {
                    throw HttpError.badRequest("Describe how the issue was resolved", Map.of("resolution", "Required"));
                }
                patch.put("resolved_at", TimeUtil.nowIso());
            }
            if (dataStatus != null && !done.contains(dataStatus)) patch.put("resolved_at", null);
            return patch;
        };
        ticketCfg.afterUpdate = (s, ctx, presented, existing) -> {
            if (presented.get("contract_id") != null && "resolved".equals(presented.get("status"))
                    && !"resolved".equals(existing.get("status"))) {
                Map<String, Object> contract = s.find("amc_contracts", presented.get("contract_id"));
                if (contract != null) {
                    String nextVisit = Vals.getStr(contract, "next_visit_date");
                    if (nextVisit == null || nextVisit.compareTo(TimeUtil.today()) <= 0) {
                        Map<String, Object> patch = new LinkedHashMap<>();
                        patch.put("next_visit_date", TimeUtil.addDays(TimeUtil.today(),
                                (int) Vals.num(contract.get("visit_frequency_days"), 90)));
                        s.update("amc_contracts", Vals.lng(contract.get("id"), -1), patch);
                    }
                }
            }
        };
        new Resource(ticketCfg).register(r, "/tickets");

        /* ---------------- AMC contracts ---------------- */
        r.post("/amc/:id/schedule-visit", "tickets", 'c', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> contract = mustFind(s, "amc_contracts", id, "AMC contract");
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                    "date", Validate.F.reqDate(),
                    "assigned_to", Validate.F.id()), false);
            String date = Vals.getStr(input, "date");
            String end = Vals.getStr(contract, "end_date");
            if (Vals.truthy(contract.get("cancelled")) || (end != null && end.compareTo(date) < 0)) {
                throw HttpError.conflict("The contract does not cover that date");
            }
            if (input.get("assigned_to") != null) {
                assertEligible(s, Vals.lng(input.get("assigned_to"), -1), date, null);
            }
            Map<String, Object> ticket = new LinkedHashMap<>();
            ticket.put("ticket_no", Records.docNumber(s, "SR"));
            ticket.put("account_id", contract.get("account_id"));
            ticket.put("contract_id", id);
            ticket.put("product_id", contract.get("product_id"));
            ticket.put("type", "Preventive Maintenance");
            ticket.put("title", "AMC visit \u2014 " + Vals.getStr(contract, "title"));
            ticket.put("site_location", contract.get("site"));
            ticket.put("status", input.get("assigned_to") != null ? "assigned" : "open");
            ticket.put("assigned_to", input.get("assigned_to"));
            ticket.put("scheduled_date", date);
            ticket.put("owner_id", ctx.user.employeeId());
            Map<String, Object> row = s.insert("tickets", ticket);
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("next_visit_date", TimeUtil.addDays(date, (int) Vals.num(contract.get("visit_frequency_days"), 90)));
            s.update("amc_contracts", id, patch);
            Records.audit(s, ctx.user, "create", "ticket", Vals.lng(row.get("id"), -1),
                    "AMC visit for " + Vals.getStr(contract, "contract_no"));
            return MiniHttp.Reply.created(Presenters.ticket(s, s.find("tickets", Vals.lng(row.get("id"), -1))));
        });

        Resource.Cfg amcCfg = new Resource.Cfg();
        amcCfg.module = "amc";
        amcCfg.table = "amc_contracts";
        amcCfg.entity = "amc";
        amcCfg.createSpec = Validate.spec(
                "account_id", Validate.F.reqId(),
                "product_id", Validate.F.id(),
                "title", Validate.F.reqText(300),
                "units", Validate.F.optNum(1, 100000),
                "site", Validate.F.text(300),
                "start_date", Validate.F.reqDate(),
                "end_date", Validate.F.reqDate(),
                "value", Validate.F.optNum(0),
                "visit_frequency_days", Validate.F.optNum(7, 366),
                "next_visit_date", Validate.F.date(),
                "cancelled", Validate.F.bool(),
                "owner_id", Validate.F.id(),
                "notes", Validate.F.text(3000));
        amcCfg.presenter = (s, ctx, raw) -> Presenters.amc(s, raw);
        amcCfg.searchKeys = List.of("contract_no", "title", "account_name", "site");
        amcCfg.filters.put("account_id", Resource.eq("account_id"));
        amcCfg.filters.put("state", (value, presented, ctx) -> {
            String state = Vals.getStr(presented, "state");
            if ("expired".equals(value)) return "expired".equals(state);
            if ("expiring".equals(value)) return "expiring".equals(state);
            return "active".equals(state);
        });
        amcCfg.sorts = Map.of("end", "end_date", "value", "value", "visit", "next_visit_date");
        amcCfg.defaultSort = Comparator
                .comparingInt((Map<String, Object> row) -> Vals.truthy(row.get("cancelled")) ? 1 : 0)
                .thenComparing(Resource.byKeyDefault("end_date", false));
        amcCfg.ownerColumn = "owner_id";
        amcCfg.title = row -> row.get("contract_no") + " " + row.get("title");
        amcCfg.beforeCreate = (s, ctx, data) -> {
            checkContractDates(data.get("start_date"), data.get("end_date"));
            Map<String, Object> out = new LinkedHashMap<>(data);
            out.put("contract_no", Records.docNumber(s, "AMC", Vals.getStr(data, "start_date")));
            if (out.get("next_visit_date") == null) {
                out.put("next_visit_date", TimeUtil.addDays(Vals.getStr(data, "start_date"),
                        (int) Vals.num(data.get("visit_frequency_days"), 90)));
            }
            return out;
        };
        amcCfg.beforeUpdate = (s, ctx, data, existing) -> {
            Map<String, Object> next = new LinkedHashMap<>(existing);
            next.putAll(data);
            checkContractDates(next.get("start_date"), next.get("end_date"));
            return data;
        };
        new Resource(amcCfg).register(r, "/amc");

        /* ---------------- weld register ---------------- */
        r.get("/welds/options", "welds", 'r', ctx -> {
            Store s = ctx.store;
            String date = ctx.q("date", TimeUtil.today());
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("welders", certifiedEmployees(s, WELDER_CERT, date));
            out.put("testers", certifiedEmployees(s, TESTER_CERT, date));
            List<Map<String, Object>> batches = new ArrayList<>();
            for (Map<String, Object> b : s.table("batches")) {
                if (!"passed".equals(b.get("qc_status")) || !"passed".equals(b.get("inspection_status"))) continue;
                if (Vals.num(b.get("qty_available")) < 1) continue;
                String mfg = Vals.getStr(b, "mfg_date");
                String exp = Vals.getStr(b, "expiry_date");
                if (mfg != null && mfg.compareTo(date) > 0) continue;
                if (exp != null && exp.compareTo(date) < 0) continue;
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", b.get("id"));
                m.put("batch_no", b.get("batch_no"));
                m.put("rail_section", b.get("rail_section"));
                m.put("rail_grade", b.get("rail_grade"));
                m.put("qty_available", b.get("qty_available"));
                m.put("product_name", s.nameOf("products", b.get("product_id")));
                batches.add(m);
            }
            batches.sort(Comparator.comparing(m -> Vals.str(m.get("batch_no"), "")));
            out.put("batches", batches);
            return MiniHttp.Reply.ok(out);
        });

        r.get("/welds/summary", "welds", 'r', ctx -> {
            Store s = ctx.store;
            long total = 0, passed = 0, pending = 0, defective = 0;
            Map<Long, long[]> byWelder = new LinkedHashMap<>();
            Map<Long, String> names = new LinkedHashMap<>();
            for (Map<String, Object> w : s.table("welds")) {
                total++;
                String st = Vals.getStr(w, "usfd_status");
                if ("passed".equals(st)) passed++;
                else if ("pending".equals(st)) pending++;
                else if ("defective".equals(st)) defective++;
                Long wid = Vals.lngObj(w.get("welder_id"));
                if (wid != null) {
                    long[] agg = byWelder.computeIfAbsent(wid, k -> new long[3]);
                    agg[0]++;
                    if ("passed".equals(st)) agg[1]++;
                    if ("defective".equals(st)) agg[2]++;
                    names.putIfAbsent(wid, s.nameOf("employees", wid));
                }
            }
            List<Map<String, Object>> rows = new ArrayList<>();
            for (Map.Entry<Long, long[]> e : byWelder.entrySet()) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", e.getKey());
                m.put("name", names.get(e.getKey()));
                m.put("total", e.getValue()[0]);
                m.put("passed", e.getValue()[1]);
                m.put("defective", e.getValue()[2]);
                rows.add(m);
            }
            rows.sort((a, b) -> Long.compare(Vals.lng(b.get("total"), 0), Vals.lng(a.get("total"), 0)));
            Map<String, Object> totals = new LinkedHashMap<>();
            totals.put("total", total);
            totals.put("passed", passed);
            totals.put("pending", pending);
            totals.put("defective", defective);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("totals", totals);
            out.put("byWelder", rows.subList(0, Math.min(8, rows.size())));
            return MiniHttp.Reply.ok(out);
        });

        List<String> lineValues = List.of("UP", "DN", "Single", "Yard", "Loop");
        Resource.Cfg weldCfg = new Resource.Cfg();
        weldCfg.module = "welds";
        weldCfg.table = "welds";
        weldCfg.entity = "weld";
        weldCfg.createSpec = Validate.spec(
                "account_id", Validate.F.reqId(),
                "order_id", Validate.F.id(),
                "project", Validate.F.text(300),
                "section", Validate.F.text(200),
                "km_post", Validate.F.text(50),
                "line", Validate.F.oneOf(lineValues),
                "rail_section", Validate.F.reqOneOf(Constants.RAIL_SECTIONS),
                "rail_grade", Validate.F.reqOneOf(Constants.RAIL_GRADES),
                "weld_type", Validate.F.oneOf(Constants.WELD_TYPES),
                "batch_id", Validate.F.id(),
                "welder_id", Validate.F.reqId(),
                "supervisor_id", Validate.F.id(),
                "welded_on", Validate.F.reqDate(),
                "remarks", Validate.F.text(1000));
        weldCfg.updateSpec = Validate.spec(
                "project", Validate.F.text(300),
                "section", Validate.F.text(200),
                "km_post", Validate.F.text(50),
                "line", Validate.F.oneOf(lineValues),
                "usfd_status", Validate.F.optOneOf(Constants.USFD_STATUSES),
                "usfd_tested_on", Validate.F.date(),
                "usfd_by", Validate.F.id(),
                "joint_status", Validate.F.optOneOf(Constants.JOINT_STATUSES),
                "remarks", Validate.F.text(1000));
        weldCfg.presenter = (s, ctx, raw) -> Presenters.weld(s, raw);
        weldCfg.searchKeys = List.of("weld_no", "project", "section", "km_post", "batch_no", "welder_name", "account_name");
        weldCfg.filters.put("account_id", Resource.eq("account_id"));
        weldCfg.filters.put("usfd_status", Resource.eq("usfd_status"));
        weldCfg.filters.put("welder_id", Resource.eq("welder_id"));
        weldCfg.filters.put("batch_id", Resource.eq("batch_id"));
        weldCfg.filters.put("joint_status", Resource.eq("joint_status"));
        weldCfg.sorts = Map.of("date", "welded_on", "weld", "weld_no");
        weldCfg.defaultSort = Resource.byKeyDefault("welded_on", true);
        weldCfg.title = row -> String.valueOf(row.get("weld_no"));
        weldCfg.beforeCreate = (s, ctx, data) -> {
            String date = Vals.getStr(data, "welded_on");
            if (date != null && date.compareTo(TimeUtil.today()) > 0) {
                throw HttpError.badRequest("Welding date cannot be in the future", Map.of("welded_on", "Invalid"));
            }
            long welderId = Vals.lng(data.get("welder_id"), -1);
            if (HrLib.validCert(s, welderId, WELDER_CERT, date) == null) {
                throw HttpError.badRequest("The welder has no valid " + WELDER_CERT + " certificate on " + date,
                        Map.of("welder_id", "Not certified"));
            }
            Long batchId = Vals.lngObj(data.get("batch_id"));
            if (batchId != null) {
                Map<String, Object> lot = s.find("batches", batchId);
                if (lot == null || !"passed".equals(lot.get("qc_status")) || !"passed".equals(lot.get("inspection_status"))) {
                    throw HttpError.badRequest("Only QC-passed and inspected portion lots can be used", Map.of("batch_id", "Not cleared"));
                }
                String mfg = Vals.getStr(lot, "mfg_date");
                String expiry = Vals.getStr(lot, "expiry_date");
                if ((mfg != null && mfg.compareTo(date) > 0) || (expiry != null && expiry.compareTo(date) < 0)) {
                    throw HttpError.badRequest("Lot " + Vals.getStr(lot, "batch_no") + " was not valid on " + date,
                            Map.of("batch_id", "Expired"));
                }
                if (Vals.num(lot.get("qty_available")) < 1) {
                    throw HttpError.badRequest("Lot " + Vals.getStr(lot, "batch_no") + " has no portions left",
                            Map.of("batch_id", "Empty"));
                }
                Map<String, Object> patch = new LinkedHashMap<>();
                patch.put("qty_available", Presenters.numOut(Vals.num(lot.get("qty_available")) - 1));
                s.update("batches", batchId, patch, false);
            }
            String fy = TimeUtil.financialYear(date);
            long value = s.nextCounter("weld:" + fy);
            long warrantyMonths = Vals.lng(s.policy().get("weldWarrantyMonths"), 24);
            Map<String, Object> out = new LinkedHashMap<>(data);
            out.put("weld_no", "WLD/" + fy + "/" + String.format("%05d", value));
            out.put("warranty_till", TimeUtil.addMonths(date, (int) warrantyMonths));
            return out;
        };
        weldCfg.beforeUpdate = (s, ctx, data, existing) -> {
            Map<String, Object> next = new LinkedHashMap<>(existing);
            next.putAll(data);
            boolean touchesTest = data.containsKey("usfd_status") || data.containsKey("usfd_by") || data.containsKey("usfd_tested_on");
            if (!"pending".equals(next.get("usfd_status")) && touchesTest) {
                String testedOn = Vals.str(next.get("usfd_tested_on"), TimeUtil.today());
                if (next.get("usfd_by") == null) {
                    throw HttpError.badRequest("Who carried out the USFD test?", Map.of("usfd_by", "Required"));
                }
                String weldedOn = Vals.getStr(next, "welded_on");
                if (weldedOn != null && testedOn.compareTo(weldedOn) < 0) {
                    throw HttpError.badRequest("USFD test cannot be before welding", Map.of("usfd_tested_on", "Invalid"));
                }
                if (HrLib.validCert(s, Vals.lng(next.get("usfd_by"), -1), TESTER_CERT, testedOn) == null) {
                    throw HttpError.badRequest("Tester has no valid " + TESTER_CERT + " certificate on " + testedOn,
                            Map.of("usfd_by", "Not certified"));
                }
                Map<String, Object> out = new LinkedHashMap<>(data);
                out.put("usfd_tested_on", testedOn);
                return out;
            }
            if ("pending".equals(data.get("usfd_status"))) {
                Map<String, Object> out = new LinkedHashMap<>(data);
                out.put("usfd_by", null);
                out.put("usfd_tested_on", null);
                return out;
            }
            return data;
        };
        weldCfg.beforeDelete = (s, ctx, existing) -> {
            Long batchId = Vals.lngObj(existing.get("batch_id"));
            if (batchId != null) {
                Map<String, Object> lot = s.find("batches", batchId);
                if (lot != null) {
                    Map<String, Object> patch = new LinkedHashMap<>();
                    patch.put("qty_available", Presenters.numOut(Vals.num(lot.get("qty_available")) + 1));
                    s.update("batches", batchId, patch, false);
                }
            }
        };
        new Resource(weldCfg).register(r, "/welds");
    }

    private static void checkContractDates(Object start, Object end) {
        String s = Vals.str(start), e = Vals.str(end);
        if (s != null && e != null && e.compareTo(s) <= 0) {
            throw HttpError.badRequest("End date must be after the start date", Map.of("end_date", "Invalid"));
        }
    }

    private static List<Map<String, Object>> certifiedEmployees(Store s, String cert, String date) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> e : s.table("employees")) {
            if ("inactive".equals(e.get("status"))) continue;
            long eid = Vals.lng(e.get("id"), -1);
            if (HrLib.validCert(s, eid, cert, date) == null) continue;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", e.get("id"));
            m.put("name", e.get("name"));
            out.add(m);
        }
        out.sort(Comparator.comparing(m -> Vals.str(m.get("name"), "")));
        return out;
    }
}
