package com.crm.server;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/** Auth endpoints, meta/lookups, the public website enquiry API and machine-to-machine HR integrations. */
public final class MiscRoutes {
    private MiscRoutes() {}

    static final String DEMO_PASSWORD = "demo1234";
    private static final String DUMMY_HASH = Auth.hashPassword("not-a-real-password");

    private static void checkIntegrationKey(MiniHttp.Ctx ctx, Config config) {
        if (config.integrationApiKey == null || config.integrationApiKey.isEmpty()) {
            throw HttpError.notFound("Integration API");
        }
        String key = ctx.headers.getOrDefault("x-api-key", "");
        byte[] given = digest(key);
        byte[] expected = digest(config.integrationApiKey);
        if (!MessageDigest.isEqual(given, expected)) {
            throw HttpError.unauthorized("Invalid API key");
        }
    }

    private static byte[] digest(String s) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    public static void register(MiniHttp.Router r, Config config) {
        Auth.RateLimiter loginLimiter = new Auth.RateLimiter(20, 15 * 60_000L);
        Auth.RateLimiter enquiryLimiter = new Auth.RateLimiter(8, 10 * 60_000L);

        /* ---------------- auth ---------------- */
        r.postPublic("/auth/login", ctx -> {
            Store s = ctx.store;
            String emailRaw = Vals.str(ctx.body().get("email"));
            String email = emailRaw == null ? "" : emailRaw.trim();
            if (email.length() < 3) {
                throw HttpError.badRequest("Enter your email", Map.of("email", "Enter your email"));
            }
            String passwordRaw = Vals.str(ctx.body().get("password"));
            String password = passwordRaw == null ? "" : passwordRaw.trim();
            if (password.isEmpty()) {
                throw HttpError.badRequest("Enter your password", Map.of("password", "Enter your password"));
            }
            // Only failed attempts count towards the limit, so legitimate sign-ins
            // (and testing) can never lock anyone out. In demo mode the
            // credentials are published on the login page itself, and every
            // preview user shares one IP, so the limiter is skipped entirely.
            String key = ctx.remoteAddr + ":" + email.toLowerCase();
            if (!config.demoMode && loginLimiter.isLimited(key)) {
                throw new HttpError(429, "Too many failed sign-in attempts for this email. Please wait a few minutes and try again.");
            }
            Map<String, Object> user = s.firstWhere("users", u -> email.equalsIgnoreCase(Vals.str(u.get("email")))
                    && Vals.truthy(u.get("active")));
            boolean valid = Auth.verifyPassword(password, user == null ? DUMMY_HASH : Vals.str(user.get("password_hash")));
            // TEMP DIAGNOSTIC (remove after login issue is resolved): no password
            // material is logged, only length + equality flags.
            System.err.println("[login-diag] email=" + email + " pwLen=" + password.length()
                    + " equalsDemoPw=" + DEMO_PASSWORD.equals(password)
                    + " userFound=" + (user != null) + " valid=" + valid);
            if (user == null || !valid) {
                if (!config.demoMode) loginLimiter.recordFailure(key);
                throw HttpError.unauthorized("Wrong email or password");
            }
            loginLimiter.reset(key);
            long userId = Vals.lng(user.get("id"), -1);
            String token = Auth.createSession(s, userId, config.sessionHours);
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("last_login_at", TimeUtil.nowIso());
            s.update("users", userId, patch, false);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("token", token);
            out.putAll(Auth.profile(s, userId));
            return MiniHttp.Reply.ok(out);
        });

        r.postAuth("/auth/logout", ctx -> {
            Auth.destroySession(ctx.store, ctx.bearerToken());
            return MiniHttp.Reply.noContent();
        });

        r.getAuth("/auth/me", ctx -> {
            System.err.println("[me-diag] OK userId=" + ctx.user.id());
            return MiniHttp.Reply.ok(Auth.profile(ctx.store, ctx.user.id()));
        });

        r.postAuth("/auth/password", ctx -> {
            Store s = ctx.store;
            String current = Vals.str(ctx.body().get("current"));
            String next = Vals.str(ctx.body().get("next"));
            if (next == null || next.length() < 8 || next.length() > 200) {
                throw HttpError.badRequest("Use at least 8 characters", Map.of("next", "Use at least 8 characters"));
            }
            Map<String, Object> user = s.find("users", ctx.user.id());
            if (user == null || current == null || !Auth.verifyPassword(current, Vals.str(user.get("password_hash")))) {
                throw HttpError.badRequest("Current password is wrong", Map.of("current", "Wrong password"));
            }
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("password_hash", Auth.hashPassword(next));
            s.update("users", ctx.user.id(), patch, false);
            Auth.destroyUserSessions(s, ctx.user.id());
            Records.audit(s, ctx.user, "update", "user", ctx.user.id(), "Changed own password");
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("token", Auth.createSession(s, ctx.user.id(), config.sessionHours));
            return MiniHttp.Reply.ok(out);
        });

        /* ---------------- meta & lookups ---------------- */
        r.getAuth("/meta", ctx -> {
            Store s = ctx.store;
            Map<String, Object> company = s.company();
            Map<String, Object> companyOut = new LinkedHashMap<>();
            companyOut.put("name", company.get("name"));
            companyOut.put("state", company.get("state"));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("today", TimeUtil.today());
            out.put("fy", TimeUtil.financialYear(TimeUtil.today()));
            out.put("company", companyOut);
            out.put("policy", s.policy());
            out.put("roles", Auth.ROLES);
            out.put("productCategories", Constants.PRODUCT_CATEGORIES);
            out.put("serviceInterests", Constants.SERVICE_INTERESTS);
            out.put("accountTypes", Constants.ACCOUNT_TYPES);
            out.put("leadSources", Constants.LEAD_SOURCES);
            out.put("leadStatuses", Constants.LEAD_STATUSES);
            out.put("oppStages", Constants.OPP_STAGES);
            out.put("tenderPortals", Constants.TENDER_PORTALS);
            out.put("tenderStatuses", Constants.TENDER_STATUSES);
            out.put("emdModes", Constants.EMD_MODES);
            out.put("emdStatuses", Constants.EMD_STATUSES);
            out.put("orderStatuses", Constants.ORDER_STATUSES);
            out.put("inspectionAgencies", Constants.INSPECTION_AGENCIES);
            out.put("ticketTypes", Constants.TICKET_TYPES);
            out.put("ticketPriorities", Constants.TICKET_PRIORITIES);
            out.put("ticketStatuses", Constants.TICKET_STATUSES);
            out.put("ticketCert", Constants.TICKET_CERT);
            out.put("railSections", Constants.RAIL_SECTIONS);
            out.put("railGrades", Constants.RAIL_GRADES);
            out.put("weldTypes", Constants.WELD_TYPES);
            out.put("usfdStatuses", Constants.USFD_STATUSES);
            out.put("jointStatuses", Constants.JOINT_STATUSES);
            out.put("activityTypes", Constants.ACTIVITY_TYPES);
            out.put("departments", Constants.DEPARTMENTS);
            out.put("employeeStatuses", Constants.EMPLOYEE_STATUSES);
            out.put("leaveTypes", Constants.LEAVE_TYPES);
            out.put("certTypes", Constants.CERT_TYPES);
            out.put("expenseCategories", Constants.EXPENSE_CATEGORIES);
            out.put("states", Constants.INDIAN_STATES);
            out.put("currencies", Constants.CURRENCIES);
            return MiniHttp.Reply.ok(out);
        });

        r.getAuth("/lookups/:kind", ctx -> {
            Store s = ctx.store;
            String kind = ctx.param("kind");
            Long accountIdFilter = Vals.lngObj(ctx.q("account_id"));
            List<Map<String, Object>> rows = new ArrayList<>();
            switch (kind == null ? "" : kind) {
                case "employees" -> {
                    for (Map<String, Object> e : s.table("employees")) {
                        if ("inactive".equals(e.get("status"))) continue;
                        rows.add(pick(e, "id", "name", "department", "designation"));
                    }
                    rows.sort(Comparator.comparing(m -> Vals.str(m.get("name"), "")));
                }
                case "accounts" -> {
                    for (Map<String, Object> a : s.table("accounts")) {
                        rows.add(pick(a, "id", "name", "type", "state", "country", "owner_id"));
                    }
                    rows.sort(Comparator.comparing(m -> Vals.str(m.get("name"), "")));
                }
                case "contacts" -> {
                    for (Map<String, Object> c : s.table("contacts")) {
                        if (accountIdFilter != null && !Objects.equals(Vals.lngObj(c.get("account_id")), accountIdFilter)) continue;
                        rows.add(pick(c, "id", "name", "designation", "account_id", "is_primary"));
                    }
                    rows.sort(Comparator
                            .comparingInt((Map<String, Object> m) -> Vals.truthy(m.get("is_primary")) ? 0 : 1)
                            .thenComparing(m -> Vals.str(m.get("name"), "")));
                    rows.forEach(m -> m.remove("is_primary"));
                }
                case "opportunities" -> {
                    for (Map<String, Object> o : s.table("opportunities")) {
                        if ("lost".equals(o.get("stage"))) continue;
                        if (accountIdFilter != null && !Objects.equals(Vals.lngObj(o.get("account_id")), accountIdFilter)) continue;
                        rows.add(pick(o, "id", "opp_no", "title", "account_id", "stage"));
                    }
                    rows.sort(Resource.idDesc());
                }
                case "orders" -> {
                    for (Map<String, Object> o : s.table("orders")) {
                        if ("cancelled".equals(o.get("status"))) continue;
                        if (accountIdFilter != null && !Objects.equals(Vals.lngObj(o.get("account_id")), accountIdFilter)) continue;
                        rows.add(pick(o, "id", "order_no", "account_id"));
                    }
                    rows.sort(Resource.idDesc());
                }
                case "contracts" -> {
                    for (Map<String, Object> c : s.table("amc_contracts")) {
                        if (Vals.truthy(c.get("cancelled"))) continue;
                        if (accountIdFilter != null && !Objects.equals(Vals.lngObj(c.get("account_id")), accountIdFilter)) continue;
                        rows.add(pick(c, "id", "contract_no", "title", "account_id"));
                    }
                    rows.sort(Resource.idDesc());
                }
                case "products" -> {
                    boolean price = Auth.can(ctx.user.role(), "products", 'r');
                    for (Map<String, Object> p : s.table("products")) {
                        if (!Vals.truthy(p.get("active"))) continue;
                        Map<String, Object> m = pick(p, "id", "sku", "name", "category", "unit", "hsn_code",
                                "batch_tracked", "is_service", "image");
                        if (price) {
                            m.put("price", p.get("price"));
                            m.put("gst_rate", p.get("gst_rate"));
                        }
                        m.put("available", Presenters.availableStock(s, p));
                        rows.add(m);
                    }
                    rows.sort(Comparator.comparing((Map<String, Object> m) -> Vals.str(m.get("category"), ""))
                            .thenComparing(m -> Vals.str(m.get("name"), "")));
                }
                default -> throw new HttpError(404, "Unknown lookup");
            }
            return MiniHttp.Reply.ok(rows);
        });

        /* ---------------- public website API ---------------- */
        r.getPublic("/public/config", ctx -> {
            Store s = ctx.store;
            Map<String, Object> company = s.company();
            Map<String, Object> companyOut = new LinkedHashMap<>();
            companyOut.put("name", company.get("name"));
            companyOut.put("tagline", company.get("tagline"));
            companyOut.put("website", company.get("website"));
            List<Map<String, Object>> demoAccounts = new ArrayList<>();
            if (config.demoMode) {
                List<Map<String, Object>> users = s.where("users", u -> Vals.truthy(u.get("active"))
                        && Vals.str(u.get("email"), "").endsWith("@demo.local"));
                users.sort(Comparator.comparingLong(u -> Vals.lng(u.get("id"), 0)));
                for (Map<String, Object> u : users) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("email", u.get("email"));
                    m.put("name", u.get("name"));
                    m.put("role", u.get("role"));
                    m.put("roleName", Auth.ROLES.get(Vals.str(u.get("role"))));
                    demoAccounts.add(m);
                }
            }
            Map<String, Object> enquiry = new LinkedHashMap<>();
            enquiry.put("companyTypes", Constants.WEBSITE_COMPANY_TYPES);
            enquiry.put("services", Constants.SERVICE_INTERESTS);
            enquiry.put("products", Constants.PRODUCT_CATEGORIES);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("company", companyOut);
            out.put("demoMode", config.demoMode);
            out.put("demoPassword", config.demoMode ? DEMO_PASSWORD : null);
            out.put("demoAccounts", demoAccounts);
            out.put("enquiry", enquiry);
            return MiniHttp.Reply.ok(out);
        });

