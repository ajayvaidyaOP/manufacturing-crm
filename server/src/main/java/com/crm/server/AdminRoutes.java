package com.crm.server;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** User administration, company/policy settings, audit trail and session control. */
public final class AdminRoutes {
    private AdminRoutes() {}

    private static final Map<String, String> HISTORY_MODULE = new LinkedHashMap<>();
    static {
        HISTORY_MODULE.put("account", "accounts");
        HISTORY_MODULE.put("contact", "contacts");
        HISTORY_MODULE.put("lead", "leads");
        HISTORY_MODULE.put("opportunity", "opportunities");
        HISTORY_MODULE.put("tender", "tenders");
        HISTORY_MODULE.put("quotation", "quotations");
        HISTORY_MODULE.put("order", "orders");
        HISTORY_MODULE.put("ticket", "tickets");
        HISTORY_MODULE.put("amc", "amc");
        HISTORY_MODULE.put("weld", "welds");
        HISTORY_MODULE.put("batch", "batches");
        HISTORY_MODULE.put("product", "products");
        HISTORY_MODULE.put("employee", "employees");
    }

    private static String checkedPassword(Object value) {
        if (!(value instanceof String s) || s.length() < 8) {
            throw HttpError.badRequest("Use at least 8 characters", Map.of("password", "Use at least 8 characters"));
        }
        if (s.length() > 200) {
            throw HttpError.badRequest("Password is too long", Map.of("password", "Too long"));
        }
        return s;
    }

    public static void register(MiniHttp.Router r) {
        List<String> roleKeys = new ArrayList<>(Auth.ROLES.keySet());

        r.get("/users", "users", 'r', ctx -> {
            LinkedHashMap<String, Resource.FilterFn> filters = new LinkedHashMap<>();
            filters.put("role", Resource.eq("role"));
            filters.put("active", Resource.eq("active"));
            return MiniHttp.Reply.ok(Resource.page(ctx, "users",
                    (s, c, raw) -> Presenters.user(s, raw),
                    List.of("name", "email"), filters,
                    Map.of("name", "name"),
                    Comparator.comparingInt((Map<String, Object> row) -> Vals.truthy(row.get("active")) ? 0 : 1)
                            .thenComparing(row -> Vals.str(row.get("name"), "")),
                    null, null));
        });

        r.post("/users", "users", 'c', ctx -> {
            if (!"admin".equals(ctx.user.role())) throw HttpError.forbidden("Only an administrator can create logins");
            Store s = ctx.store;
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                    "name", Validate.F.reqText(150),
                    "email", Validate.F.email(),
                    "role", Validate.F.reqOneOf(roleKeys),
                    "employee_id", Validate.F.id(),
                    "password", Validate.F.any()), false);
            String email = Vals.str(input.get("email"));
            if (email == null) throw HttpError.badRequest("Enter a valid email", Map.of("email", "Required"));
            String password = checkedPassword(input.get("password"));
            for (Map<String, Object> u : s.table("users")) {
                if (email.equalsIgnoreCase(Vals.str(u.get("email")))) {
                    throw HttpError.conflict("A login with this email already exists");
                }
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("name", input.get("name"));
            row.put("email", email);
            row.put("role", input.get("role"));
            row.put("employee_id", input.get("employee_id"));
            row.put("password_hash", Auth.hashPassword(password));
            Map<String, Object> inserted = s.insert("users", row);
            Records.audit(s, ctx.user, "create", "user", Vals.lng(inserted.get("id"), -1),
                    email + " (" + Auth.ROLES.get(Vals.str(input.get("role"))) + ")");
            return MiniHttp.Reply.created(Presenters.user(s, s.find("users", Vals.lng(inserted.get("id"), -1))));
        });

        r.patch("/users/:id", "users", 'u', ctx -> {
            if (!"admin".equals(ctx.user.role())) throw HttpError.forbidden("Only an administrator can change logins");
            Store s = ctx.store;
            long id = ctx.idParam();
            Map<String, Object> existing = s.find("users", id);
            if (existing == null) throw HttpError.notFound("User");
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                    "name", Validate.F.optText(150),
                    "role", Validate.F.optOneOf(roleKeys),
                    "employee_id", Validate.F.id(),
                    "active", Validate.F.bool(),
                    "password", Validate.F.any()), true);
            Object pwRaw = input.remove("password");
            String password = null;
            if (pwRaw != null && !"".equals(pwRaw)) password = checkedPassword(pwRaw);

