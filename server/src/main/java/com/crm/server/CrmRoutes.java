package com.crm.server;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** Accounts, contacts, leads, opportunities (pipeline), tenders and activities. */
public final class CrmRoutes {
    private CrmRoutes() {}

    private static final List<String> RELATED = List.of("lead", "account", "opportunity", "tender", "quotation", "order", "ticket", "amc");
    private static final List<String> OPEN_TENDER = List.of("identified", "preparing");

    public static Map<String, Object> stagePatch(String stage) {
        boolean closed = stage.equals("won") || stage.equals("lost");
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("stage", stage);
        m.put("probability", (long) Constants.STAGE_PROBABILITY.getOrDefault(stage, 10));
        m.put("stage_changed_at", TimeUtil.nowIso());
        m.put("closed_at", closed ? TimeUtil.today() : null);
        return m;
    }

    /** Transparent 0–100 score so sales know whom to call first. */
    public static int scoreLead(Map<String, Object> lead) {
        int score = 20;
        String source = Vals.getStr(lead, "source");
        if (List.of("Referral", "Tender Portal", "Exhibition").contains(source)) score += 20;
        else if (List.of("Website", "IndiaMART").contains(source)) score += 10;
        if (lead.get("email") != null) score += 10;
        if (lead.get("phone") != null) score += 10;
        if (lead.get("company_name") != null) score += 10;
        if (!Presenters.parseInterests(lead.get("interests")).isEmpty()) score += 10;
        String message = Vals.str(lead.get("message"));
        if (message != null && message.length() > 40) score += 10;
        if (List.of("Manufacturer", "Government / PSU", "Export Customer").contains(Vals.getStr(lead, "company_type"))) score += 10;
        return Math.min(score, 100);
    }

    static void assertUniqueAccountName(Store s, String name, long ignoreId) {
        for (Map<String, Object> a : s.table("accounts")) {
            if (Vals.lng(a.get("id"), -1) == ignoreId) continue;
            if (name.equalsIgnoreCase(Vals.str(a.get("name")))) {
                throw HttpError.conflict("An account named \"" + name + "\" already exists");
            }
        }
    }

    public static void register(MiniHttp.Router r) {
        /* ---------------- accounts ---------------- */
        LinkedHashMap<String, Validate.F> accountSpec = Validate.spec(
                "name", Validate.F.reqText(200),
                "type", Validate.F.reqOneOf(Constants.ACCOUNT_TYPES),
                "zone", Validate.F.text(100),
                "gstin", Validate.F.gstin(),
                "vendor_code", Validate.F.text(50),
                "address", Validate.F.text(500),
                "city", Validate.F.text(100),
                "state", Validate.F.text(100),
                "country", Validate.F.optText(100),
                "phone", Validate.F.phone(),
                "email", Validate.F.email(),
                "website", Validate.F.text(200),
                "rating", Validate.F.optOneOf(List.of("A", "B", "C")),
                "owner_id", Validate.F.id(),
                "notes", Validate.F.text(3000));

        r.get("/accounts/:id/overview", "accounts", 'r', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> raw = s.find("accounts", id);
            if (raw == null) throw HttpError.notFound("Account");
            String role = ctx.user.role();
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("account", Presenters.account(s, raw));
            if (Auth.can(role, "contacts", 'r')) {
                List<Map<String, Object>> contacts = s.where("contacts", c -> Vals.lng(c.get("account_id"), -1) == id);
                contacts.sort(Comparator
                        .comparing((Map<String, Object> c) -> !Vals.truthy(c.get("is_primary")))
                        .thenComparing(c -> Vals.str(c.get("name"), "")));
                out.put("contacts", copies(contacts));
            }
            if (Auth.can(role, "opportunities", 'r')) {
                List<Map<String, Object>> opps = s.where("opportunities", o -> Vals.lng(o.get("account_id"), -1) == id);
                opps.sort((a, b) -> Resource.compareWithNulls(b.get("created_at"), a.get("created_at"), false, false));
                List<Map<String, Object>> presented = new ArrayList<>();
                for (Map<String, Object> o : opps) presented.add(Presenters.opportunity(s, o));
                out.put("opportunities", presented);
            }
            if (Auth.can(role, "quotations", 'r')) {
                out.put("quotations", subset(s.where("quotations", q -> Vals.lng(q.get("account_id"), -1) == id),
                        List.of("id", "quote_no", "quote_date", "status", "total", "currency"), "id"));
            }
            if (Auth.can(role, "orders", 'r')) {
                out.put("orders", subset(s.where("orders", o -> Vals.lng(o.get("account_id"), -1) == id),
                        List.of("id", "order_no", "order_date", "status", "total", "currency", "amount_received"), "id"));
            }
            if (Auth.can(role, "tickets", 'r')) {
                out.put("tickets", subset(s.where("tickets", t -> Vals.lng(t.get("account_id"), -1) == id),
                        List.of("id", "ticket_no", "title", "type", "status", "priority", "scheduled_date"), "id"));
            }
            if (Auth.can(role, "amc", 'r')) {
                List<Map<String, Object>> contracts = s.where("amc_contracts", c -> Vals.lng(c.get("account_id"), -1) == id);
                contracts.sort((a, b) -> Resource.compareWithNulls(Vals.getStr(b, "end_date"), Vals.getStr(a, "end_date"), false, false));
                out.put("contracts", subsetOf(contractLists(contractRows(contracts)),
                        List.of("id", "contract_no", "title", "start_date", "end_date", "value", "cancelled")));
            }
            if (Auth.can(role, "welds", 'r')) {
                List<Map<String, Object>> welds = s.where("welds", w -> Vals.lng(w.get("account_id"), -1) == id);
                Map<String, Object> stats = new LinkedHashMap<>();
                stats.put("total", (long) welds.size());
                if (welds.isEmpty()) {
                    stats.put("passed", null);
                    stats.put("pending", null);
                    stats.put("defective", null);
                } else {
                    stats.put("passed", welds.stream().filter(w -> "passed".equals(w.get("usfd_status"))).count());
                    stats.put("pending", welds.stream().filter(w -> "pending".equals(w.get("usfd_status"))).count());
                    stats.put("defective", welds.stream().filter(w -> "defective".equals(w.get("usfd_status"))).count());
                }
                out.put("welds", stats);
            }
            return MiniHttp.Reply.ok(out);
        });