        r.postPublic("/public/enquiry", ctx -> {
            if (!enquiryLimiter.tryAcquire("enquiry:" + ctx.remoteAddr)) {
                throw new HttpError(429, "Too many enquiries. Please try again in a few minutes.");
            }
            Store s = ctx.store;
            Map<String, Object> body = ctx.body();
            Map<String, Object> input = Validate.validate(body, Validate.spec(
                    "company_type", Validate.F.reqOneOf(Constants.WEBSITE_COMPANY_TYPES),
                    "contact_name", Validate.F.reqText(150),
                    "company_name", Validate.F.text(200),
                    "email", Validate.F.email(),
                    "phone", Validate.F.phone(),
                    "city", Validate.F.text(100),
                    "country", Validate.F.text(100),
                    "message", Validate.F.text(2000),
                    "website_url", Validate.F.text(500)), false);
            if (Vals.str(input.get("email")) == null) {
                throw HttpError.badRequest("Enter a valid email", Map.of("email", "Required"));
            }
            if (Vals.str(input.get("phone")) == null) {
                throw HttpError.badRequest("Enter a valid phone number", Map.of("phone", "Required"));
            }
            Set<String> allowedInterests = new java.util.HashSet<>();
            allowedInterests.addAll(Constants.SERVICE_INTERESTS);
            allowedInterests.addAll(Constants.PRODUCT_CATEGORIES);
            List<String> interests = Validate.asList(body.get("interests")).stream()
                    .map(v -> Vals.str(v)).collect(Collectors.toList());
            if (interests.isEmpty() || interests.size() > 12 || interests.stream().anyMatch(v -> v == null || !allowedInterests.contains(v))) {
                throw HttpError.badRequest("Pick at least one product or service", Map.of("interests", "Invalid"));
            }
            input.put("interests", interests);

            if (Vals.str(input.get("website_url")) != null) {
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("ok", Boolean.TRUE);
                out.put("reference", "received");
                return MiniHttp.Reply.created(out);
            }
            Map<String, Object> lead = CrmRoutes.createWebsiteLead(s, input);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", Boolean.TRUE);
            out.put("reference", lead.get("lead_no"));
            return MiniHttp.Reply.created(out);
        });

