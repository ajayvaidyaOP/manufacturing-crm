package com.crm.server;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** HR: employees, certifications, leave, attendance, expense claims and incentives. */
public final class HrRoutes {
    private HrRoutes() {}

    private static long me(MiniHttp.Ctx ctx) {
        if (ctx.user.employeeId() == null) {
            throw HttpError.badRequest("Your login is not linked to an employee record. Ask HR to link it.");
        }
        return ctx.user.employeeId();
    }

    /** Target / incentive figures are hidden unless the viewer may see incentives or it is their own record. */
    private static Map<String, Object> visibleEmployee(MiniHttp.Ctx ctx, Map<String, Object> presented) {
        long id = Vals.lng(presented.get("id"), -1);
        if (Auth.can(ctx.user.role(), "incentives", 'r') || Objects.equals(id, ctx.user.employeeId())) {
            return presented;
        }
        Map<String, Object> rest = new LinkedHashMap<>(presented);
        rest.remove("annual_target");
        rest.remove("incentive_percent");
        return rest;
    }

    private static Map<String, Object> mustFindPresented(Store s, MiniHttp.Ctx ctx, String table, long id,
                                                         Resource.Presenter presenter, String entity) {
        Map<String, Object> raw = s.find(table, id);
        if (raw == null) throw HttpError.notFound(entity);
        return presenter.present(s, ctx, raw);
    }

    private static void assertCanDecide(MiniHttp.Ctx ctx, Map<String, Object> presentedRow) {
        if (Objects.equals(Vals.lngObj(presentedRow.get("employee_id")), ctx.user.employeeId())
                && !"admin".equals(ctx.user.role())) {
            throw HttpError.forbidden("You cannot approve your own request");
        }
        if ("sales_manager".equals(ctx.user.role())
                && !Resource.valueEquals(presentedRow.get("manager_id"), ctx.user.employeeId())) {
            throw HttpError.forbidden("You can only decide requests from your own team");
        }
    }

