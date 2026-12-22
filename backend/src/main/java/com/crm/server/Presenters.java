package com.crm.server;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Row presenters: copy the stored row and add joined/computed fields,
 * mirroring the SELECT aliases the API has always returned.
 */
public final class Presenters {
    private Presenters() {}

    public static Map<String, Object> copy(Map<String, Object> row) {
        return new LinkedHashMap<>(row);
    }

    public static Object numOut(double d) {
        if (d == Math.rint(d) && Math.abs(d) < 1e15) return (long) d;
        return d;
    }

    private static long idOf(Map<String, Object> row, String key) {
        return Vals.lng(row.get(key), -1);
    }

    // ---------- accounts / contacts ----------

    public static Map<String, Object> account(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("owner_name", s.nameOf("employees", raw.get("owner_id")));
        long aid = idOf(raw, "id");
        long openOpps = s.countWhere("opportunities",
                o -> idOf(o, "account_id") == aid && !"won".equals(o.get("stage")) && !"lost".equals(o.get("stage")));
        r.put("open_opps", openOpps);
        double lifetime = 0;
        for (Map<String, Object> o : s.table("orders")) {
            if (idOf(o, "account_id") == aid && !"cancelled".equals(o.get("status"))) {
                lifetime += Vals.num(o.get("total_inr"));
            }
        }
        r.put("lifetime_value", numOut(lifetime));
        return r;
    }

    public static Map<String, Object> contact(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("account_name", s.nameOf("accounts", raw.get("account_id")));
        return r;
    }

    // ---------- leads / opportunities / tenders / activities ----------

    public static List<String> parseInterests(Object value) {
        if (value instanceof List<?> list) {
            java.util.ArrayList<String> out = new java.util.ArrayList<>();
            for (Object o : list) out.add(Vals.str(o));
            return out;
        }
        if (value instanceof String str && !str.isEmpty()) {
            try {
                Object parsed = Json.parse(str);
                if (parsed instanceof List<?> list) {
                    java.util.ArrayList<String> out = new java.util.ArrayList<>();
                    for (Object o : list) out.add(Vals.str(o));
                    return out;
                }
            } catch (Exception ignored) {
            }
        }
        return List.of();
    }

    public static String leadTemperature(long score) {
        return score >= 70 ? "hot" : score >= 50 ? "warm" : "cold";
    }

    public static Map<String, Object> lead(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("owner_name", s.nameOf("employees", raw.get("owner_id")));
        r.put("account_name", s.nameOf("accounts", raw.get("account_id")));
        r.put("interests", parseInterests(raw.get("interests")));
        r.put("temperature", leadTemperature(Vals.lng(raw.get("score"), 0)));
        return r;
    }

    public static Map<String, Object> opportunity(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        Map<String, Object> acc = s.find("accounts", raw.get("account_id"));
        r.put("account_name", acc == null ? null : acc.get("name"));
        r.put("account_type", acc == null ? null : acc.get("type"));
        r.put("contact_name", s.nameOf("contacts", raw.get("contact_id")));
        r.put("owner_name", s.nameOf("employees", raw.get("owner_id")));
        return r;
    }

    public static Map<String, Object> tender(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("account_name", s.nameOf("accounts", raw.get("account_id")));
        r.put("owner_name", s.nameOf("employees", raw.get("owner_id")));
        String due = Vals.getStr(raw, "due_date");
        r.put("days_left", due == null ? null : TimeUtil.daysBetween(TimeUtil.today(), due));
        r.put("is_open", "identified".equals(raw.get("status")) || "preparing".equals(raw.get("status")));
        return r;
    }

    public static Map<String, Object> activity(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("owner_name", s.nameOf("employees", raw.get("owner_id")));
        String type = Vals.getStr(raw, "related_type");
        Object rid = raw.get("related_id");
        String label = null;
        if (type != null && rid != null) {
            label = switch (type) {
                case "lead" -> {
                    Map<String, Object> l = s.find("leads", rid);
                    yield l == null ? null : (l.get("company_name") != null ? Vals.getStr(l, "company_name") : Vals.getStr(l, "contact_name"));
                }
                case "account" -> s.nameOf("accounts", rid);
                case "opportunity" -> {
                    Map<String, Object> o = s.find("opportunities", rid);
                    yield o == null ? null : Vals.getStr(o, "title");
                }
                case "tender" -> {
                    Map<String, Object> t = s.find("tenders", rid);
                    yield t == null ? null : Vals.getStr(t, "tender_no");
                }
                case "quotation" -> {
                    Map<String, Object> q = s.find("quotations", rid);
                    yield q == null ? null : Vals.getStr(q, "quote_no");
                }
                case "order" -> {
                    Map<String, Object> o = s.find("orders", rid);
                    yield o == null ? null : Vals.getStr(o, "order_no");
                }
                case "ticket" -> {
                    Map<String, Object> t = s.find("tickets", rid);
                    yield t == null ? null : Vals.getStr(t, "ticket_no");
                }
                case "amc" -> {
                    Map<String, Object> a = s.find("amc_contracts", rid);
                    yield a == null ? null : Vals.getStr(a, "contract_no");
                }
                default -> null;
            };
        }
        r.put("related_label", label);
        return r;
    }