        /* ---------------- integrations (API key) ---------------- */
        r.getPublic("/integrations/hr/employees", ctx -> {
            checkIntegrationKey(ctx, config);
            Store s = ctx.store;
            List<Map<String, Object>> rows = new ArrayList<>();
            for (Map<String, Object> e : s.table("employees")) {
                Map<String, Object> m = pick(e, "emp_code", "name", "department", "designation", "email", "phone",
                        "location", "date_of_joining", "status", "external_ref");
                m.put("manager_emp_code", e.get("manager_id") == null ? null
                        : Vals.str(s.find("employees", e.get("manager_id")) == null ? null
                                : s.find("employees", e.get("manager_id")).get("emp_code")));
                rows.add(m);
            }
            rows.sort(Comparator.comparing(m -> Vals.str(m.get("emp_code"), "")));
            return MiniHttp.Reply.ok(rows);
        });

        r.putPublic("/integrations/hr/employees", ctx -> {
            checkIntegrationKey(ctx, config);
            Store s = ctx.store;
            List<Object> bodyList = ctx.bodyList();
            if (bodyList.size() > 2000) throw HttpError.badRequest("Too many rows (max 2000)");
            LinkedHashMap<String, Validate.F> spec = Validate.spec(
                    "emp_code", Validate.F.reqText(20),
                    "name", Validate.F.reqText(150),
                    "department", Validate.F.reqOneOf(Constants.DEPARTMENTS),
                    "designation", Validate.F.text(150),
                    "email", Validate.F.email(),
                    "phone", Validate.F.phone(),
                    "location", Validate.F.text(150),
                    "date_of_joining", Validate.F.date(),
                    "status", Validate.F.optOneOf(Constants.EMPLOYEE_STATUSES),
                    "external_ref", Validate.F.text(100),
                    "manager_emp_code", Validate.F.text(20));
            long created = 0, updated = 0, loginsDisabled = 0;
            List<Map<String, Object>> validated = new ArrayList<>();
            for (Object item : bodyList) {
                validated.add(Validate.validate(Validate.asMap(item), spec, false));
            }
            for (Map<String, Object> rowIn : validated) {
                String managerCode = Vals.str(rowIn.remove("manager_emp_code"));
                Map<String, Object> data = new LinkedHashMap<>();
                rowIn.forEach((k, v) -> { if (v != null) data.put(k, v); });
                String code = Vals.getStr(data, "emp_code");
                Map<String, Object> existing = s.firstWhere("employees", e -> code != null && code.equals(Vals.str(e.get("emp_code"))));
                if (existing != null) {
                    s.update("employees", Vals.lng(existing.get("id"), -1), data);
                    updated++;
                    if ("inactive".equals(data.get("status")) && !"inactive".equals(existing.get("status"))) {
                        Map<String, Object> user = s.firstWhere("users", u -> Vals.lngObj(u.get("employee_id")) != null
                                && Vals.lngObj(u.get("employee_id")).equals(Vals.lngObj(existing.get("id")))
                                && Vals.truthy(u.get("active")));
                        if (user != null) {
                            Map<String, Object> patch = new LinkedHashMap<>();
                            patch.put("active", 0L);
                            s.update("users", Vals.lng(user.get("id"), -1), patch, false);
                            Auth.destroyUserSessions(s, Vals.lng(user.get("id"), -1));
                            loginsDisabled++;
                        }
                    }
                } else {
                    s.insert("employees", data);
                    created++;
                }
            }
            // Managers in a second pass so order within the payload doesn't matter.
            for (Map<String, Object> rowIn : validated) {
                String managerCode = Vals.str(rowIn.get("manager_emp_code"));
                if (managerCode == null) continue;
                Map<String, Object> mgr = s.firstWhere("employees", e -> managerCode.equals(Vals.str(e.get("emp_code"))));
                String code = Vals.str(rowIn.get("emp_code"));
                Map<String, Object> target = code == null ? null
                        : s.firstWhere("employees", e -> code.equals(Vals.str(e.get("emp_code"))));
                if (mgr != null && target != null) {
                    Map<String, Object> patch = new LinkedHashMap<>();
                    patch.put("manager_id", mgr.get("id"));
                    s.update("employees", Vals.lng(target.get("id"), -1), patch);
                }
            }
            Records.audit(s, null, "sync", "employee", null,
                    "HR sync: " + created + " new, " + updated + " updated");
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("created", created);
            result.put("updated", updated);
            result.put("loginsDisabled", loginsDisabled);
            return MiniHttp.Reply.ok(result);
        });