        Resource.Cfg accountCfg = new Resource.Cfg();
        accountCfg.module = "accounts";
        accountCfg.table = "accounts";
        accountCfg.entity = "account";
        accountCfg.createSpec = accountSpec;
        accountCfg.presenter = (s, ctx, raw) -> Presenters.account(s, raw);
        accountCfg.searchKeys = List.of("name", "city", "gstin", "vendor_code", "zone");
        accountCfg.filters.put("type", Resource.eq("type"));
        accountCfg.filters.put("state", Resource.eq("state"));
        accountCfg.filters.put("rating", Resource.eq("rating"));
        accountCfg.filters.put("owner_id", Resource.eq("owner_id"));
        accountCfg.sorts = Map.of("name", "name", "type", "type", "city", "city", "value", "lifetime_value", "opps", "open_opps");
        accountCfg.defaultSort = Resource.byKeyDefault("name", false);
        accountCfg.ownerColumn = "owner_id";
        accountCfg.title = row -> Vals.getStr(row, "name");
        accountCfg.beforeCreate = (s, ctx, data) -> {
            assertUniqueAccountName(s, Vals.str(data.get("name")), -1);
            return data;
        };
        accountCfg.beforeUpdate = (s, ctx, data, existing) -> {
            if (data.get("name") != null) assertUniqueAccountName(s, Vals.str(data.get("name")), Vals.lng(existing.get("id"), -1));
            return data;
        };
        new Resource(accountCfg).register(r, "/accounts");

