package com.crm.server;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Predicate;

/** Dashboard, notifications, global search, reports and CSV exports. */
public final class InsightsRoutes {
    private InsightsRoutes() {}

    private static final List<String> OPEN_TENDER = List.of("identified", "preparing");

    private static boolean may(MiniHttp.Ctx ctx, String module) {
        return Auth.can(ctx.user.role(), module, 'r');
    }

    /** Taxable (ex-GST) INR value per order id. */
    private static Map<Long, Double> orderValues(Store s) {
        Map<Long, Double> sums = new LinkedHashMap<>();
        for (Map<String, Object> i : s.table("order_items")) {
            Long oid = Vals.lngObj(i.get("order_id"));
            if (oid != null) sums.merge(oid, Vals.num(i.get("amount")), Double::sum);
        }
        Map<Long, Double> values = new LinkedHashMap<>();
        for (Map<String, Object> o : s.table("orders")) {
            long oid = Vals.lng(o.get("id"), -1);
            values.put(oid, sums.getOrDefault(oid, 0.0) * Vals.num(o.get("exchange_rate"), 1));
        }
        return values;
    }

    private static List<Map<String, Object>> monthlySales(Store s, Map<Long, Double> values, int months) {
        String date = TimeUtil.today();
        String first = TimeUtil.addMonths(date.substring(0, 7) + "-01", -(months - 1));
        Map<String, Double> byMonth = new LinkedHashMap<>();
        for (Map<String, Object> o : s.table("orders")) {
            if ("cancelled".equals(o.get("status"))) continue;
            String od = Vals.getStr(o, "order_date");
            if (od == null || od.compareTo(first) < 0) continue;
            byMonth.merge(od.substring(0, 7), values.getOrDefault(Vals.lng(o.get("id"), -1), 0.0), Double::sum);
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (int i = 0; i < months; i++) {
            String month = TimeUtil.addMonths(first, i).substring(0, 7);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("month", month);
            m.put("value", Gst.round2(byMonth.getOrDefault(month, 0.0)));
            out.add(m);
        }
        return out;
    }

    private static List<Map<String, Object>> salesByCategory(Store s, String start, String end) {
        Map<String, Double> sums = new LinkedHashMap<>();
        Map<Long, Map<String, Object>> orders = new LinkedHashMap<>();
        for (Map<String, Object> o : s.table("orders")) orders.put(Vals.lng(o.get("id"), -1), o);
        for (Map<String, Object> i : s.table("order_items")) {
            Map<String, Object> o = orders.get(Vals.lng(i.get("order_id"), -1));
            if (o == null || "cancelled".equals(o.get("status"))) continue;
            String od = Vals.getStr(o, "order_date");
            if (od == null || od.compareTo(start) < 0 || od.compareTo(end) > 0) continue;
            String category = "Other";
            if (i.get("product_id") != null) {
                Map<String, Object> p = s.find("products", i.get("product_id"));
                if (p != null && Vals.str(p.get("category")) != null) category = Vals.getStr(p, "category");
            }
            sums.merge(category, Vals.num(i.get("amount")) * Vals.num(o.get("exchange_rate"), 1), Double::sum);
        }
        return groupedValues(sums);
    }

    private static List<Map<String, Object>> salesBySegment(Store s, Map<Long, Double> values, String start, String end) {
        Map<String, Double> sums = new LinkedHashMap<>();
        for (Map<String, Object> o : s.table("orders")) {
            if ("cancelled".equals(o.get("status"))) continue;
            String od = Vals.getStr(o, "order_date");
            if (od == null || od.compareTo(start) < 0 || od.compareTo(end) > 0) continue;
            String segment = s.nameOf("accounts", o.get("account_id")) == null
                    ? "Other" : Vals.str(s.find("accounts", o.get("account_id")).get("type"), "Other");
            sums.merge(segment, values.getOrDefault(Vals.lng(o.get("id"), -1), 0.0), Double::sum);
        }
        return groupedValues(sums);
    }

    private static List<Map<String, Object>> groupedValues(Map<String, Double> sums) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map.Entry<String, Double> e : sums.entrySet()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("category", e.getKey());
            m.put("segment", e.getKey());
            m.put("value", (long) Math.round(e.getValue()));
            out.add(m);
        }
        out.sort((a, b) -> Long.compare(Vals.lng(b.get("value"), 0), Vals.lng(a.get("value"), 0)));
        // Keep only the key the caller needs (category XOR segment): handled by caller trimming.
        return out;
    }

    private static List<Map<String, Object>> trimKey(List<Map<String, Object>> rows, String keep) {
        String drop = "category".equals(keep) ? "segment" : "category";
        for (Map<String, Object> r : rows) r.remove(drop);
        return rows;
    }

    private static long count(Store s, String table, Predicate<Map<String, Object>> pred) {
        return s.countWhere(table, pred);
    }

    private static double sumOrders(Store s, Map<Long, Double> values, Predicate<Map<String, Object>> pred) {
        double total = 0;
        for (Map<String, Object> o : s.table("orders")) {
            if (pred.test(o)) total += values.getOrDefault(Vals.lng(o.get("id"), -1), 0.0);
        }
        return total;
    }

    private static String inRange(String d, String start, String end) {
        return d != null && d.compareTo(start) >= 0 && d.compareTo(end) <= 0 ? d : null;
    }

    private static String indianGroup(long n) {
        String s = String.valueOf(Math.abs(n));
        if (s.length() <= 3) return (n < 0 ? "-" : "") + s;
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

    private static String numStr(Object v) {
        double d = Vals.num(v);
        if (d == Math.rint(d) && Math.abs(d) < 1e15) return String.valueOf((long) d);
        return String.valueOf(d);
    }

    public static void register(MiniHttp.Router r) {
        r.getAuth("/dashboard", ctx -> {
            Store s = ctx.store;
            String date = TimeUtil.today();
            String fy = TimeUtil.financialYear(date);
            TimeUtil.FyRange range = TimeUtil.fyRange(fy);
            long me = ctx.user.employeeId() == null ? -1 : ctx.user.employeeId();
            Map<Long, Double> values = orderValues(s);

            Map<String, Object> kpis = new LinkedHashMap<>();
            Map<String, Object> charts = new LinkedHashMap<>();
            Map<String, Object> lists = new LinkedHashMap<>();

            if (may(ctx, "opportunities")) {
                long n = 0;
                double v = 0, w = 0;
                for (Map<String, Object> o : s.table("opportunities")) {
                    String stage = Vals.getStr(o, "stage");
                    if ("won".equals(stage) || "lost".equals(stage)) continue;
                    n++;
                    v += Vals.num(o.get("value"));
                    w += Vals.num(o.get("value")) * Vals.num(o.get("probability")) / 100.0;
                }
                Map<String, Object> pipeline = new LinkedHashMap<>();
                pipeline.put("count", n);
                pipeline.put("value", Presenters.numOut(v));
                pipeline.put("weighted", Gst.round2(w));
                kpis.put("pipeline", pipeline);

                List<Map<String, Object>> stages = new ArrayList<>();
                for (String stage : Constants.OPP_STAGES) {
                    if ("lost".equals(stage) || "won".equals(stage)) continue;
                    long c = count(s, "opportunities", o -> stage.equals(o.get("stage")));
                    double sv = 0;
                    for (Map<String, Object> o : s.table("opportunities")) {
                        if (stage.equals(o.get("stage"))) sv += Vals.num(o.get("value"));
                    }
                    Map<String, Object> g = new LinkedHashMap<>();
                    g.put("stage", stage);
                    g.put("count", c);
                    g.put("value", Presenters.numOut(sv));
                    stages.add(g);
                }
                charts.put("pipeline", stages);
            }

            if (may(ctx, "orders")) {
                Map<String, Object> won = new LinkedHashMap<>();
                won.put("value", Presenters.numOut(Gst.round2(sumOrders(s, values,
                        o -> !"cancelled".equals(o.get("status")) && inRange(Vals.getStr(o, "order_date"), range.start(), range.end()) != null))));
                won.put("orders", count(s, "orders", o -> !"cancelled".equals(o.get("status"))
                        && inRange(Vals.getStr(o, "order_date"), range.start(), range.end()) != null));
                won.put("fy", fy);
                kpis.put("won", won);

                double receivables = 0;
                for (Map<String, Object> o : s.table("orders")) {
                    if ("cancelled".equals(o.get("status"))) continue;
                    double balance = Vals.num(o.get("total")) - Vals.num(o.get("amount_received"));
                    if (balance > 0.5) receivables += balance * Vals.num(o.get("exchange_rate"), 1);
                }
                kpis.put("receivables", Gst.round2(receivables));
                kpis.put("openOrders", count(s, "orders", o ->
                        !List.of("delivered", "closed", "cancelled").contains(Vals.getStr(o, "status"))));
                charts.put("monthlySales", monthlySales(s, values, 9));
                charts.put("categories", trimKey(salesByCategory(s, range.start(), range.end()), "category"));
                charts.put("segments", trimKey(salesBySegment(s, values, range.start(), range.end()), "segment"));
            }

            if (may(ctx, "leads")) {
                Map<String, Object> leads = new LinkedHashMap<>();
                leads.put("open", count(s, "leads", l -> List.of("new", "contacted", "qualified").contains(Vals.getStr(l, "status"))));
                leads.put("fresh", count(s, "leads", l -> "new".equals(l.get("status"))));
                kpis.put("leads", leads);
                Map<String, Long> bySource = new LinkedHashMap<>();
                for (Map<String, Object> l : s.table("leads")) {
                    bySource.merge(Vals.getStr(l, "source"), 1L, Long::sum);
                }
                List<Map<String, Object>> sources = new ArrayList<>();
                bySource.forEach((src, c) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("source", src);
                    m.put("count", c);
                    sources.add(m);
                });
                sources.sort((a, b) -> Long.compare(Vals.lng(b.get("count"), 0), Vals.lng(a.get("count"), 0)));
                charts.put("leadSources", sources);
            }

            if (may(ctx, "tenders")) {
                Map<String, Object> tenders = new LinkedHashMap<>();
                tenders.put("dueSoon", count(s, "tenders", t -> OPEN_TENDER.contains(Vals.getStr(t, "status"))
                        && inRange(Vals.getStr(t, "due_date"), date, TimeUtil.addDays(date, 7)) != null));
                double emdBlocked = 0, refundPending = 0;
                for (Map<String, Object> t : s.table("tenders")) {
                    if (List.of("paid", "refund_pending").contains(Vals.getStr(t, "emd_status"))) {
                        emdBlocked += Vals.num(t.get("emd_amount"));
                    }
                    if ("refund_pending".equals(t.get("emd_status"))) {
                        refundPending += Vals.num(t.get("emd_amount"));
                    }
                }
                tenders.put("emdBlocked", Presenters.numOut(emdBlocked));
                tenders.put("refundPending", Presenters.numOut(refundPending));
                kpis.put("tenders", tenders);

                List<Map<String, Object>> due = s.where("tenders", t -> OPEN_TENDER.contains(Vals.getStr(t, "status"))
                        && Vals.getStr(t, "due_date") != null && Vals.getStr(t, "due_date").compareTo(date) >= 0);
                due.sort(Resource.byKeyDefault("due_date", false));
                List<Map<String, Object>> dueOut = new ArrayList<>();
                for (Map<String, Object> t : due.subList(0, Math.min(5, due.size()))) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", t.get("id"));
                    m.put("tender_no", t.get("tender_no"));
                    m.put("title", t.get("title"));
                    m.put("due_date", t.get("due_date"));
                    m.put("status", t.get("status"));
                    m.put("authority", t.get("authority"));
                    m.put("owner_name", s.nameOf("employees", t.get("owner_id")));
                    m.put("days_left", TimeUtil.daysBetween(date, Vals.getStr(t, "due_date")));
                    dueOut.add(m);
                }
                lists.put("tenders", dueOut);
            }

            if (may(ctx, "tickets")) {
                Map<String, Object> tickets = new LinkedHashMap<>();
                tickets.put("open", count(s, "tickets", t -> !"resolved".equals(t.get("status")) && !"closed".equals(t.get("status"))));
                tickets.put("mine", count(s, "tickets", t -> Vals.lng(t.get("assigned_to"), -1) == me
                        && !"resolved".equals(t.get("status")) && !"closed".equals(t.get("status"))));
                tickets.put("critical", count(s, "tickets", t -> !"resolved".equals(t.get("status")) && !"closed".equals(t.get("status"))
                        && List.of("high", "critical").contains(Vals.getStr(t, "priority"))));
                kpis.put("tickets", tickets);

                List<Map<String, Object>> jobs = s.where("tickets", t -> Vals.lng(t.get("assigned_to"), -1) == me
                        && !"resolved".equals(t.get("status")) && !"closed".equals(t.get("status")));
                jobs.sort(Resource.byKeyDefault("scheduled_date", false));
                List<Map<String, Object>> jobOut = new ArrayList<>();
                for (Map<String, Object> t : jobs.subList(0, Math.min(5, jobs.size()))) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", t.get("id"));
                    m.put("ticket_no", t.get("ticket_no"));
                    m.put("title", t.get("title"));
                    m.put("scheduled_date", t.get("scheduled_date"));
                    m.put("priority", t.get("priority"));
                    m.put("status", t.get("status"));
                    m.put("account_name", s.nameOf("accounts", t.get("account_id")));
                    jobOut.add(m);
                }
                lists.put("myJobs", jobOut);
            }

            if (may(ctx, "amc")) {
                kpis.put("amcRenewals", count(s, "amc_contracts", c -> !Vals.truthy(c.get("cancelled"))
                        && inRange(Vals.getStr(c, "end_date"), date, TimeUtil.addDays(date, 60)) != null));
            }

            if (may(ctx, "welds")) {
                Map<String, Object> welds = new LinkedHashMap<>();
                welds.put("total", count(s, "welds", w -> true));
                welds.put("pending", count(s, "welds", w -> "pending".equals(w.get("usfd_status"))));
                welds.put("passed", count(s, "welds", w -> "passed".equals(w.get("usfd_status"))));
                welds.put("defective", count(s, "welds", w -> "defective".equals(w.get("usfd_status"))));
                kpis.put("welds", welds);
            }

            if (may(ctx, "batches")) {
                Map<String, Object> lots = new LinkedHashMap<>();
                lots.put("awaitingQc", count(s, "batches", b -> "pending".equals(b.get("qc_status"))));
                lots.put("awaitingInspection", count(s, "batches", b -> "passed".equals(b.get("qc_status"))
                        && "pending".equals(b.get("inspection_status"))));
                lots.put("expiring", count(s, "batches", b -> Vals.num(b.get("qty_available")) > 0
                        && inRange(Vals.getStr(b, "expiry_date"), date, TimeUtil.addDays(date, 60)) != null));
                kpis.put("lots", lots);
            }

            if (may(ctx, "products")) {
                long low = 0;
                for (Map<String, Object> p : s.table("products")) {
                    if (!Vals.truthy(p.get("active")) || Vals.num(p.get("reorder_level")) <= 0) continue;
                    Object available = Presenters.availableStock(s, p);
                    if (available != null && Vals.num(available) <= Vals.num(p.get("reorder_level"))) low++;
                }
                kpis.put("lowStock", low);
            }

            Map<String, Object> team = new LinkedHashMap<>();
            List<Map<String, Object>> onLeave = new ArrayList<>();
            for (Map<String, Object> l : s.table("leaves")) {
                if (!"approved".equals(l.get("status"))) continue;
                String from = Vals.getStr(l, "from_date"), to = Vals.getStr(l, "to_date");
                if (from == null || to == null || date.compareTo(from) < 0 || date.compareTo(to) > 0) continue;
                Map<String, Object> e = s.find("employees", l.get("employee_id"));
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", e == null ? null : e.get("id"));
                m.put("name", e == null ? null : e.get("name"));
                m.put("department", e == null ? null : e.get("department"));
                m.put("type", l.get("type"));
                m.put("to_date", l.get("to_date"));
                onLeave.add(m);
            }
            onLeave.sort(Comparator.comparing(m -> Vals.str(m.get("name"), "")));
            team.put("onLeave", onLeave);
            List<Map<String, Object>> onSite = new ArrayList<>();
            for (Map<String, Object> a : s.table("attendance")) {
                if (!date.equals(Vals.getStr(a, "date")) || !"site_duty".equals(a.get("status"))) continue;
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", a.get("employee_id"));
                m.put("name", s.nameOf("employees", a.get("employee_id")));
                m.put("location", a.get("location"));
                onSite.add(m);
            }
            onSite.sort(Comparator.comparing(m -> Vals.str(m.get("name"), "")));
            team.put("onSite", onSite);
            team.put("present", count(s, "attendance", a -> date.equals(Vals.getStr(a, "date"))
                    && !"absent".equals(a.get("status"))));
            team.put("headcount", count(s, "employees", e -> !"inactive".equals(e.get("status"))));
            lists.put("team", team);

            if (Auth.can(ctx.user.role(), "leaves", 'a')) {
                boolean teamOnly = "sales_manager".equals(ctx.user.role());
                long pending = 0;
                for (Map<String, Object> l : s.table("leaves")) {
                    if (!"pending".equals(l.get("status"))) continue;
                    if (teamOnly) {
                        Map<String, Object> e = s.find("employees", l.get("employee_id"));
                        if (e == null || !Resource.valueEquals(e.get("manager_id"), me)) continue;
                    }
                    pending++;
                }
                kpis.put("pendingLeaves", pending);
            }

            if (Auth.can(ctx.user.role(), "certifications", 'r')) {
                String limit = TimeUtil.addDays(date, 60);
                kpis.put("certsExpiring", count(s, "certifications", c -> Vals.getStr(c, "valid_till") != null
                        && Vals.getStr(c, "valid_till").compareTo(limit) <= 0));
            }

            List<Map<String, Object>> performance = Performance.salesPerformance(s, fy);
            if (Auth.can(ctx.user.role(), "employees", 'r') && Auth.can(ctx.user.role(), "incentives", 'r')) {
                List<Map<String, Object>> board = new ArrayList<>();
                for (Map<String, Object> p : performance) {
                    if ("Sales".equals(p.get("department")) && Vals.num(p.get("target")) > 0) board.add(p);
                    if (board.size() == 6) break;
                }
                lists.put("leaderboard", board);
            }

            List<Map<String, Object>> followUps = s.where("activities", a -> Vals.lng(a.get("owner_id"), -1) == me
                    && "planned".equals(a.get("status")) && Vals.getStr(a, "due_date") != null
                    && Vals.getStr(a, "due_date").compareTo(date) <= 0);
            followUps.sort(Comparator.comparing((Map<String, Object> a) -> Vals.str(a.get("due_date"), ""))
                    .thenComparing(a -> Vals.str(a.get("due_time"), "")));
            List<Map<String, Object>> fuOut = new ArrayList<>();
            for (Map<String, Object> a : followUps.subList(0, Math.min(8, followUps.size()))) {
                fuOut.add(subset(a, "id", "type", "subject", "due_date", "due_time", "related_type", "related_id"));
            }
            lists.put("followUps", fuOut);

            Map<String, Object> mine = null;
            for (Map<String, Object> p : performance) {
                if (Vals.lng(p.get("employee_id"), -1) == me) { mine = p; break; }
            }

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("today", date);
            out.put("fy", fy);
            out.put("kpis", kpis);
            out.put("charts", charts);
            out.put("lists", lists);
            out.put("myPerformance", mine);
            return MiniHttp.Reply.ok(out);
        });

        r.getAuth("/notifications", ctx -> {
            Store s = ctx.store;
            String date = TimeUtil.today();
            String role = ctx.user.role();
            long me = ctx.user.employeeId() == null ? -1 : ctx.user.employeeId();
            List<Map<String, Object>> items = new ArrayList<>();

            List<Map<String, Object>> mine = s.where("activities", a -> Vals.lng(a.get("owner_id"), -1) == me
                    && "planned".equals(a.get("status")) && Vals.getStr(a, "due_date") != null
                    && Vals.getStr(a, "due_date").compareTo(date) <= 0);
            mine.sort(Resource.byKeyDefault("due_date", false));
            for (Map<String, Object> a : mine.subList(0, Math.min(6, mine.size()))) {
                String due = Vals.getStr(a, "due_date");
                push(items, "followup", due.compareTo(date) < 0 ? "high" : "medium",
                        Vals.getStr(a, "subject"),
                        due.compareTo(date) < 0 ? "Overdue since " + ago(due, date) : "Due today", "/activities");
            }

            if (Auth.can(role, "leads", 'r')) {
                Long owner = "sales".equals(role) ? me : null;
                List<Map<String, Object>> fresh = s.where("leads", l -> "new".equals(l.get("status"))
                        && (owner == null || Objects.equals(Vals.lngObj(l.get("owner_id")), owner)));
                fresh.sort(Resource.idDesc());
                for (Map<String, Object> l : fresh.subList(0, Math.min(4, fresh.size()))) {
                    String company = Vals.str(l.get("company_name")) != null ? Vals.getStr(l, "company_name") : Vals.getStr(l, "contact_name");
                    push(items, "lead", "medium", "New " + Vals.getStr(l, "source") + " lead: " + company,
                            Vals.getStr(l, "lead_no"), "/leads?open=" + l.get("id"));
                }
            }

            if (Auth.can(role, "tenders", 'r')) {
                List<Map<String, Object>> closing = s.where("tenders", t -> OPEN_TENDER.contains(Vals.getStr(t, "status"))
                        && inRange(Vals.getStr(t, "due_date"), date, TimeUtil.addDays(date, 5)) != null);
                closing.sort(Resource.byKeyDefault("due_date", false));
                for (Map<String, Object> t : closing) {
                    push(items, "tender", "high", "Tender closes " + inDays(Vals.getStr(t, "due_date"), date),
                            Vals.getStr(t, "tender_no") + " \u2014 " + Vals.getStr(t, "title"),
                            "/tenders?open=" + t.get("id"));
                }
                long n = 0;
                double v = 0;
                for (Map<String, Object> t : s.table("tenders")) {
                    if ("refund_pending".equals(t.get("emd_status"))) { n++; v += Vals.num(t.get("emd_amount")); }
                }
                if (n > 0) {
                    push(items, "emd", "low", n + " EMD refund(s) pending",
                            "\u20B9" + indianGroup(Math.round(v)) + " to be recovered", "/tenders?emd=refund_pending");
                }
            }

            if (Auth.can(role, "quotations", 'a')) {
                for (Map<String, Object> q : s.table("quotations")) {
                    if (!"pending".equals(q.get("approval_status")) || !"draft".equals(q.get("status"))) continue;
                    push(items, "approval", "high", "Discount approval needed",
                            Vals.getStr(q, "quote_no") + " \u2014 " + s.nameOf("accounts", q.get("account_id")),
                            "/quotations/" + q.get("id"));
                }
            }

            if (Auth.can(role, "leaves", 'a')) {
                boolean teamOnly = "sales_manager".equals(role);
                int added = 0;
                for (Map<String, Object> l : s.table("leaves")) {
                    if (!"pending".equals(l.get("status"))) continue;
                    Map<String, Object> e = s.find("employees", l.get("employee_id"));
                    if (teamOnly && (e == null || !Resource.valueEquals(e.get("manager_id"), me))) continue;
                    push(items, "leave", "medium", (e == null ? "Someone" : Vals.getStr(e, "name")) + " requested leave",
                            "From " + Vals.getStr(l, "from_date"), "/hr/leave");
                    if (++added == 5) break;
                }
            }

            if (Auth.can(role, "expenses", 'a')) {
                String wanted = "accounts".equals(role) ? "approved" : "submitted";
                long pending = count(s, "expenses", e -> wanted.equals(e.get("status")));
                if (pending > 0) {
                    push(items, "expense", "low", pending + " expense claim(s) "
                            + ("accounts".equals(role) ? "to pay" : "awaiting approval"), "HR \u2192 Expenses", "/hr/expenses");
                }
            }

            {
                boolean seeAllCerts = Auth.can(role, "certifications", 'r');
                String limit = TimeUtil.addDays(date, 45);
                List<Map<String, Object>> certs = new ArrayList<>();
                for (Map<String, Object> c : s.table("certifications")) {
                    if (Vals.getStr(c, "valid_till") == null) continue;
                    if (Vals.getStr(c, "valid_till").compareTo(limit) > 0) continue;
                    Map<String, Object> e = s.find("employees", c.get("employee_id"));
                    if (e == null || "inactive".equals(e.get("status"))) continue;
                    if (!seeAllCerts && Vals.lng(c.get("employee_id"), -1) != me) continue;
                    certs.add(c);
                }
                certs.sort(Resource.byKeyDefault("valid_till", false));
                for (Map<String, Object> c : certs.subList(0, Math.min(6, certs.size()))) {
                    String validTill = Vals.getStr(c, "valid_till");
                    push(items, "cert", validTill.compareTo(date) < 0 ? "high" : "medium",
                            s.nameOf("employees", c.get("employee_id")) + ": " + Vals.getStr(c, "type"),
                            validTill.compareTo(date) < 0 ? "Expired " + ago(validTill, date) : "Expires " + inDays(validTill, date),
                            "/hr/employees/" + c.get("employee_id"));
                }
            }

            if (Auth.can(role, "amc", 'r')) {
                for (Map<String, Object> c : s.table("amc_contracts")) {
                    if (Vals.truthy(c.get("cancelled"))) continue;
                    if (inRange(Vals.getStr(c, "end_date"), date, TimeUtil.addDays(date, 60)) == null) continue;
                    push(items, "amc", "medium", "AMC ends " + inDays(Vals.getStr(c, "end_date"), date),
                            Vals.getStr(c, "contract_no") + " \u2014 " + Vals.getStr(c, "title"), "/amc?open=" + c.get("id"));
                }
            }

            if (Auth.can(role, "batches", 'u')) {
                long lots = count(s, "batches", b -> "pending".equals(b.get("qc_status")));
                if (lots > 0) push(items, "qc", "medium", lots + " production lot(s) awaiting QC", "Enter test results", "/production");
            }

            if (Auth.can(role, "products", 'u')) {
                int added = 0;
                for (Map<String, Object> p : s.table("products")) {
                    if (!Vals.truthy(p.get("active")) || Vals.num(p.get("reorder_level")) <= 0) continue;
                    Object available = Presenters.availableStock(s, p);
                    if (available == null || Vals.num(available) > Vals.num(p.get("reorder_level"))) continue;
                    push(items, "stock", "low", "Low stock: " + Vals.getStr(p, "name"),
                            numStr(available) + " left (reorder at " + numStr(p.get("reorder_level")) + ")", "/products?low=1");
                    if (++added == 5) break;
                }
            }

            Map<String, Integer> rank = Map.of("high", 0, "medium", 1, "low", 2);
            items.sort(Comparator.comparingInt(item -> rank.getOrDefault(Vals.getStr(item, "severity"), 1)));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("items", items);
            return MiniHttp.Reply.ok(out);
        });

        r.getAuth("/search", ctx -> {
            Store s = ctx.store;
            String q = ctx.q("q", "").trim();
            Map<String, Object> out = new LinkedHashMap<>();
            if (q.length() < 2) {
                out.put("groups", List.of());
                return MiniHttp.Reply.ok(out);
            }
            String needle = q.toLowerCase();
            List<Map<String, Object>> groups = new ArrayList<>();
            addSearchGroup(groups, ctx, "accounts", "Customers", s.table("accounts"),
                    row -> containsAny(row, needle, "name", "city", "gstin"),
                    row -> searchItem(row.get("id"), Vals.str(row.get("name")), Vals.str(row.get("type")), "/accounts/" + row.get("id")));
            addSearchGroup(groups, ctx, "contacts", "Contacts", s.table("contacts"),
                    row -> containsAny(row, needle, "name", "email", "phone"),
                    row -> searchItem(row.get("id"), Vals.str(row.get("name")), s.nameOf("accounts", row.get("account_id")), "/accounts/" + row.get("account_id")));
            addSearchGroup(groups, ctx, "leads", "Leads", s.table("leads"),
                    row -> containsAny(row, needle, "company_name", "contact_name", "lead_no"),
                    row -> searchItem(row.get("id"),
                            Vals.str(row.get("company_name")) != null ? Vals.str(row.get("company_name")) : Vals.str(row.get("contact_name")),
                            Vals.str(row.get("lead_no")), "/leads?open=" + row.get("id")));
            addSearchGroup(groups, ctx, "opportunities", "Deals", s.table("opportunities"),
                    row -> containsAny(row, needle, "title", "opp_no"),
                    row -> searchItem(row.get("id"), Vals.str(row.get("title")), Vals.str(row.get("opp_no")), "/pipeline?open=" + row.get("id")));
            addSearchGroup(groups, ctx, "tenders", "Tenders", s.table("tenders"),
                    row -> containsAny(row, needle, "title", "tender_no"),
                    row -> searchItem(row.get("id"), Vals.str(row.get("title")), Vals.str(row.get("tender_no")), "/tenders?open=" + row.get("id")));
            addSearchGroup(groups, ctx, "quotations", "Quotations", s.table("quotations"),
                    row -> containsAny(row, needle, "quote_no", "subject"),
                    row -> searchItem(row.get("id"), Vals.str(row.get("quote_no")), s.nameOf("accounts", row.get("account_id")), "/quotations/" + row.get("id")));
            addSearchGroup(groups, ctx, "orders", "Orders", s.table("orders"),
                    row -> containsAny(row, needle, "order_no", "po_number"),
                    row -> searchItem(row.get("id"), Vals.str(row.get("order_no")), s.nameOf("accounts", row.get("account_id")), "/orders/" + row.get("id")));
            addSearchGroup(groups, ctx, "products", "Products", s.table("products"),
                    row -> containsAny(row, needle, "name", "sku"),
                    row -> searchItem(row.get("id"), Vals.str(row.get("name")), Vals.str(row.get("sku")), "/products?open=" + row.get("id")));
            addSearchGroup(groups, ctx, "tickets", "Service jobs", s.table("tickets"),
                    row -> containsAny(row, needle, "title", "ticket_no"),
                    row -> searchItem(row.get("id"), Vals.str(row.get("title")), Vals.str(row.get("ticket_no")), "/service?open=" + row.get("id")));
            addSearchGroup(groups, ctx, "welds", "Welds", s.table("welds"),
                    row -> containsAny(row, needle, "weld_no", "km_post"),
                    row -> {
                        String title = Vals.str(row.get("weld_no"));
                        String sub = Vals.str(row.get("project")) != null ? Vals.str(row.get("project")) : Vals.str(row.get("section"));
                        return searchItem(row.get("id"), title, sub,
                                "/welds?q=" + URLEncoder.encode(title == null ? "" : title, StandardCharsets.UTF_8).replace("+", "%20"));
                    });
            addSearchGroup(groups, ctx, "employees", "People", s.table("employees"),
                    row -> containsAny(row, needle, "name", "emp_code"),
                    row -> searchItem(row.get("id"), Vals.str(row.get("name")), Vals.str(row.get("designation")), "/hr/employees/" + row.get("id")));
            out.put("groups", groups);
            return MiniHttp.Reply.ok(out);
        });

        /* ---------------- reports ---------------- */
        r.get("/reports", "reports", 'r', ctx -> {
            Store s = ctx.store;
            String fyParam = ctx.q("fy");
            String fy = (fyParam != null && fyParam.matches("\\d{4}-\\d{2}")) ? fyParam : TimeUtil.financialYear(TimeUtil.today());
            TimeUtil.FyRange range = TimeUtil.fyRange(fy);
            Map<Long, Double> values = orderValues(s);
            String today = TimeUtil.today();

            List<Map<String, Object>> receivables = new ArrayList<>();
            for (Map<String, Object> o : s.table("orders")) {
                if ("cancelled".equals(o.get("status"))) continue;
                double balance = Vals.num(o.get("total")) - Vals.num(o.get("amount_received"));
                if (balance <= 0.5) continue;
                String since = Vals.str(o.get("dispatched_on")) != null ? Vals.getStr(o, "dispatched_on") : Vals.getStr(o, "order_date");
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", o.get("id"));
                m.put("order_no", o.get("order_no"));
                m.put("account_name", s.nameOf("accounts", o.get("account_id")));
                m.put("balance", Gst.round2(balance * Vals.num(o.get("exchange_rate"), 1)));
                m.put("since", since);
                m.put("days", TimeUtil.daysBetween(since, today));
                receivables.add(m);
            }
            java.util.function.BiFunction<Integer, Integer, Double> bucket = (lo, hi) -> {
                double sum = 0;
                for (Map<String, Object> rec : receivables) {
                    int d = (int) Vals.num(rec.get("days"));
                    if (d >= lo && d <= hi) sum += Vals.num(rec.get("balance"));
                }
                return Gst.round2(sum);
            };

            long tTotal = 0, tWon = 0, tLost = 0;
            double wonValue = 0;
            for (Map<String, Object> t : s.table("tenders")) {
                if (inRange(Vals.getStr(t, "due_date"), range.start(), range.end()) == null) continue;
                tTotal++;
                if ("awarded".equals(t.get("status"))) {
                    tWon++;
                    wonValue += Vals.num(t.get("bid_value")) != 0 ? Vals.num(t.get("bid_value")) : Vals.num(t.get("estimated_value"));
                }
                if ("lost".equals(t.get("status"))) tLost++;
            }
            Map<String, Object> tenderStats = new LinkedHashMap<>();
            tenderStats.put("total", tTotal);
            tenderStats.put("won", tWon);
            tenderStats.put("lost", tLost);
            tenderStats.put("won_value", Presenters.numOut(Gst.round2(wonValue)));
            tenderStats.put("winRate", (tWon + tLost) > 0 ? Gst.round2(tWon * 100.0 / (tWon + tLost)) : null);

            Map<String, double[]> monthlyAgg = new LinkedHashMap<>();
            for (Map<String, Object> o : s.table("orders")) {
                if ("cancelled".equals(o.get("status"))) continue;
                String od = Vals.getStr(o, "order_date");
                if (inRange(od, range.start(), range.end()) == null) continue;
                String month = od.substring(0, 7);
                double[] agg = monthlyAgg.computeIfAbsent(month, k -> new double[2]);
                agg[0] += values.getOrDefault(Vals.lng(o.get("id"), -1), 0.0);
                agg[1] += 1;
            }
            List<Map<String, Object>> monthly = new ArrayList<>();
            monthlyAgg.entrySet().stream().sorted(Map.Entry.comparingByKey()).forEach(e -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("month", e.getKey());
                m.put("value", (long) Math.round(e.getValue()[0]));
                m.put("orders", (long) e.getValue()[1]);
                monthly.add(m);
            });

            Map<Long, double[]> accountAgg = new LinkedHashMap<>();
            for (Map<String, Object> o : s.table("orders")) {
                if ("cancelled".equals(o.get("status"))) continue;
                if (inRange(Vals.getStr(o, "order_date"), range.start(), range.end()) == null) continue;
                Long aid = Vals.lngObj(o.get("account_id"));
                if (aid == null) continue;
                double[] agg = accountAgg.computeIfAbsent(aid, k -> new double[2]);
                agg[0] += values.getOrDefault(Vals.lng(o.get("id"), -1), 0.0);
                agg[1] += 1;
            }
            List<Map<String, Object>> topAccounts = new ArrayList<>();
            accountAgg.forEach((aid, agg) -> {
                Map<String, Object> acc = s.find("accounts", aid);
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", aid);
                m.put("name", acc == null ? null : acc.get("name"));
                m.put("type", acc == null ? null : acc.get("type"));
                m.put("value", (long) Math.round(agg[0]));
                m.put("orders", (long) agg[1]);
                topAccounts.add(m);
            });
            topAccounts.sort((a, b) -> Long.compare(Vals.lng(b.get("value"), 0), Vals.lng(a.get("value"), 0)));
            while (topAccounts.size() > 8) topAccounts.remove(topAccounts.size() - 1);

            Map<String, long[]> sourceAgg = new LinkedHashMap<>();
            for (Map<String, Object> l : s.table("leads")) {
                long[] agg = sourceAgg.computeIfAbsent(Vals.getStr(l, "source"), k -> new long[2]);
                agg[0]++;
                if ("converted".equals(l.get("status"))) agg[1]++;
            }
            List<Map<String, Object>> leadSources = new ArrayList<>();
            sourceAgg.forEach((src, agg) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("source", src);
                m.put("leads", agg[0]);
                m.put("converted", agg[1]);
                m.put("conversion", agg[0] > 0 ? Gst.round2(100.0 * agg[1] / agg[0] * 10) / 10 : 0);
                leadSources.add(m);
            });
            leadSources.sort((a, b) -> Long.compare(Vals.lng(b.get("leads"), 0), Vals.lng(a.get("leads"), 0)));

            Map<String, long[]> lostAgg = new LinkedHashMap<>();
            Map<String, Double> lostValue = new LinkedHashMap<>();
            for (Map<String, Object> o : s.table("opportunities")) {
                if (!"lost".equals(o.get("stage")) || Vals.str(o.get("lost_reason")) == null) continue;
                String reason = Vals.getStr(o, "lost_reason");
                lostAgg.computeIfAbsent(reason, k -> new long[1])[0]++;
                lostValue.merge(reason, Vals.num(o.get("value")), Double::sum);
            }
            List<Map<String, Object>> lostReasons = new ArrayList<>();
            lostAgg.forEach((reason, agg) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("reason", reason);
                m.put("count", agg[0]);
                m.put("value", Presenters.numOut(lostValue.getOrDefault(reason, 0.0)));
                lostReasons.add(m);
            });
            lostReasons.sort((a, b) -> Double.compare(Vals.num(b.get("value")), Vals.num(a.get("value"))));

            receivables.sort((a, b) -> Integer.compare((int) Vals.num(b.get("days")), (int) Vals.num(a.get("days"))));
            Map<String, Object> receivablesOut = new LinkedHashMap<>();
            List<Map<String, Object>> buckets = new ArrayList<>();
            buckets.add(bucketItem("0\u201330 days", bucket.apply(0, 30)));
            buckets.add(bucketItem("31\u201360 days", bucket.apply(31, 60)));
            buckets.add(bucketItem("61\u201390 days", bucket.apply(61, 90)));
            buckets.add(bucketItem("90+ days", bucket.apply(91, 100000)));
            receivablesOut.put("buckets", buckets);
            receivablesOut.put("items", receivables.subList(0, Math.min(25, receivables.size())));

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("fy", fy);
            out.put("monthly", monthly);
            out.put("categories", trimKey(salesByCategory(s, range.start(), range.end()), "category"));
            out.put("segments", trimKey(salesBySegment(s, values, range.start(), range.end()), "segment"));
            out.put("topAccounts", topAccounts);
            out.put("salespeople", Performance.salesPerformance(s, fy));
            out.put("tenders", tenderStats);
            out.put("leadSources", leadSources);
            out.put("lostReasons", lostReasons);
            out.put("receivables", receivablesOut);
            return MiniHttp.Reply.ok(out);
        });

        /* ---------------- CSV exports ---------------- */
        r.getAuth("/exports/:entity", ctx -> {
            Store s = ctx.store;
            String rawEntity = ctx.param("entity");
            if (rawEntity == null || !rawEntity.endsWith(".csv")) throw HttpError.notFound("Export");
            String entity = rawEntity.substring(0, rawEntity.length() - 4);
            ExportSpec spec = exportSpec(entity);
            if (spec == null) throw HttpError.notFound("Export");
            if (!may(ctx, spec.module())) throw HttpError.forbidden();
            return Csv.reply(entity + "-" + TimeUtil.today() + ".csv", spec.rows(s), spec.columns());
        });
    }

    private record ExportSpec(String module, List<String[]> columns, java.util.function.Function<Store, List<Map<String, Object>>> rowsFn) {
        List<Map<String, Object>> rows(Store s) { return rowsFn.apply(s); }
    }

    private static ExportSpec exportSpec(String entity) {
        return switch (entity) {
            case "accounts" -> new ExportSpec("accounts", List.of(
                    col("name", "Customer"), col("type", "Type"), col("zone", "Zone"), col("gstin", "GSTIN"),
                    col("vendor_code", "Vendor Code"), col("city", "City"), col("state", "State"),
                    col("country", "Country"), col("phone", "Phone"), col("email", "Email"), col("owner", "Owner")),
                    s -> {
                        List<Map<String, Object>> rows = new ArrayList<>();
                        for (Map<String, Object> raw : s.table("accounts")) {
                            Map<String, Object> r = Presenters.account(s, raw);
                            r.put("owner", r.get("owner_name"));
                            rows.add(r);
                        }
                        rows.sort(Comparator.comparing(m -> Vals.str(m.get("name"), "")));
                        return rows;
                    });
            case "leads" -> new ExportSpec("leads", List.of(
                    col("lead_no", "Lead No"), col("created_at", "Created"), col("source", "Source"),
                    col("company_type", "Type"), col("company_name", "Company"), col("contact_name", "Contact"),
                    col("email", "Email"), col("phone", "Phone"), col("city", "City"), col("status", "Status"),
                    col("score", "Score"), col("owner", "Owner"), col("message", "Message")),
                    s -> {
                        List<Map<String, Object>> rows = new ArrayList<>();
                        for (Map<String, Object> raw : s.table("leads")) {
                            Map<String, Object> r = Presenters.lead(s, raw);
                            r.put("owner", r.get("owner_name"));
                            rows.add(r);
                        }
                        rows.sort(Resource.idDesc());
                        return rows;
                    });
            case "opportunities" -> new ExportSpec("opportunities", List.of(
                    col("opp_no", "Deal No"), col("title", "Title"), col("account", "Customer"),
                    col("category", "Category"), col("value", "Value"), col("stage", "Stage"),
                    col("probability", "Probability %"), col("expected_close", "Expected Close"),
                    col("owner", "Owner"), col("lost_reason", "Lost Reason")),
                    s -> {
                        List<Map<String, Object>> rows = new ArrayList<>();
                        for (Map<String, Object> raw : s.table("opportunities")) {
                            Map<String, Object> r = Presenters.opportunity(s, raw);
                            r.put("account", r.get("account_name"));
                            r.put("owner", r.get("owner_name"));
                            rows.add(r);
                        }
                        rows.sort(Resource.idDesc());
                        return rows;
                    });
            case "tenders" -> new ExportSpec("tenders", List.of(
                    col("tender_no", "Tender No"), col("title", "Title"), col("authority", "Authority"),
                    col("portal", "Portal"), col("due_date", "Due Date"), col("estimated_value", "Estimated Value"),
                    col("bid_value", "Our Bid"), col("emd_amount", "EMD"), col("emd_status", "EMD Status"),
                    col("status", "Status"), col("rank", "Rank"), col("owner", "Owner")),
                    s -> {
                        List<Map<String, Object>> rows = new ArrayList<>();
                        for (Map<String, Object> raw : s.table("tenders")) {
                            Map<String, Object> r = Presenters.tender(s, raw);
                            r.put("owner", r.get("owner_name"));
                            rows.add(r);
                        }
                        rows.sort(Resource.byKeyDefault("due_date", true));
                        return rows;
                    });
            case "quotations" -> new ExportSpec("quotations", List.of(
                    col("quote_no", "Quote No"), col("quote_date", "Date"), col("account", "Customer"),
                    col("status", "Status"), col("currency", "Currency"), col("taxable", "Taxable"),
                    col("cgst", "CGST"), col("sgst", "SGST"), col("igst", "IGST"), col("total", "Total")),
                    s -> {
                        List<Map<String, Object>> rows = new ArrayList<>();
                        for (Map<String, Object> raw : s.table("quotations")) {
                            Map<String, Object> r = Presenters.quotation(s, raw);
                            r.put("account", r.get("account_name"));
                            rows.add(r);
                        }
                        rows.sort(Resource.idDesc());
                        return rows;
                    });
            case "orders" -> new ExportSpec("orders", List.of(
                    col("order_no", "Order No"), col("order_date", "Date"), col("account", "Customer"),
                    col("po_number", "PO Number"), col("status", "Status"), col("inspection_agency", "Inspection"),
                    col("inspection_cert_no", "IC No"), col("lr_no", "LR No"), col("eway_bill_no", "E-Way Bill"),
                    col("currency", "Currency"), col("total", "Total"), col("amount_received", "Received"),
                    col("balance", "Balance")),
                    s -> {
                        List<Map<String, Object>> rows = new ArrayList<>();
                        for (Map<String, Object> raw : s.table("orders")) {
                            Map<String, Object> r = Presenters.order(s, raw);
                            r.put("account", r.get("account_name"));
                            rows.add(r);
                        }
                        rows.sort(Resource.idDesc());
                        return rows;
                    });
            case "welds" -> new ExportSpec("welds", List.of(
                    col("weld_no", "Weld No"), col("welded_on", "Date"), col("account", "Customer"),
                    col("project", "Project"), col("section", "Section"), col("km_post", "KM"),
                    col("line", "Line"), col("rail_section", "Rail"), col("rail_grade", "Grade"),
                    col("batch_no", "Portion Lot"), col("welder", "Welder"), col("usfd_status", "USFD"),
                    col("usfd_tested_on", "Tested On"), col("tester", "Tested By"), col("warranty_till", "Warranty Till")),
                    s -> {
                        List<Map<String, Object>> rows = new ArrayList<>();
                        for (Map<String, Object> raw : s.table("welds")) {
                            Map<String, Object> r = Presenters.weld(s, raw);
                            r.put("account", r.get("account_name"));
                            r.put("welder", r.get("welder_name"));
                            r.put("tester", r.get("tester_name"));
                            rows.add(r);
                        }
                        rows.sort(Resource.byKeyDefault("welded_on", true));
                        return rows;
                    });
            default -> null;
        };
    }

    private static String[] col(String key, String header) { return new String[]{key, header}; }

    private static Map<String, Object> bucketItem(String label, Double value) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("label", label);
        m.put("value", value != null && value == Math.rint(value) ? (long) Math.round(value) : value);
        return m;
    }

    private static boolean containsAny(Map<String, Object> row, String needle, String... fields) {
        for (String f : fields) {
            Object v = row.get(f);
            if (v != null && String.valueOf(v).toLowerCase().contains(needle)) return true;
        }
        return false;
    }

    private interface RowMapper {
        Map<String, Object> map(Map<String, Object> row);
    }

    private static void addSearchGroup(List<Map<String, Object>> groups, MiniHttp.Ctx ctx, String module, String label,
                                       List<Map<String, Object>> rows, Predicate<Map<String, Object>> pred, RowMapper mapper) {
        if (!may(ctx, module)) return;
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            if (items.size() == 5) break;
            if (!pred.test(row)) continue;
            items.add(mapper.map(row));
        }
        if (!items.isEmpty()) {
            Map<String, Object> g = new LinkedHashMap<>();
            g.put("label", label);
            g.put("items", items);
            groups.add(g);
        }
    }

    private static Map<String, Object> searchItem(Object id, String title, String sub, String link) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("title", title);
        m.put("sub", sub);
        m.put("link", link);
        return m;
    }

    private static Map<String, Object> subset(Map<String, Object> row, String... fields) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (String f : fields) m.put(f, row.get(f));
        return m;
    }

    private static void push(List<Map<String, Object>> items, String type, String severity, String title, String detail, String link) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", type);
        m.put("severity", severity);
        m.put("title", title);
        m.put("detail", detail);
        m.put("link", link);
        items.add(m);
    }

    private static String ago(String d, String today) {
        int n = TimeUtil.daysBetween(d, today);
        return n == 0 ? "today" : n == 1 ? "yesterday" : n + " days ago";
    }

    private static String inDays(String d, String today) {
        if (d == null) return "";
        int n = TimeUtil.daysBetween(today, d);
        return n < 0 ? (-n) + " days ago" : n == 0 ? "today" : n == 1 ? "tomorrow" : "in " + n + " days";
    }
}