            boolean deactivating = Boolean.FALSE.equals(input.get("active")) && Vals.truthy(existing.get("active"));
            boolean demoting = input.get("role") != null && !"admin".equals(input.get("role"))
                    && "admin".equals(existing.get("role"));
            if (id == ctx.user.id() && (deactivating || demoting)) {
                throw HttpError.badRequest("You can't remove your own admin access");
            }
            Map<String, Object> patch = new LinkedHashMap<>(input);
            if (password != null) patch.put("password_hash", Auth.hashPassword(password));
            s.update("users", id, patch);
            boolean roleChanged = input.get("role") != null && !input.get("role").equals(existing.get("role"));
            if (deactivating || password != null || roleChanged) Auth.destroyUserSessions(s, id);
            List<String> keys = new ArrayList<>(input.keySet());
            if (password != null) keys.add("password");
            Records.audit(s, ctx.user, "update", "user", id,
                    Vals.getStr(existing, "email") + ": " + String.join(", ", keys));
            return MiniHttp.Reply.ok(Presenters.user(s, s.find("users", id)));
        });

        r.getAuth("/settings", ctx -> {
            Map<String, Object> company = ctx.store.company();
            Map<String, Object> out = new LinkedHashMap<>();
            if (Auth.can(ctx.user.role(), "settings", 'r')) {
                out.put("company", company);
            } else {
                Map<String, Object> minimal = new LinkedHashMap<>();
                minimal.put("name", company.get("name"));
                minimal.put("state", company.get("state"));
                out.put("company", minimal);
            }
            out.put("policy", ctx.store.policy());
            return MiniHttp.Reply.ok(out);
        });

        r.put("/settings/company", "settings", 'u', ctx -> {
            Store s = ctx.store;
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                    "name", Validate.F.reqText(150),
                    "tagline", Validate.F.optText(150),
                    "address", Validate.F.text(300),
                    "state", Validate.F.reqOneOf(Constants.INDIAN_STATES),
                    "gstin", Validate.F.gstin(),
                    "email", Validate.F.email(),
                    "phone", Validate.F.phone(),
                    "website", Validate.F.text(150),
                    "bankDetails", Validate.F.text(600),
                    "quoteTerms", Validate.F.text(2000),
                    "docPrefix", Validate.F.optText(10)), false);
            String prefix = Vals.str(input.get("docPrefix"));
            if (prefix == null || !prefix.matches("[A-Z0-9]{1,6}")) {
                throw HttpError.badRequest("Use 1\u20136 capital letters or digits", Map.of("docPrefix", "Invalid"));
            }
            Map<String, Object> company = new LinkedHashMap<>();
            for (Map.Entry<String, Object> e : input.entrySet()) {
                company.put(e.getKey(), e.getValue() == null ? "" : e.getValue());
            }
            s.setSetting("company", company);
            Records.audit(s, ctx.user, "update", "settings", null, "Company profile");
            return MiniHttp.Reply.ok(s.company());
        });

        r.put("/settings/policy", "settings", 'u', ctx -> {
            Store s = ctx.store;
            Map<String, Object> input = Validate.validate(ctx.body(), Validate.spec(
                    "maxDiscountPercent", Validate.F.reqNum(0, 100),
                    "incentiveThresholdPercent", Validate.F.reqNum(0, 500),
                    "weldWarrantyMonths", Validate.F.reqNum(1, 120),
                    "weeklyOffDays", Validate.F.any()), false);
            Object rawDays = input.get("weeklyOffDays");
            List<Object> rawList = rawDays instanceof List ? Validate.asList(rawDays) : List.of();
            if (rawDays == null || rawList.size() > 6) {
                throw HttpError.badRequest("weeklyOffDays must be a list of weekday numbers (0=Sunday)",
                        Map.of("weeklyOffDays", "Invalid"));
            }
            List<Object> days = new ArrayList<>();
            for (Object d : rawList) {
                if (!(d instanceof Number n) || n.doubleValue() != Math.rint(n.doubleValue())
                        || n.intValue() < 0 || n.intValue() > 6) {
                    throw HttpError.badRequest("weeklyOffDays must be weekday numbers 0\u20136",
                            Map.of("weeklyOffDays", "Invalid"));
                }
                days.add((long) n.intValue());
            }
            input.put("weeklyOffDays", days);
            s.setSetting("policy", input);
            Records.audit(s, ctx.user, "update", "settings", null, "Business rules");
            return MiniHttp.Reply.ok(s.policy());
        });

        r.getAuth("/audit", ctx -> {
            Store s = ctx.store;
            String entity = ctx.q("entity");
            String entityIdRaw = ctx.q("entity_id");
            Long entityId = entityIdRaw == null ? null : Vals.lngObj(entityIdRaw);
            if (entity != null && entityId != null) {
                String module = HISTORY_MODULE.get(entity);
                if (module == null || !Auth.can(ctx.user.role(), module, 'r')) throw HttpError.forbidden();
                List<Map<String, Object>> rows = s.where("audit_log", a -> entity.equals(a.get("entity"))
                        && Vals.lng(a.get("entity_id"), -1) == entityId);
                rows.sort((a, b) -> Long.compare(Vals.lng(b.get("id"), 0), Vals.lng(a.get("id"), 0)));
                List<Map<String, Object>> items = new ArrayList<>();
                for (Map<String, Object> a : rows.subList(0, Math.min(50, rows.size()))) items.add(Presenters.copy(a));
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("items", items);
                return MiniHttp.Reply.ok(out);
            }
            if (!Auth.can(ctx.user.role(), "settings", 'r')) throw HttpError.forbidden();
            LinkedHashMap<String, Resource.FilterFn> filters = new LinkedHashMap<>();
            filters.put("entity", Resource.eq("entity"));
            filters.put("action", Resource.eq("action"));
            return MiniHttp.Reply.ok(Resource.page(ctx, "audit_log",
                    (st, c, raw) -> Presenters.copy(raw),
                    List.of("user_name", "summary", "entity"), filters,
                    Map.of(), Resource.byKeyDefault("created_at", true), null, null));
        });

        r.deleteAuth("/sessions", ctx -> {
            ctx.store.table("sessions").removeIf(row -> Vals.lng(row.get("user_id"), -1) == ctx.user.id());
            ctx.store.markDirty();
            return MiniHttp.Reply.noContent();
        });
    }
}