        /* ---------------- contacts ---------------- */
        Resource.Cfg contactCfg = new Resource.Cfg();
        contactCfg.module = "contacts";
        contactCfg.table = "contacts";
        contactCfg.entity = "contact";
        contactCfg.createSpec = Validate.spec(
                "account_id", Validate.F.reqId(),
                "name", Validate.F.reqText(150),
                "designation", Validate.F.text(150),
                "email", Validate.F.email(),
                "phone", Validate.F.phone(),
                "is_primary", Validate.F.bool(),
                "notes", Validate.F.text(1000));
        contactCfg.presenter = (s, ctx, raw) -> Presenters.contact(s, raw);
        contactCfg.searchKeys = List.of("name", "email", "phone", "account_name", "designation");
        contactCfg.filters.put("account_id", Resource.eq("account_id"));
        contactCfg.sorts = Map.of("name", "name", "account", "account_name");
        contactCfg.defaultSort = Resource.byKeyDefault("name", false);
        contactCfg.title = row -> row.get("name") + " (" + row.get("account_name") + ")";
        Resource.After onePrimary = (s, ctx, presented, existing) -> {
            if (Vals.truthy(presented.get("is_primary"))) {
                long aid = Vals.lng(presented.get("account_id"), -1);
                long ownId = Vals.lng(presented.get("id"), -1);
                s.updateWhere("contacts",
                        c -> Vals.lng(c.get("account_id"), -1) == aid && Vals.lng(c.get("id"), -1) != ownId,
                        "is_primary", 0L);
            }
        };
        contactCfg.afterCreate = onePrimary;
        contactCfg.afterUpdate = onePrimary;
        new Resource(contactCfg).register(r, "/contacts");

        /* ---------------- leads ---------------- */
        LinkedHashMap<String, Validate.F> leadSpec = Validate.spec(
                "source", Validate.F.reqOneOf(Constants.LEAD_SOURCES),
                "company_type", Validate.F.text(50),
                "company_name", Validate.F.text(200),
                "contact_name", Validate.F.reqText(150),
                "email", Validate.F.email(),
                "phone", Validate.F.phone(),
                "city", Validate.F.text(100),
                "country", Validate.F.text(100),
                "interests", Validate.F.any(),
                "message", Validate.F.text(3000),
                "status", Validate.F.optOneOf(List.of("new", "contacted", "qualified", "disqualified")),
                "owner_id", Validate.F.id(),
                "next_follow_up", Validate.F.date(),
                "disqualify_reason", Validate.F.text(500));

        r.post("/leads/:id/convert", "leads", 'u', CrmRoutes::convertLead);

        Resource.Cfg leadCfg = new Resource.Cfg();
        leadCfg.module = "leads";
        leadCfg.table = "leads";
        leadCfg.entity = "lead";
        leadCfg.createSpec = leadSpec;
        leadCfg.presenter = (s, ctx, raw) -> Presenters.lead(s, raw);
        leadCfg.searchKeys = List.of("company_name", "contact_name", "email", "phone", "lead_no", "city");
        leadCfg.filters.put("status", Resource.eq("status"));
        leadCfg.filters.put("source", Resource.eq("source"));
        leadCfg.filters.put("owner_id", Resource.eq("owner_id"));
        leadCfg.filters.put("open", (value, presented, ctx) ->
                List.of("new", "contacted", "qualified").contains(Vals.getStr(presented, "status")));
        leadCfg.sorts = Map.of("score", "score", "created", "created_at", "company", "company_name", "follow_up", "next_follow_up");
        leadCfg.defaultSort = Resource.byKeyDefault("created_at", true);
        leadCfg.ownerColumn = "owner_id";
        leadCfg.title = row -> row.get("lead_no") + " " + (row.get("company_name") != null ? row.get("company_name") : row.get("contact_name"));
        leadCfg.beforeCreate = (s, ctx, data) -> {
            Map<String, Object> lead = new LinkedHashMap<>(data);
            lead.put("lead_no", Records.docNumber(s, "LD"));
            List<String> interests = Presenters.parseInterests(data.get("interests"));
            lead.put("interests", Json.write(new ArrayList<>(interests)));
            lead.put("score", (long) scoreLead(lead));
            return lead;
        };
        leadCfg.beforeUpdate = (s, ctx, data, existing) -> {
            if ("converted".equals(existing.get("status")) && data.get("status") != null) {
                throw HttpError.conflict("A converted lead cannot change status");
            }
            if ("disqualified".equals(data.get("status"))
                    && data.get("disqualify_reason") == null && existing.get("disqualify_reason") == null) {
                throw HttpError.badRequest("Add a reason for disqualifying this lead", Map.of("disqualify_reason", "Required"));
            }
            Map<String, Object> patch = new LinkedHashMap<>(data);
            if (patch.containsKey("interests")) {
                patch.put("interests", Json.write(new ArrayList<>(Presenters.parseInterests(patch.get("interests")))));
            }
            Map<String, Object> merged = new LinkedHashMap<>(existing);
            merged.putAll(patch);
            patch.put("score", (long) scoreLead(merged));
            return patch;
        };
        new Resource(leadCfg).register(r, "/leads");