        r.postPublic("/integrations/hr/leaves", ctx -> {
            checkIntegrationKey(ctx, config);
            Store s = ctx.store;
            List<Object> bodyList = ctx.bodyList();
            if (bodyList.size() > 2000) throw HttpError.badRequest("Too many rows (max 2000)");
            long created = 0;
            List<String> skipped = new ArrayList<>();
            for (Object item : bodyList) {
                Map<String, Object> rowIn = Validate.validate(Validate.asMap(item), Validate.spec(
                        "emp_code", Validate.F.reqText(20),
                        "type", Validate.F.reqOneOf(Constants.LEAVE_TYPES),
                        "from_date", Validate.F.reqDate(),
                        "to_date", Validate.F.reqDate()), false);
                String code = Vals.getStr(rowIn, "emp_code");
                String from = Vals.getStr(rowIn, "from_date"), to = Vals.getStr(rowIn, "to_date");
                Map<String, Object> emp = code == null ? null
                        : s.firstWhere("employees", e -> code.equals(Vals.str(e.get("emp_code"))));
                if (emp == null || (to != null && from != null && to.compareTo(from) < 0)) {
                    skipped.add(code + " " + from);
                    continue;
                }
                long empId = Vals.lng(emp.get("id"), -1);
                Map<String, Object> exists = s.firstWhere("leaves", l -> Vals.lng(l.get("employee_id"), -1) == empId
                        && from.equals(Vals.getStr(l, "from_date")) && to.equals(Vals.getStr(l, "to_date"))
                        && "approved".equals(l.get("status")));
                if (exists != null) continue;
                Map<String, Object> leave = new LinkedHashMap<>();
                leave.put("employee_id", empId);
                leave.put("type", rowIn.get("type"));
                leave.put("from_date", from);
                leave.put("to_date", to);
                leave.put("days", (long) TimeUtil.workingDays(from, to, s.weeklyOffDays()));
                leave.put("reason", "Synced from HR system");
                leave.put("status", "approved");
                leave.put("decided_at", TimeUtil.nowIso());
                s.insert("leaves", leave);
                created++;
            }
            Records.audit(s, null, "sync", "leave", null, "HR sync: " + created + " approved leaves");
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("created", created);
            result.put("skipped", skipped);
            return MiniHttp.Reply.ok(result);
        });