    private static List<Map<String, Object>> subset(List<Map<String, Object>> rows, String... fields) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new LinkedHashMap<>();
            for (String f : fields) m.put(f, r.get(f));
            out.add(m);
        }
        return out;
    }

    public static void register(MiniHttp.Router r) {
        /* ---------------- employees ---------------- */
        r.getAuth("/employees/:id/overview", ctx -> {
            Store s = ctx.store;
            long id = "me".equals(ctx.param("id")) ? me(ctx) : ctx.idParam();
            if (!Objects.equals(id, ctx.user.employeeId()) && !Auth.can(ctx.user.role(), "employees", 'r')) {
                throw HttpError.forbidden();
            }
            Map<String, Object> raw = s.find("employees", id);
            if (raw == null) throw HttpError.notFound("Employee");
            String date = TimeUtil.today();
            boolean canSeeMoney = Auth.can(ctx.user.role(), "incentives", 'r') || Objects.equals(id, ctx.user.employeeId());

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("employee", visibleEmployee(ctx, Presenters.employee(s, raw)));
            Map<String, Object> onLeave = HrLib.leaveOn(s, id, date);
            out.put("on_leave", onLeave == null ? null : Presenters.copy(onLeave));

            List<Map<String, Object>> certs = s.where("certifications", c -> Vals.lng(c.get("employee_id"), -1) == id);
            certs.sort(Resource.byKeyDefault("valid_till", false));
            List<Map<String, Object>> certOut = new ArrayList<>();
            for (Map<String, Object> c : certs) certOut.add(Presenters.certification(s, c));
            out.put("certifications", certOut);

            List<Map<String, Object>> leaves = s.where("leaves", l -> Vals.lng(l.get("employee_id"), -1) == id);
            leaves.sort(Resource.byKeyDefault("from_date", true));
            List<Map<String, Object>> leaveOut = new ArrayList<>();
            for (Map<String, Object> l : leaves.subList(0, Math.min(10, leaves.size()))) leaveOut.add(Presenters.copy(l));
            out.put("leaves", leaveOut);

            String since = TimeUtil.addDays(date, -30);
            List<Map<String, Object>> att = s.where("attendance", a -> Vals.lng(a.get("employee_id"), -1) == id
                    && Vals.getStr(a, "date") != null && Vals.getStr(a, "date").compareTo(since) >= 0);
            att.sort(Resource.byKeyDefault("date", true));
            List<Map<String, Object>> attOut = new ArrayList<>();
            for (Map<String, Object> a : att) attOut.add(Presenters.copy(a));
            out.put("attendance", attOut);

            Map<String, Object> workload = new LinkedHashMap<>();
            workload.put("open_leads", s.countWhere("leads", l -> Vals.lng(l.get("owner_id"), -1) == id
                    && List.of("new", "contacted", "qualified").contains(Vals.getStr(l, "status"))));
            workload.put("open_deals", s.countWhere("opportunities", o -> Vals.lng(o.get("owner_id"), -1) == id
                    && !"won".equals(o.get("stage")) && !"lost".equals(o.get("stage"))));
            double pipeline = 0;
            for (Map<String, Object> o : s.table("opportunities")) {
                if (Vals.lng(o.get("owner_id"), -1) == id && !"won".equals(o.get("stage")) && !"lost".equals(o.get("stage"))) {
                    pipeline += Vals.num(o.get("value"));
                }
            }
            workload.put("pipeline", Presenters.numOut(pipeline));
            workload.put("open_tenders", s.countWhere("tenders", t -> Vals.lng(t.get("owner_id"), -1) == id
                    && List.of("identified", "preparing").contains(Vals.getStr(t, "status"))));
            workload.put("open_jobs", s.countWhere("tickets", t -> Vals.lng(t.get("assigned_to"), -1) == id
                    && !"resolved".equals(t.get("status")) && !"closed".equals(t.get("status"))));
            workload.put("overdue", s.countWhere("activities", a -> Vals.lng(a.get("owner_id"), -1) == id
                    && "planned".equals(a.get("status")) && Vals.getStr(a, "due_date") != null
                    && Vals.getStr(a, "due_date").compareTo(date) < 0));
            workload.put("welds", s.countWhere("welds", w -> Vals.lng(w.get("welder_id"), -1) == id));
            workload.put("weld_defects", s.countWhere("welds", w -> Vals.lng(w.get("welder_id"), -1) == id
                    && "defective".equals(w.get("usfd_status"))));
            out.put("workload", workload);

            List<Map<String, Object>> jobs = s.where("tickets", t -> Vals.lng(t.get("assigned_to"), -1) == id
                    && !"resolved".equals(t.get("status")) && !"closed".equals(t.get("status")));
            jobs.sort(Resource.byKeyDefault("scheduled_date", false));
            List<Map<String, Object>> jobOut = new ArrayList<>();
            for (Map<String, Object> j : jobs) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", j.get("id"));
                m.put("ticket_no", j.get("ticket_no"));
                m.put("title", j.get("title"));
                m.put("scheduled_date", j.get("scheduled_date"));
                m.put("status", j.get("status"));
                m.put("priority", j.get("priority"));
                m.put("account_name", s.nameOf("accounts", j.get("account_id")));
                jobOut.add(m);
            }
            out.put("jobs", jobOut);

            Map<String, Object> performance = null;
            if (canSeeMoney) {
                for (Map<String, Object> p : Performance.salesPerformance(s)) {
                    if (Vals.lng(p.get("employee_id"), -1) == id) { performance = p; break; }
                }
            }
            out.put("performance", performance);

            List<Map<String, Object>> expenses = new ArrayList<>();
            if (canSeeMoney) {
                List<Map<String, Object>> mine = s.where("expenses", e -> Vals.lng(e.get("employee_id"), -1) == id);
                mine.sort(Resource.byKeyDefault("spent_on", true));
                for (Map<String, Object> e : mine.subList(0, Math.min(10, mine.size()))) expenses.add(Presenters.copy(e));
            }
            out.put("expenses", expenses);
            return MiniHttp.Reply.ok(out);
        });

        Resource.Cfg employeeCfg = new Resource.Cfg();
        employeeCfg.module = "employees";
        employeeCfg.table = "employees";
        employeeCfg.entity = "employee";
        employeeCfg.createSpec = Validate.spec(
                "emp_code", Validate.F.reqText(20),
                "name", Validate.F.reqText(150),
                "designation", Validate.F.text(150),
                "department", Validate.F.reqOneOf(Constants.DEPARTMENTS),
                "email", Validate.F.email(),
                "phone", Validate.F.phone(),
                "location", Validate.F.text(150),
                "manager_id", Validate.F.id(),
                "date_of_joining", Validate.F.date(),
                "status", Validate.F.optOneOf(Constants.EMPLOYEE_STATUSES),
                "annual_target", Validate.F.optNum(0),
                "incentive_percent", Validate.F.optNum(0, 100));
        employeeCfg.presenter = (s, ctx, raw) -> visibleEmployee(ctx, Presenters.employee(s, raw));
        employeeCfg.searchKeys = List.of("name", "emp_code", "designation", "email", "phone");
        employeeCfg.filters.put("department", Resource.eq("department"));
        employeeCfg.filters.put("status", Resource.eq("status"));
        employeeCfg.sorts = Map.of("name", "name", "code", "emp_code", "department", "department", "joined", "date_of_joining");
        employeeCfg.defaultSort = Resource.byKeyDefault("emp_code", false);
        employeeCfg.title = row -> row.get("emp_code") + " " + row.get("name");
        employeeCfg.beforeUpdate = (s, ctx, data, existing) -> {
            if (data.get("manager_id") != null && Resource.valueEquals(data.get("manager_id"), existing.get("id"))) {
                throw HttpError.badRequest("Someone cannot report to themselves", Map.of("manager_id", "Invalid"));
            }
            return data;
        };
        employeeCfg.afterUpdate = (s, ctx, presented, existing) -> {
            if ("inactive".equals(presented.get("status")) && !"inactive".equals(existing.get("status"))) {
                Map<String, Object> user = s.firstWhere("users", u -> Vals.lngObj(u.get("employee_id")) != null
                        && Vals.lngObj(u.get("employee_id")).equals(Vals.lngObj(presented.get("id"))));
                if (user != null && Vals.lng(user.get("id"), -1) != ctx.user.id()) {
                    Map<String, Object> patch = new LinkedHashMap<>();
                    patch.put("active", 0L);
                    s.update("users", Vals.lng(user.get("id"), -1), patch);
                    Auth.destroyUserSessions(s, Vals.lng(user.get("id"), -1));
                    Records.audit(s, ctx.user, "update", "user", Vals.lng(user.get("id"), -1),
                            "Login disabled \u2014 " + Vals.getStr(presented, "name") + " marked inactive in HR");
                }
            }
        };
        new Resource(employeeCfg).register(r, "/employees");

        /* ---------------- certifications ---------------- */
        Resource.Cfg certCfg = new Resource.Cfg();
        certCfg.module = "certifications";
        certCfg.table = "certifications";
        certCfg.entity = "certification";
        certCfg.createSpec = Validate.spec(
                "employee_id", Validate.F.reqId(),
                "type", Validate.F.reqOneOf(Constants.CERT_TYPES),
                "certificate_no", Validate.F.text(100),
                "issued_by", Validate.F.text(150),
                "issued_on", Validate.F.date(),
                "valid_till", Validate.F.date(),
                "notes", Validate.F.text(1000));
        certCfg.presenter = (s, ctx, raw) -> Presenters.certification(s, raw);
        certCfg.searchKeys = List.of("employee_name", "certificate_no", "type");
        certCfg.filters.put("type", Resource.eq("type"));
        certCfg.filters.put("employee_id", Resource.eq("employee_id"));
        certCfg.filters.put("state", (value, presented, ctx) -> {
            String state = Vals.getStr(presented, "state");
            if ("expired".equals(value)) return "expired".equals(state);
            if ("expiring".equals(value)) return "expiring".equals(state);
            return "valid".equals(state);
        });
        certCfg.sorts = Map.of("valid", "valid_till", "employee", "employee_name");
        certCfg.defaultSort = Resource.byKeyDefault("valid_till", false);
        certCfg.title = row -> row.get("type") + " \u2014 " + row.get("employee_name");
        certCfg.beforeCreate = (s, ctx, data) -> {
            String issued = Vals.getStr(data, "issued_on"), validTill = Vals.getStr(data, "valid_till");
            if (issued != null && validTill != null && validTill.compareTo(issued) < 0) {
                throw HttpError.badRequest("Validity cannot end before the issue date", Map.of("valid_till", "Invalid"));
            }
            return data;
        };
        new Resource(certCfg).register(r, "/certifications");

        /* ---------------- leave ---------------- */
        LinkedHashMap<String, Validate.F> leaveSpec = Validate.spec(
                "employee_id", Validate.F.id(),
                "type", Validate.F.reqOneOf(Constants.LEAVE_TYPES),
                "from_date", Validate.F.reqDate(),
                "to_date", Validate.F.reqDate(),
                "reason", Validate.F.text(500));

        r.getAuth("/leaves", ctx -> {
            boolean seeAll = Auth.can(ctx.user.role(), "leaves", 'r');
            LinkedHashMap<String, Resource.FilterFn> filters = new LinkedHashMap<>();
            filters.put("status", Resource.eq("status"));
            filters.put("employee_id", Resource.eq("employee_id"));
            return MiniHttp.Reply.ok(Resource.page(ctx, "leaves",
                    (s, c, raw) -> Presenters.leave(s, raw),
                    List.of("employee_name", "reason"), filters,
                    Map.of("from", "from_date"),
                    Comparator.comparingInt((Map<String, Object> row) -> "pending".equals(row.get("status")) ? 0 : 1)
                            .thenComparing(Resource.byKeyDefault("from_date", true)),
                    null, seeAll ? null : row -> Resource.valueEquals(row.get("employee_id"), ctx.user.employeeId())));
        });

        r.postAuth("/leaves", ctx -> {
            Store s = ctx.store;
            Map<String, Object> input = Validate.validate(ctx.body(), leaveSpec, false);
            Long requestedFor = Vals.lngObj(input.get("employee_id"));
            boolean onBehalf = requestedFor != null && !Objects.equals(requestedFor, ctx.user.employeeId());
            if (onBehalf && !Auth.can(ctx.user.role(), "attendance", 'c')) {
                throw HttpError.forbidden("Only HR can apply leave for someone else");
            }
            long employeeId = requestedFor != null ? requestedFor : me(ctx);
            String from = Vals.getStr(input, "from_date"), to = Vals.getStr(input, "to_date");
            if (to != null && from != null && to.compareTo(from) < 0) {
                throw HttpError.badRequest("\"To\" date is before \"From\" date", Map.of("to_date", "Invalid"));
            }
            int days = TimeUtil.workingDays(from, to, s.weeklyOffDays());
            if (days == 0) throw HttpError.badRequest("Those dates are all weekly offs");
            if (days > 60) throw HttpError.badRequest("Leave longer than 60 working days needs HR to handle it separately");
            Map<String, Object> overlap = s.firstWhere("leaves", l -> Vals.lng(l.get("employee_id"), -1) == employeeId
                    && List.of("pending", "approved").contains(Vals.getStr(l, "status"))
                    && Vals.getStr(l, "from_date") != null && Vals.getStr(l, "from_date").compareTo(to) <= 0
                    && Vals.getStr(l, "to_date") != null && Vals.getStr(l, "to_date").compareTo(from) >= 0);
            if (overlap != null) {
                throw HttpError.conflict("Overlaps existing leave " + Vals.getStr(overlap, "from_date")
                        + " to " + Vals.getStr(overlap, "to_date"));
            }
            Map<String, Object> row = new LinkedHashMap<>(input);
            row.put("employee_id", employeeId);
            row.put("days", (long) days);
            Map<String, Object> inserted = s.insert("leaves", row);
            Records.audit(s, ctx.user, "create", "leave", Vals.lng(inserted.get("id"), -1),
                    input.get("type") + " " + from + " \u2192 " + to);
            return MiniHttp.Reply.created(Presenters.leave(s, s.find("leaves", Vals.lng(inserted.get("id"), -1))));
        });

        r.post("/leaves/:id/decide", "leaves", 'a', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> leave = mustFindPresented(s, ctx, "leaves", id,
                    (st, c, raw) -> Presenters.leave(st, raw), "Leave request");
            if (!"pending".equals(leave.get("status"))) {
                throw HttpError.conflict("This request is already " + Vals.getStr(leave, "status"));
            }
            assertCanDecide(ctx, leave);
            Map<String, Object> input = Validate.validate(ctx.body(),
                    Validate.spec("status", Validate.F.reqOneOf(List.of("approved", "rejected"))), false);
            String status = Vals.str(input.get("status"));
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("status", status);
            patch.put("decided_by", ctx.user.id());
            patch.put("decided_at", TimeUtil.nowIso());
            s.update("leaves", id, patch);
            Records.audit(s, ctx.user, "approved".equals(status) ? "approve" : "reject", "leave", id,
                    Vals.getStr(leave, "employee_name") + ": " + Vals.getStr(leave, "from_date")
                            + " \u2192 " + Vals.getStr(leave, "to_date"));

            Map<String, Object> conflicts = new LinkedHashMap<>();
            if ("approved".equals(status)) {
                long empId = Vals.lng(leave.get("employee_id"), -1);
                String from = Vals.getStr(leave, "from_date"), to = Vals.getStr(leave, "to_date");
                List<Map<String, Object>> jobs = s.where("tickets", t -> Vals.lng(t.get("assigned_to"), -1) == empId
                        && !"resolved".equals(t.get("status")) && !"closed".equals(t.get("status"))
                        && Vals.getStr(t, "scheduled_date") != null
                        && Vals.getStr(t, "scheduled_date").compareTo(from) >= 0
                        && Vals.getStr(t, "scheduled_date").compareTo(to) <= 0);
                List<Map<String, Object>> followUps = s.where("activities", a -> Vals.lng(a.get("owner_id"), -1) == empId
                        && "planned".equals(a.get("status"))
                        && Vals.getStr(a, "due_date") != null
                        && Vals.getStr(a, "due_date").compareTo(from) >= 0
                        && Vals.getStr(a, "due_date").compareTo(to) <= 0);
                conflicts.put("jobs", subset(jobs, "id", "ticket_no", "title", "scheduled_date"));
                conflicts.put("followUps", subset(followUps, "id", "subject", "due_date"));
            } else {
                conflicts.put("jobs", List.of());
                conflicts.put("followUps", List.of());
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("leave", Presenters.leave(s, s.find("leaves", id)));
            out.put("conflicts", conflicts);
            return MiniHttp.Reply.ok(out);
        });

        r.postAuth("/leaves/:id/cancel", ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> leave = mustFindPresented(s, ctx, "leaves", id,
                    (st, c, raw) -> Presenters.leave(st, raw), "Leave request");
            boolean own = Objects.equals(Vals.lngObj(leave.get("employee_id")), ctx.user.employeeId());
            boolean hr = Auth.can(ctx.user.role(), "attendance", 'c');
            if (!own && !hr) throw HttpError.forbidden();
            String status = Vals.getStr(leave, "status");
            if (!List.of("pending", "approved").contains(status)) {
                throw HttpError.conflict("This request is already " + status);
            }
            String from = Vals.getStr(leave, "from_date");
            if ("approved".equals(status) && from != null && from.compareTo(TimeUtil.today()) <= 0 && !hr) {
                throw HttpError.conflict("Ask HR to cancel leave that has started");
            }
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("status", "cancelled");
            s.update("leaves", id, patch);
            Records.audit(s, ctx.user, "cancel", "leave", id, Vals.getStr(leave, "employee_name"));
            return MiniHttp.Reply.ok(Presenters.leave(s, s.find("leaves", id)));
        });

        /* ---------------- attendance ---------------- */
        r.getAuth("/attendance/me", ctx -> {
            Store s = ctx.store;
            long employeeId = me(ctx);
            String date = TimeUtil.today();
            Map<String, Object> todayRow = s.firstWhere("attendance", a -> Vals.lng(a.get("employee_id"), -1) == employeeId
                    && date.equals(Vals.getStr(a, "date")));
            Map<String, Object> onLeave = HrLib.leaveOn(s, employeeId, date);
            List<Map<String, Object>> history = s.where("attendance", a -> Vals.lng(a.get("employee_id"), -1) == employeeId);
            history.sort(Resource.byKeyDefault("date", true));
            List<Map<String, Object>> histOut = new ArrayList<>();
            for (Map<String, Object> a : history.subList(0, Math.min(14, history.size()))) histOut.add(Presenters.copy(a));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("date", date);
            out.put("today", todayRow == null ? null : Presenters.copy(todayRow));
            out.put("on_leave", onLeave == null ? null : Presenters.copy(onLeave));
            out.put("history", histOut);
            return MiniHttp.Reply.ok(out);
        });

        r.get("/attendance", "attendance", 'r', ctx -> {
            Store s = ctx.store;
            String date = ctx.q("date", TimeUtil.today());
            List<Map<String, Object>> employees = s.where("employees", e -> !"inactive".equals(e.get("status")));
            employees.sort(Comparator.comparing((Map<String, Object> e) -> Vals.str(e.get("department"), ""))
                    .thenComparing(e -> Vals.str(e.get("name"), "")));
            List<Map<String, Object>> items = new ArrayList<>();
            for (Map<String, Object> e : employees) {
                long eid = Vals.lng(e.get("id"), -1);
                Map<String, Object> att = s.firstWhere("attendance", a -> Vals.lng(a.get("employee_id"), -1) == eid
                        && date.equals(Vals.getStr(a, "date")));
                Map<String, Object> leave = HrLib.leaveOn(s, eid, date);
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("employee_id", e.get("id"));
                m.put("emp_code", e.get("emp_code"));
                m.put("name", e.get("name"));
                m.put("department", e.get("department"));
                m.put("designation", e.get("designation"));
                m.put("status", att == null ? null : att.get("status"));
                m.put("check_in", att == null ? null : att.get("check_in"));
                m.put("check_out", att == null ? null : att.get("check_out"));
                m.put("location", att == null ? null : att.get("location"));
                m.put("leave_type", leave == null ? null : leave.get("type"));
                items.add(m);
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("date", date);
            out.put("items", items);
            return MiniHttp.Reply.ok(out);
        });

        r.postAuth("/attendance/check-in", ctx -> {
            Store s = ctx.store;
            long employeeId = me(ctx);
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                    "status", Validate.F.optOneOf(List.of("present", "site_duty", "wfh")),
                    "location", Validate.F.text(200)), false);
            String date = TimeUtil.today();
            if (HrLib.leaveOn(s, employeeId, date) != null) throw HttpError.conflict("You're on approved leave today");
            Map<String, Object> existing = s.firstWhere("attendance", a -> Vals.lng(a.get("employee_id"), -1) == employeeId
                    && date.equals(Vals.getStr(a, "date")));
            if (existing != null && Vals.str(existing.get("check_in")) != null) {
                throw HttpError.conflict("Already checked in at " + Vals.getStr(existing, "check_in"));
            }
            Map<String, Object> record = new LinkedHashMap<>();
            record.put("status", Vals.str(input.get("status"), "present"));
            record.put("check_in", TimeUtil.clockTime());
            record.put("location", input.get("location"));
            Map<String, Object> row;
            if (existing != null) {
                s.update("attendance", Vals.lng(existing.get("id"), -1), record, false);
                row = s.find("attendance", Vals.lng(existing.get("id"), -1));
            } else {
                Map<String, Object> data = new LinkedHashMap<>(record);
                data.put("employee_id", employeeId);
                data.put("date", date);
                row = s.insert("attendance", data);
            }
            return MiniHttp.Reply.created(Presenters.copy(row));
        });

        r.postAuth("/attendance/check-out", ctx -> {
            Store s = ctx.store;
            long employeeId = me(ctx);
            Map<String, Object> row = s.firstWhere("attendance", a -> Vals.lng(a.get("employee_id"), -1) == employeeId
                    && TimeUtil.today().equals(Vals.getStr(a, "date")));
            if (row == null || Vals.str(row.get("check_in")) == null) throw HttpError.conflict("Check in first");
            if (Vals.str(row.get("check_out")) != null) {
                throw HttpError.conflict("Already checked out at " + Vals.getStr(row, "check_out"));
            }
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("check_out", TimeUtil.clockTime());
            s.update("attendance", Vals.lng(row.get("id"), -1), patch, false);
            return MiniHttp.Reply.ok(Presenters.copy(s.find("attendance", Vals.lng(row.get("id"), -1))));
        });

        r.put("/attendance", "attendance", 'u', ctx -> {
            Store s = ctx.store;
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                    "employee_id", Validate.F.reqId(),
                    "date", Validate.F.reqDate(),
                    "status", Validate.F.reqOneOf(List.of("present", "site_duty", "wfh", "half_day", "absent")),
                    "check_in", Validate.F.text(5),
                    "check_out", Validate.F.text(5),
                    "location", Validate.F.text(200)), false);
            long empId = Vals.lng(input.get("employee_id"), -1);
            String date = Vals.getStr(input, "date");
            Map<String, Object> existing = s.firstWhere("attendance", a -> Vals.lng(a.get("employee_id"), -1) == empId
                    && date.equals(Vals.getStr(a, "date")));
            Map<String, Object> row;
            if (existing != null) {
                s.update("attendance", Vals.lng(existing.get("id"), -1), input, false);
                row = s.find("attendance", Vals.lng(existing.get("id"), -1));
            } else {
                row = s.insert("attendance", input);
            }
            Records.audit(s, ctx.user, "update", "attendance", empId, date + ": " + input.get("status"));
            return MiniHttp.Reply.ok(Presenters.copy(row));
        });

        /* ---------------- expense claims ---------------- */
        r.getAuth("/expenses", ctx -> {
            boolean seeAll = Auth.can(ctx.user.role(), "expenses", 'r');
            LinkedHashMap<String, Resource.FilterFn> filters = new LinkedHashMap<>();
            filters.put("status", Resource.eq("status"));
            filters.put("employee_id", Resource.eq("employee_id"));
            filters.put("category", Resource.eq("category"));
            return MiniHttp.Reply.ok(Resource.page(ctx, "expenses",
                    (s, c, raw) -> Presenters.expense(s, raw),
                    List.of("employee_name", "description", "claim_no"), filters,
                    Map.of("date", "spent_on", "amount", "amount"),
                    Comparator.comparingInt((Map<String, Object> row) -> "submitted".equals(row.get("status")) ? 0 : 1)
                            .thenComparing(Resource.byKeyDefault("spent_on", true)),
                    null, seeAll ? null : row -> Resource.valueEquals(row.get("employee_id"), ctx.user.employeeId())));
        });

        r.postAuth("/expenses", ctx -> {
            Store s = ctx.store;
            long employeeId = me(ctx);
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                    "spent_on", Validate.F.reqDate(),
                    "category", Validate.F.reqOneOf(Constants.EXPENSE_CATEGORIES),
                    "amount", Validate.F.reqNum(1, 1e8),
                    "description", Validate.F.reqText(500),
                    "related_type", Validate.F.oneOf(List.of("account", "lead", "opportunity", "tender", "ticket", "amc")),
                    "related_id", Validate.F.id()), false);
            String spentOn = Vals.getStr(input, "spent_on");
            if (spentOn != null && spentOn.compareTo(TimeUtil.today()) > 0) {
                throw HttpError.badRequest("Expense date cannot be in the future", Map.of("spent_on", "Invalid"));
            }
            Map<String, Object> row = new LinkedHashMap<>(input);
            row.put("employee_id", employeeId);
            row.put("claim_no", Records.docNumber(s, "EXP", spentOn));
            Map<String, Object> inserted = s.insert("expenses", row);
            Records.audit(s, ctx.user, "create", "expense", Vals.lng(inserted.get("id"), -1),
                    "\u20B9" + Vals.str(input.get("amount")) + " " + input.get("category"));
            return MiniHttp.Reply.created(Presenters.expense(s, s.find("expenses", Vals.lng(inserted.get("id"), -1))));
        });

        r.post("/expenses/:id/decide", "expenses", 'a', ctx -> {
            if (!List.of("admin", "hr", "sales_manager").contains(ctx.user.role())) {
                throw HttpError.forbidden("Approvals are done by HR or your manager");
            }
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> claim = mustFindPresented(s, ctx, "expenses", id,
                    (st, c, raw) -> Presenters.expense(st, raw), "Expense claim");
            if (!"submitted".equals(claim.get("status"))) {
                throw HttpError.conflict("This claim is already " + Vals.getStr(claim, "status"));
            }
            assertCanDecide(ctx, claim);
            Map<String, Object> input = Validate.validate(ctx.body(),
                    Validate.spec("status", Validate.F.reqOneOf(List.of("approved", "rejected"))), false);
            String status = Vals.str(input.get("status"));
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("status", status);
            patch.put("decided_by", ctx.user.id());
            patch.put("decided_at", TimeUtil.nowIso());
            s.update("expenses", id, patch);
            Records.audit(s, ctx.user, "approved".equals(status) ? "approve" : "reject", "expense", id,
                    Vals.getStr(claim, "claim_no"));
            return MiniHttp.Reply.ok(Presenters.expense(s, s.find("expenses", id)));
        });

        r.post("/expenses/:id/pay", "expenses", 'a', ctx -> {
            if (!List.of("admin", "accounts").contains(ctx.user.role())) {
                throw HttpError.forbidden("Only Accounts can mark claims as paid");
            }
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> claim = mustFindPresented(s, ctx, "expenses", id,
                    (st, c, raw) -> Presenters.expense(st, raw), "Expense claim");
            if (!"approved".equals(claim.get("status"))) {
                throw HttpError.conflict("Only approved claims can be paid");
            }
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("status", "paid");
            patch.put("paid_at", TimeUtil.nowIso());
            s.update("expenses", id, patch);
            Records.audit(s, ctx.user, "pay", "expense", id, Vals.getStr(claim, "claim_no"));
            return MiniHttp.Reply.ok(Presenters.expense(s, s.find("expenses", id)));
        });

        r.delete("/expenses/:id", "expenses", 'd', ctx -> {
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> claim = mustFindPresented(s, ctx, "expenses", id,
                    (st, c, raw) -> Presenters.expense(st, raw), "Expense claim");
            if (!Objects.equals(Vals.lngObj(claim.get("employee_id")), ctx.user.employeeId())
                    && !"admin".equals(ctx.user.role())) {
                throw HttpError.forbidden();
            }
            if (!"submitted".equals(claim.get("status"))) {
                throw HttpError.conflict("Only pending claims can be withdrawn");
            }
            s.deleteRow("expenses", id);
            Records.audit(s, ctx.user, "delete", "expense", id, Vals.getStr(claim, "claim_no"));
            return MiniHttp.Reply.noContent();
        });

        /* ---------------- incentives ---------------- */
        r.getAuth("/incentives", ctx -> {
            String fy = ctx.q("fy", TimeUtil.financialYear(TimeUtil.today()));
            if (!fy.matches("\\d{4}-\\d{2}")) throw HttpError.badRequest("Use a financial year like 2026-27");
            List<Map<String, Object>> rows = Performance.salesPerformance(ctx.store, fy);
            if (!Auth.can(ctx.user.role(), "incentives", 'r')) {
                rows.removeIf(row -> !Objects.equals(Vals.lngObj(row.get("employee_id")), ctx.user.employeeId()));
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("fy", fy);
            out.put("items", rows);
            out.put("policy", ctx.store.policy());
            return MiniHttp.Reply.ok(out);
        });

        r.get("/incentives/export.csv", "incentives", 'r', ctx -> {
            String fy = ctx.q("fy", TimeUtil.financialYear(TimeUtil.today()));
            if (!fy.matches("\\d{4}-\\d{2}")) throw HttpError.badRequest("Use a financial year like 2026-27");
            List<Map<String, Object>> rows = Performance.salesPerformance(ctx.store, fy);
            List<String[]> columns = List.of(
                    new String[]{"emp_code", "Emp Code"}, new String[]{"name", "Name"},
                    new String[]{"department", "Department"}, new String[]{"target", "Annual Target"},
                    new String[]{"achieved", "Achieved (ex-GST)"}, new String[]{"percent", "Achievement %"},
                    new String[]{"incentive_percent", "Incentive %"}, new String[]{"incentive", "Incentive Payable"},
                    new String[]{"reimbursable", "Approved Expenses"});
            return Csv.reply("incentives-" + fy + ".csv", rows, columns);
        });
    }
}