    // ---------- quotations / orders ----------

    public static Map<String, Object> quotation(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("account_name", s.nameOf("accounts", raw.get("account_id")));
        r.put("owner_name", s.nameOf("employees", raw.get("owner_id")));
        Map<String, Object> opp = s.find("opportunities", raw.get("opportunity_id"));
        r.put("opportunity_title", opp == null ? null : opp.get("title"));
        Map<String, Object> order = s.firstWhere("orders", o -> Vals.lngObj(o.get("quotation_id")) != null
                && Vals.lngObj(o.get("quotation_id")).equals(Vals.lngObj(raw.get("id"))));
        r.put("order_id", order == null ? null : order.get("id"));
        return r;
    }

    public static Map<String, Object> order(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("account_name", s.nameOf("accounts", raw.get("account_id")));
        r.put("owner_name", s.nameOf("employees", raw.get("owner_id")));
        Map<String, Object> q = s.find("quotations", raw.get("quotation_id"));
        r.put("quote_no", q == null ? null : q.get("quote_no"));
        r.put("balance", Gst.round2(Vals.num(raw.get("total")) - Vals.num(raw.get("amount_received"))));
        return r;
    }

    public static Map<String, Object> orderItem(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        Map<String, Object> p = s.find("products", raw.get("product_id"));
        r.put("batch_tracked", p == null ? null : p.get("batch_tracked"));
        r.put("is_service", p == null ? null : p.get("is_service"));
        r.put("sku", p == null ? null : p.get("sku"));
        r.put("stock_qty", p == null ? null : p.get("stock_qty"));
        Map<String, Object> b = s.find("batches", raw.get("batch_id"));
        r.put("batch_no", b == null ? null : b.get("batch_no"));
        return r;
    }

    // ---------- products / batches ----------

    /** Stock that may actually be shipped: QC + inspection cleared, unexpired lots (or plain stock). */
    public static Object availableStock(Store s, Map<String, Object> product) {
        if (Vals.truthy(product.get("is_service"))) return null;
        String date = TimeUtil.today();
        if (Vals.truthy(product.get("batch_tracked"))) {
            long pid = idOf(product, "id");
            double sum = 0;
            for (Map<String, Object> b : s.table("batches")) {
                if (idOf(b, "product_id") != pid) continue;
                if (!"passed".equals(b.get("qc_status")) || !"passed".equals(b.get("inspection_status"))) continue;
                String exp = Vals.getStr(b, "expiry_date");
                if (exp != null && exp.compareTo(date) < 0) continue;
                sum += Vals.num(b.get("qty_available"));
            }
            return numOut(sum);
        }
        return product.get("stock_qty");
    }

    public static Map<String, Object> product(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("available", availableStock(s, raw));
        long pid = idOf(raw, "id");
        double inQc = 0;
        for (Map<String, Object> b : s.table("batches")) {
            if (idOf(b, "product_id") == pid && !"failed".equals(b.get("qc_status"))
                    && "pending".equals(b.get("inspection_status"))) {
                inQc += Vals.num(b.get("qty_available"));
            }
        }
        r.put("in_qc", numOut(inQc));
        return r;
    }

    public static Map<String, Object> batch(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        Map<String, Object> p = s.find("products", raw.get("product_id"));
        r.put("product_name", p == null ? null : p.get("name"));
        r.put("sku", p == null ? null : p.get("sku"));
        String exp = Vals.getStr(raw, "expiry_date");
        r.put("expires_in_days", exp == null ? null : TimeUtil.daysBetween(TimeUtil.today(), exp));
        return r;
    }

    // ---------- tickets / amc / welds ----------

    public static Map<String, Object> ticket(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("account_name", s.nameOf("accounts", raw.get("account_id")));
        r.put("assignee_name", s.nameOf("employees", raw.get("assigned_to")));
        r.put("product_name", s.nameOf("products", raw.get("product_id")));
        Map<String, Object> c = s.find("amc_contracts", raw.get("contract_id"));
        r.put("contract_no", c == null ? null : c.get("contract_no"));
        return r;
    }

    public static String amcState(Map<String, Object> raw) {
        if (Vals.truthy(raw.get("cancelled"))) return "cancelled";
        int days = TimeUtil.daysBetween(TimeUtil.today(), Vals.getStr(raw, "end_date"));
        if (days < 0) return "expired";
        if (days <= 60) return "expiring";
        return "active";
    }