        r.getPublic("/integrations/hr/payroll", ctx -> {
            checkIntegrationKey(ctx, config);
            Store s = ctx.store;
            String fy = ctx.q("fy", TimeUtil.financialYear(TimeUtil.today()));
            List<Map<String, Object>> items = new ArrayList<>();
            for (Map<String, Object> perf : Performance.salesPerformance(s, fy)) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("emp_code", perf.get("emp_code"));
                m.put("name", perf.get("name"));
                m.put("achieved", perf.get("achieved"));
                m.put("percent", perf.get("percent"));
                m.put("incentive", perf.get("incentive"));
                items.add(m);
            }
            List<Map<String, Object>> expenses = new ArrayList<>();
            List<Map<String, Object>> approved = s.where("expenses", e -> "approved".equals(e.get("status")));
            approved.sort(Comparator.comparing((Map<String, Object> e) -> Vals.str(s.nameOf("employees", e.get("employee_id")), ""))
                    .thenComparing(e -> Vals.str(e.get("spent_on"), "")));
            // sort by emp_code, not name
            approved.sort(Comparator.comparing((Map<String, Object> e) -> {
                Map<String, Object> emp = s.find("employees", e.get("employee_id"));
                return emp == null ? "" : Vals.str(emp.get("emp_code"), "");
            }).thenComparing(e -> Vals.str(e.get("spent_on"), "")));
            for (Map<String, Object> e : approved) {
                Map<String, Object> emp = s.find("employees", e.get("employee_id"));
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("emp_code", emp == null ? null : emp.get("emp_code"));
                m.put("claim_no", e.get("claim_no"));
                m.put("spent_on", e.get("spent_on"));
                m.put("category", e.get("category"));
                m.put("amount", e.get("amount"));
                expenses.add(m);
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("fy", fy);
            out.put("items", items);
            out.put("expenses", expenses);
            return MiniHttp.Reply.ok(out);
        });
    }

    private static Map<String, Object> pick(Map<String, Object> row, String... fields) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (String f : fields) m.put(f, row.get(f));
        return m;
    }
}