        /* ---------------- opportunities ---------------- */
        r.get("/opportunities/pipeline", "opportunities", 'r', ctx -> {
            Store s = ctx.store;
            String since = TimeUtil.addDays(TimeUtil.today(), -90);
            Long owner = null;
            if ("1".equals(ctx.q("mine"))) {
                owner = ctx.user.employeeId() == null ? -1L : ctx.user.employeeId();
            } else if (ctx.q("owner_id") != null) {
                owner = Vals.lngObj(ctx.q("owner_id"));
                if (owner == null) owner = -999999L;
            }
            final Long ownerFilter = owner;
            List<Map<String, Object>> rows = new ArrayList<>();
            for (Map<String, Object> raw : s.table("opportunities")) {
                String stage = Vals.getStr(raw, "stage");
                boolean open = !"won".equals(stage) && !"lost".equals(stage);
                String closedAt = Vals.getStr(raw, "closed_at");
                boolean recentClosed = closedAt != null && closedAt.compareTo(since) >= 0;
                if (!open && !recentClosed) continue;
                if (ownerFilter != null && !Objects.equals(Vals.lngObj(raw.get("owner_id")), ownerFilter)) continue;
                rows.add(Presenters.opportunity(s, raw));
            }
            rows.sort((a, b) -> {
                int c = Double.compare(Vals.num(b.get("value")), Vals.num(a.get("value")));
                if (c != 0) return c;
                return Long.compare(Vals.lng(b.get("id"), 0), Vals.lng(a.get("id"), 0));
            });
            List<Map<String, Object>> stages = new ArrayList<>();
            for (String stage : Constants.OPP_STAGES) {
                List<Map<String, Object>> items = new ArrayList<>();
                double value = 0;
                for (Map<String, Object> row : rows) {
                    if (stage.equals(row.get("stage"))) {
                        items.add(row);
                        value += Vals.num(row.get("value"));
                    }
                }
                Map<String, Object> g = new LinkedHashMap<>();
                g.put("stage", stage);
                g.put("items", items);
                g.put("count", (long) items.size());
                g.put("value", Presenters.numOut(value));
                stages.add(g);
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("stages", stages);
            return MiniHttp.Reply.ok(out);
        });

        Resource.Cfg oppCfg = new Resource.Cfg();
        oppCfg.module = "opportunities";
        oppCfg.table = "opportunities";
        oppCfg.entity = "opportunity";
        oppCfg.createSpec = Validate.spec(
                "title", Validate.F.reqText(300),
                "account_id", Validate.F.reqId(),
                "contact_id", Validate.F.id(),
                "category", Validate.F.oneOf(Constants.PRODUCT_CATEGORIES),
                "value", Validate.F.optNum(0),
                "stage", Validate.F.optOneOf(Constants.OPP_STAGES),
                "expected_close", Validate.F.date(),
                "owner_id", Validate.F.id(),
                "source", Validate.F.text(100),
                "lost_reason", Validate.F.text(500),
                "notes", Validate.F.text(3000));
        oppCfg.presenter = (s, ctx, raw) -> Presenters.opportunity(s, raw);
        oppCfg.searchKeys = List.of("title", "opp_no", "account_name");
        oppCfg.filters.put("stage", Resource.eq("stage"));
        oppCfg.filters.put("account_id", Resource.eq("account_id"));
        oppCfg.filters.put("owner_id", Resource.eq("owner_id"));
        oppCfg.filters.put("category", Resource.eq("category"));
        oppCfg.filters.put("open", (value, presented, ctx) ->
                !"won".equals(presented.get("stage")) && !"lost".equals(presented.get("stage")));
        oppCfg.sorts = Map.of("title", "title", "value", "value", "close", "expected_close", "account", "account_name", "stage", "probability");
        oppCfg.defaultSort = Resource.byKeyDefault("created_at", true);
        oppCfg.ownerColumn = "owner_id";
        oppCfg.title = row -> row.get("opp_no") + " " + row.get("title");
        oppCfg.beforeCreate = (s, ctx, data) -> {
            Map<String, Object> out = new LinkedHashMap<>(data);
            out.put("opp_no", Records.docNumber(s, "OPP"));
            out.putAll(stagePatch(Vals.str(data.get("stage"), "enquiry")));
            return out;
        };
        oppCfg.beforeUpdate = (s, ctx, data, existing) -> {
            Object stage = data.get("stage");
            if (stage == null || Objects.equals(stage, existing.get("stage"))) return data;
            if ("lost".equals(stage) && data.get("lost_reason") == null && existing.get("lost_reason") == null) {
                throw HttpError.badRequest("Tell us why this deal was lost", Map.of("lost_reason", "Required"));
            }
            Map<String, Object> out = new LinkedHashMap<>(data);
            out.putAll(stagePatch(Vals.str(stage)));
            return out;
        };
        new Resource(oppCfg).register(r, "/opportunities");

        /* ---------------- tenders ---------------- */
        Resource.Cfg tenderCfg = new Resource.Cfg();
        tenderCfg.module = "tenders";
        tenderCfg.table = "tenders";
        tenderCfg.entity = "tender";
        tenderCfg.createSpec = Validate.spec(
                "tender_no", Validate.F.reqText(100),
                "title", Validate.F.reqText(300),
                "account_id", Validate.F.id(),
                "authority", Validate.F.text(200),
                "portal", Validate.F.optOneOf(Constants.TENDER_PORTALS),
                "category", Validate.F.oneOf(Constants.PRODUCT_CATEGORIES),
                "publish_date", Validate.F.date(),
                "due_date", Validate.F.reqDate(),
                "opening_date", Validate.F.date(),
                "estimated_value", Validate.F.num(0),
                "bid_value", Validate.F.num(0),
                "emd_amount", Validate.F.optNum(0),
                "emd_mode", Validate.F.oneOf(Constants.EMD_MODES),
                "emd_status", Validate.F.optOneOf(Constants.EMD_STATUSES),
                "status", Validate.F.optOneOf(Constants.TENDER_STATUSES),
                "rank", Validate.F.text(10),
                "owner_id", Validate.F.id(),
                "opportunity_id", Validate.F.id(),
                "notes", Validate.F.text(3000));
        tenderCfg.presenter = (s, ctx, raw) -> Presenters.tender(s, raw);
        tenderCfg.searchKeys = List.of("tender_no", "title", "authority", "account_name");
        tenderCfg.filters.put("status", Resource.eq("status"));
        tenderCfg.filters.put("portal", Resource.eq("portal"));
        tenderCfg.filters.put("owner_id", Resource.eq("owner_id"));
        tenderCfg.filters.put("open", (value, presented, ctx) -> OPEN_TENDER.contains(Vals.getStr(presented, "status")));
        tenderCfg.filters.put("emd_status", Resource.eq("emd_status"));
        tenderCfg.sorts = Map.of("due", "due_date", "value", "estimated_value", "tender", "tender_no");
        tenderCfg.defaultSort = Comparator
                .comparingInt((Map<String, Object> row) -> OPEN_TENDER.contains(Vals.getStr(row, "status")) ? 0 : 1)
                .thenComparing(Resource.byKeyDefault("due_date", false));
        tenderCfg.ownerColumn = "owner_id";
        tenderCfg.title = row -> row.get("tender_no") + " " + row.get("title");
        tenderCfg.beforeCreate = (s, ctx, data) -> {
            Map<String, Object> out = new LinkedHashMap<>(data);
            if (Vals.num(out.get("emd_amount")) > 0 && !out.containsKey("emd_status")) {
                out.put("emd_status", "Exempt (MSE)".equals(out.get("emd_mode")) ? "not_required" : "to_pay");
            }
            if (out.get("authority") == null && out.get("account_id") != null) {
                out.put("authority", s.nameOf("accounts", out.get("account_id")));
            }
            return out;
        };
        tenderCfg.beforeUpdate = (s, ctx, data, existing) -> {
            String status = Vals.str(data.get("status"));
            boolean decided = List.of("awarded", "lost", "cancelled").contains(status)
                    && !Objects.equals(status, existing.get("status"));
            if (decided && "paid".equals(existing.get("emd_status"))
                    && (data.get("emd_status") == null || "paid".equals(data.get("emd_status")))) {
                Map<String, Object> out = new LinkedHashMap<>(data);
                out.put("emd_status", "refund_pending");
                return out;
            }
            return data;
        };
        new Resource(tenderCfg).register(r, "/tenders");

        /* ---------------- activities ---------------- */
        r.post("/activities/:id/complete", "activities", 'u', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> raw = s.find("activities", id);
            if (raw == null) throw HttpError.notFound("Activity");
            Resource.assertCanEdit(ctx.user, raw);
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                    "outcome", Validate.F.text(2000),
                    "next_date", Validate.F.date(),
                    "next_subject", Validate.F.text(300)), false);
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("status", "done");
            if (input.containsKey("outcome")) patch.put("outcome", input.get("outcome"));
            patch.put("completed_at", TimeUtil.nowIso());
            s.update("activities", id, patch);
            if (input.get("next_date") != null) {
                Map<String, Object> next = new LinkedHashMap<>();
                next.put("type", "Note".equals(raw.get("type")) ? "Call" : raw.get("type"));
                next.put("subject", input.get("next_subject") != null ? input.get("next_subject") : "Follow up: " + raw.get("subject"));
                next.put("due_date", input.get("next_date"));
                next.put("related_type", raw.get("related_type"));
                next.put("related_id", raw.get("related_id"));
                next.put("owner_id", raw.get("owner_id"));
                s.insert("activities", next);
            }
            if ("lead".equals(raw.get("related_type")) && raw.get("related_id") != null) {
                Map<String, Object> lead = s.find("leads", raw.get("related_id"));
                if (lead != null) {
                    Map<String, Object> lp = new LinkedHashMap<>();
                    if ("new".equals(lead.get("status"))) lp.put("status", "contacted");
                    lp.put("next_follow_up", input.get("next_date"));
                    s.update("leads", Vals.lng(lead.get("id"), -1), lp);
                }
            }
            return MiniHttp.Reply.ok(Presenters.activity(s, s.find("activities", id)));
        });

        Resource.Cfg activityCfg = new Resource.Cfg();
        activityCfg.module = "activities";
        activityCfg.table = "activities";
        activityCfg.entity = "activity";
        activityCfg.createSpec = Validate.spec(
                "type", Validate.F.reqOneOf(Constants.ACTIVITY_TYPES),
                "subject", Validate.F.reqText(300),
                "notes", Validate.F.text(3000),
                "due_date", Validate.F.date(),
                "due_time", Validate.F.text(5),
                "status", Validate.F.optOneOf(List.of("planned", "done")),
                "outcome", Validate.F.text(2000),
                "related_type", Validate.F.oneOf(RELATED),
                "related_id", Validate.F.id(),
                "owner_id", Validate.F.id());
        activityCfg.presenter = (s, ctx, raw) -> Presenters.activity(s, raw);
        activityCfg.searchKeys = List.of("subject", "notes");
        activityCfg.filters.put("related_type", Resource.eq("related_type"));
        activityCfg.filters.put("related_id", Resource.eq("related_id"));
        activityCfg.filters.put("status", Resource.eq("status"));
        activityCfg.filters.put("type", Resource.eq("type"));
        activityCfg.filters.put("owner_id", Resource.eq("owner_id"));
        activityCfg.filters.put("when", (value, presented, ctx) -> {
            String today = TimeUtil.today();
            String due = Vals.getStr(presented, "due_date");
            if ("overdue".equals(value)) return "planned".equals(presented.get("status")) && due != null && due.compareTo(today) < 0;
            if ("today".equals(value)) return "planned".equals(presented.get("status")) && today.equals(due);
            return "planned".equals(presented.get("status")) && (due == null || due.compareTo(today) > 0);
        });
        activityCfg.sorts = Map.of("due", "due_date", "created", "created_at");
        activityCfg.defaultSort = Comparator
                .comparingInt((Map<String, Object> row) -> "done".equals(row.get("status")) ? 1 : 0)
                .thenComparing(Resource.byKeyDefault("due_date", false))
                .thenComparing(Resource.byKeyDefault("due_time", false));
        activityCfg.ownerColumn = "owner_id";
        activityCfg.title = row -> row.get("type") + ": " + row.get("subject");
        activityCfg.beforeCreate = (s, ctx, data) -> {
            if ("done".equals(data.get("status"))) {
                Map<String, Object> out = new LinkedHashMap<>(data);
                out.put("completed_at", TimeUtil.nowIso());
                return out;
            }
            return data;
        };
        new Resource(activityCfg).register(r, "/activities");
    }

    private static List<Map<String, Object>> copies(List<Map<String, Object>> rows) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : rows) out.add(new LinkedHashMap<>(r));
        return out;
    }

    private static List<Map<String, Object>> subset(List<Map<String, Object>> rows, List<String> fields, String orderKey) {
        rows.sort((a, b) -> Long.compare(Vals.lng(b.get(orderKey), 0), Vals.lng(a.get(orderKey), 0)));
        return subsetOf(rows, fields);
    }

    private static List<Map<String, Object>> subsetOf(List<Map<String, Object>> rows, List<String> fields) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new LinkedHashMap<>();
            for (String f : fields) m.put(f, r.get(f));
            out.add(m);
        }
        return out;
    }

    private static List<Map<String, Object>> contractRows(List<Map<String, Object>> rows) { return rows; }
    private static List<Map<String, Object>> contractLists(List<Map<String, Object>> rows) { return rows; }

    /* ---------------- lead conversion ---------------- */

    private static Map<String, Object> validateNestedAccount(Object accountObj) {
        LinkedHashMap<String, Validate.F> spec = Validate.spec(
                "name", Validate.F.reqText(200),
                "type", Validate.F.reqOneOf(Constants.ACCOUNT_TYPES),
                "city", Validate.F.text(100),
                "state", Validate.F.text(100));
        try {
            return Validate.validate(Validate.asMap(accountObj), spec, false);
        } catch (HttpError e) {
            Map<String, String> details = new LinkedHashMap<>();
            if (e.details != null) e.details.forEach((k, v) -> details.put("account." + k, v));
            String firstKey = details.keySet().iterator().next();
            throw new HttpError(400, firstKey + ": " + details.get(firstKey), details);
        }
    }

    private static MiniHttp.Reply convertLead(MiniHttp.Ctx ctx) {
        Store s = ctx.store;
        long leadId = ctx.idParam();
        Map<String, Object> lead = s.find("leads", leadId);
        if (lead == null) throw HttpError.notFound("Lead");
        Resource.assertCanEdit(ctx.user, lead);
        if ("converted".equals(lead.get("status"))) throw HttpError.conflict("This lead is already converted");

        Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                "account_id", Validate.F.id(),
                "account", Validate.F.any(),
                "create_opportunity", Validate.F.bool(),
                "title", Validate.F.text(300),
                "value", Validate.F.optNum(0),
                "category", Validate.F.oneOf(Constants.PRODUCT_CATEGORIES),
                "expected_close", Validate.F.date()), false);

        Map<String, Object> accountRow;
        Long accountId = Vals.lngObj(input.get("account_id"));
        if (input.containsKey("account_id") && input.get("account_id") != null) {
            accountRow = accountId == null ? null : s.find("accounts", accountId);
            if (accountRow == null) throw HttpError.badRequest("Selected account does not exist");
        } else {
            if (!input.containsKey("account") || input.get("account") == null) {
                throw HttpError.badRequest("Choose an existing account or enter a new one");
            }
            Map<String, Object> accIn = validateNestedAccount(input.get("account"));
            assertUniqueAccountName(s, Vals.str(accIn.get("name")), -1);
            Map<String, Object> newAcc = new LinkedHashMap<>(accIn);
            if (lead.get("country") != null) newAcc.put("country", lead.get("country"));
            newAcc.put("email", lead.get("email"));
            newAcc.put("phone", lead.get("phone"));
            newAcc.put("owner_id", lead.get("owner_id") != null ? lead.get("owner_id") : ctx.user.employeeId());
            accountRow = s.insert("accounts", newAcc);
            Records.audit(s, ctx.user, "create", "account", Vals.lng(accountRow.get("id"), -1),
                    accIn.get("name") + " (from lead " + lead.get("lead_no") + ")");
        }

        Map<String, Object> contactRow = null;
        String leadEmail = Vals.getStr(lead, "email");
        if (leadEmail != null) {
            long aid = Vals.lng(accountRow.get("id"), -1);
            contactRow = s.firstWhere("contacts", c -> Vals.lng(c.get("account_id"), -1) == aid
                    && leadEmail.equalsIgnoreCase(Vals.str(c.get("email"))));
        }
        if (contactRow == null) {
            Map<String, Object> nc = new LinkedHashMap<>();
            nc.put("account_id", accountRow.get("id"));
            nc.put("name", lead.get("contact_name"));
            nc.put("email", lead.get("email"));
            nc.put("phone", lead.get("phone"));
            nc.put("is_primary", Boolean.FALSE);
            contactRow = s.insert("contacts", nc);
        }

        Long opportunityId = null;
        if (!Boolean.FALSE.equals(input.get("create_opportunity"))) {
            List<String> interests = Presenters.parseInterests(lead.get("interests"));
            String title = Vals.str(input.get("title"));
            if (title == null) {
                title = !interests.isEmpty() ? interests.get(0)
                        : "Enquiry from " + (lead.get("company_name") != null ? lead.get("company_name") : lead.get("contact_name"));
            }
            Object category = input.get("category");
            if (category == null) {
                for (String interest : interests) {
                    if (Constants.PRODUCT_CATEGORIES.contains(interest)) { category = interest; break; }
                }
            }
            Map<String, Object> opp = new LinkedHashMap<>();
            opp.put("opp_no", Records.docNumber(s, "OPP"));
            opp.put("title", title);
            opp.put("account_id", accountRow.get("id"));
            opp.put("contact_id", contactRow.get("id"));
            opp.put("category", category);
            opp.put("value", input.containsKey("value") ? input.get("value") : 0L);
            opp.put("expected_close", input.get("expected_close"));
            opp.put("owner_id", lead.get("owner_id") != null ? lead.get("owner_id") : ctx.user.employeeId());
            opp.put("source", lead.get("source"));
            opp.put("notes", lead.get("message"));
            opp.putAll(stagePatch("enquiry"));
            Map<String, Object> oppRow = s.insert("opportunities", opp);
            opportunityId = Vals.lng(oppRow.get("id"), -1);
            final long oppId = opportunityId;
            s.updateWhere("activities",
                    a -> "planned".equals(a.get("status")) && "lead".equals(a.get("related_type"))
                            && Vals.lng(a.get("related_id"), -1) == leadId,
                    "related_type", "opportunity");
            s.updateWhere("activities",
                    a -> "lead".equals(a.get("related_type")) && Vals.lng(a.get("related_id"), -1) == leadId,
                    "related_id", oppId);
            Records.audit(s, ctx.user, "create", "opportunity", oppId, "Converted from lead " + lead.get("lead_no"));
        }

        Map<String, Object> leadPatch = new LinkedHashMap<>();
        leadPatch.put("status", "converted");
        leadPatch.put("account_id", accountRow.get("id"));
        leadPatch.put("opportunity_id", opportunityId);
        s.update("leads", leadId, leadPatch);
        Records.audit(s, ctx.user, "convert", "lead", leadId, Vals.str(lead.get("lead_no")));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("account_id", accountRow.get("id"));
        out.put("contact_id", contactRow.get("id"));
        out.put("opportunity_id", opportunityId);
        return MiniHttp.Reply.ok(out);
    }

    /* ---------------- website enquiries ---------------- */

    /** Website form → lead, owned by an available salesperson, follow-up due next working day. */
    public static Map<String, Object> createWebsiteLead(Store s, Map<String, Object> input) {
        Long owner = HrLib.pickSalesOwner(s, TimeUtil.today());
        String due = TimeUtil.nextWorkingDay(TimeUtil.today(), s.weeklyOffDays());
        Map<String, Object> lead = new LinkedHashMap<>(input);
        lead.put("lead_no", Records.docNumber(s, "LD"));
        lead.put("source", "Website");
        lead.put("interests", Json.write(input.get("interests")));
        lead.put("owner_id", owner);
        lead.put("next_follow_up", due);
        lead.put("score", (long) scoreLead(lead));
        Map<String, Object> row = s.insert("leads", lead);

        Map<String, Object> act = new LinkedHashMap<>();
        act.put("type", "Call");
        act.put("subject", "Call back website enquiry: "
                + (input.get("company_name") != null ? input.get("company_name") : input.get("contact_name")));
        act.put("due_date", due);
        act.put("related_type", "lead");
        act.put("related_id", row.get("id"));
        act.put("owner_id", owner);
        s.insert("activities", act);
        Records.audit(s, null, "create", "lead", Vals.lng(row.get("id"), -1), lead.get("lead_no") + " received from website form");

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", row.get("id"));
        out.put("lead_no", lead.get("lead_no"));
        out.put("owner_id", owner);
        return out;
    }
}