    public static Map<String, Object> amc(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("account_name", s.nameOf("accounts", raw.get("account_id")));
        r.put("product_name", s.nameOf("products", raw.get("product_id")));
        r.put("owner_name", s.nameOf("employees", raw.get("owner_id")));
        long cid = idOf(raw, "id");
        r.put("visits", s.countWhere("tickets", t -> idOf(t, "contract_id") == cid));
        String date = TimeUtil.today();
        int daysToExpiry = TimeUtil.daysBetween(date, Vals.getStr(raw, "end_date"));
        r.put("state", amcState(raw));
        r.put("days_to_expiry", daysToExpiry);
        String nextVisit = Vals.getStr(raw, "next_visit_date");
        r.put("visit_in_days", nextVisit == null ? null : TimeUtil.daysBetween(date, nextVisit));
        return r;
    }

    public static Map<String, Object> weld(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("account_name", s.nameOf("accounts", raw.get("account_id")));
        r.put("welder_name", s.nameOf("employees", raw.get("welder_id")));
        r.put("supervisor_name", s.nameOf("employees", raw.get("supervisor_id")));
        r.put("tester_name", s.nameOf("employees", raw.get("usfd_by")));
        Map<String, Object> b = s.find("batches", raw.get("batch_id"));
        r.put("batch_no", b == null ? null : b.get("batch_no"));
        String warranty = Vals.getStr(raw, "warranty_till");
        r.put("under_warranty", warranty != null && warranty.compareTo(TimeUtil.today()) >= 0);
        return r;
    }

    // ---------- HR ----------

    public static Map<String, Object> employee(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        r.put("manager_name", s.nameOf("employees", raw.get("manager_id")));
        Map<String, Object> user = s.firstWhere("users", u -> Vals.lngObj(u.get("employee_id")) != null
                && Vals.lngObj(u.get("employee_id")).equals(Vals.lngObj(raw.get("id"))));
        r.put("user_role", user == null ? null : user.get("role"));
        r.put("login_email", user == null ? null : user.get("email"));
        r.put("login_active", user == null ? null : user.get("active"));
        return r;
    }

    public static Map<String, Object> certification(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        Map<String, Object> e = s.find("employees", raw.get("employee_id"));
        r.put("employee_name", e == null ? null : e.get("name"));
        r.put("department", e == null ? null : e.get("department"));
        String validTill = Vals.getStr(raw, "valid_till");
        Integer days = validTill == null ? null : TimeUtil.daysBetween(TimeUtil.today(), validTill);
        r.put("days_left", days);
        r.put("state", days == null ? "valid" : days < 0 ? "expired" : days <= 60 ? "expiring" : "valid");
        return r;
    }

    public static Map<String, Object> leave(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        Map<String, Object> e = s.find("employees", raw.get("employee_id"));
        r.put("employee_name", e == null ? null : e.get("name"));
        r.put("department", e == null ? null : e.get("department"));
        r.put("manager_id", e == null ? null : e.get("manager_id"));
        Map<String, Object> u = s.find("users", raw.get("decided_by"));
        r.put("decided_by_name", u == null ? null : u.get("name"));
        return r;
    }

    public static Map<String, Object> expense(Store s, Map<String, Object> raw) {
        Map<String, Object> r = copy(raw);
        Map<String, Object> e = s.find("employees", raw.get("employee_id"));
        r.put("employee_name", e == null ? null : e.get("name"));
        r.put("emp_code", e == null ? null : e.get("emp_code"));
        r.put("manager_id", e == null ? null : e.get("manager_id"));
        Map<String, Object> u = s.find("users", raw.get("decided_by"));
        r.put("decided_by_name", u == null ? null : u.get("name"));
        String type = Vals.getStr(raw, "related_type");
        Object rid = raw.get("related_id");
        String label = null;
        if (type != null && rid != null) {
            label = switch (type) {
                case "account" -> s.nameOf("accounts", rid);
                case "lead" -> {
                    Map<String, Object> l = s.find("leads", rid);
                    yield l == null ? null : Vals.getStr(l, "lead_no");
                }
                case "opportunity" -> {
                    Map<String, Object> o = s.find("opportunities", rid);
                    yield o == null ? null : Vals.getStr(o, "title");
                }
                case "tender" -> {
                    Map<String, Object> t = s.find("tenders", rid);
                    yield t == null ? null : Vals.getStr(t, "tender_no");
                }
                case "ticket" -> {
                    Map<String, Object> t = s.find("tickets", rid);
                    yield t == null ? null : Vals.getStr(t, "ticket_no") + " " + Vals.getStr(t, "title");
                }
                case "amc" -> {
                    Map<String, Object> a = s.find("amc_contracts", rid);
                    yield a == null ? null : Vals.getStr(a, "contract_no");
                }
                default -> null;
            };
        }
        r.put("related_label", label);
        return r;
    }

    public static Map<String, Object> user(Store s, Map<String, Object> raw) {
        Map<String, Object> r = new LinkedHashMap<>();
        for (String k : List.of("id", "name", "email", "role", "employee_id", "active", "last_login_at", "created_at")) {
            r.put(k, raw.get(k));
        }
        Map<String, Object> e = s.find("employees", raw.get("employee_id"));
        r.put("emp_code", e == null ? null : e.get("emp_code"));
        r.put("employee_name", e == null ? null : e.get("name"));
        return r;
    }
}
