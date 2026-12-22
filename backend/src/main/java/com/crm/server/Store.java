package com.crm.server;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;

/**
 * Single-file JSON database. The whole database lives in one JSON document
 * ({@code {seq, counters, settings, tables}}) rewritten on every mutation —
 * perfectly adequate for a single-plant deployment and trivial to back up.
 * All access is serialized on {@link #lock} by the HTTP layer.
 */
public class Store {
    public final Object lock = new Object();
    private final Path file;
    private Map<String, Object> root;
    private boolean dirty;

    public static final List<String> TABLE_NAMES = List.of(
            "employees", "users", "sessions", "accounts", "contacts", "opportunities", "leads", "tenders",
            "products", "batches", "quotations", "quotation_items", "orders", "order_items", "payments",
            "amc_contracts", "tickets", "welds", "activities", "leaves", "attendance", "certifications",
            "expenses", "audit_log");

    private static final Set<String> CREATED_AND_UPDATED = Set.of(
            "employees", "users", "accounts", "contacts", "opportunities", "leads", "tenders", "products",
            "batches", "quotations", "orders", "amc_contracts", "tickets", "welds", "activities", "leaves",
            "certifications", "expenses");
    private static final Set<String> CREATED_ONLY = Set.of("sessions", "payments", "audit_log");

    private static final Map<String, Map<String, Object>> DEFAULTS = new LinkedHashMap<>();
    private static final Map<String, List<String>> UNIQUE_SINGLE = new LinkedHashMap<>();
    private static final Map<String, List<String[]>> FKS = new LinkedHashMap<>();

    static {
        def("employees", "status", "active", "annual_target", 0L, "incentive_percent", 0L);
        def("users", "active", 1L);
        def("accounts", "country", "India", "rating", "B");
        def("opportunities", "stage", "enquiry", "probability", 10L, "value", 0L);
        def("leads", "status", "new", "score", 0L);
        def("tenders", "portal", "CPP Portal", "emd_amount", 0L, "emd_status", "not_required", "status", "identified");
        def("products", "unit", "Nos", "gst_rate", 18L, "price", 0L, "stock_qty", 0L, "reorder_level", 0L,
                "batch_tracked", 0L, "is_service", 0L, "rdso_approved", 0L, "active", 1L);
        def("batches", "qc_status", "pending", "inspection_status", "pending");
        def("quotations", "revision", 0L, "status", "draft", "approval_status", "not_required", "is_export", 0L,
                "currency", "INR", "exchange_rate", 1L, "freight", 0L, "subtotal", 0L, "discount_total", 0L,
                "taxable", 0L, "cgst", 0L, "sgst", 0L, "igst", 0L, "round_off", 0L, "total", 0L);
        def("quotation_items", "discount_percent", 0L, "gst_rate", 18L);
        def("orders", "status", "confirmed", "inspection_agency", "none", "inspection_status", "pending",
                "currency", "INR", "exchange_rate", 1L, "total", 0L, "total_inr", 0L, "amount_received", 0L);
        def("order_items", "discount_percent", 0L, "gst_rate", 18L);
        def("amc_contracts", "units", 1L, "value", 0L, "visit_frequency_days", 90L, "cancelled", 0L);
        def("tickets", "priority", "medium", "status", "open");
        def("welds", "usfd_status", "pending", "joint_status", "in_service");
        def("activities", "status", "planned");
        def("leaves", "status", "pending");
        def("attendance", "status", "present");
        def("expenses", "status", "submitted");

        UNIQUE_SINGLE.put("employees", List.of("emp_code"));
        UNIQUE_SINGLE.put("users", List.of("email", "employee_id"));
        UNIQUE_SINGLE.put("opportunities", List.of("opp_no"));
        UNIQUE_SINGLE.put("leads", List.of("lead_no"));
        UNIQUE_SINGLE.put("products", List.of("sku"));
        UNIQUE_SINGLE.put("batches", List.of("batch_no"));
        UNIQUE_SINGLE.put("quotations", List.of("quote_no"));
        UNIQUE_SINGLE.put("orders", List.of("order_no", "quotation_id"));
        UNIQUE_SINGLE.put("amc_contracts", List.of("contract_no"));
        UNIQUE_SINGLE.put("tickets", List.of("ticket_no"));
        UNIQUE_SINGLE.put("welds", List.of("weld_no"));
        UNIQUE_SINGLE.put("expenses", List.of("claim_no"));

        fk("employees", "users", "employee_id", "SET_NULL");
        fk("employees", "accounts", "owner_id", "SET_NULL");
        fk("employees", "opportunities", "owner_id", "SET_NULL");
        fk("employees", "leads", "owner_id", "SET_NULL");
        fk("employees", "tenders", "owner_id", "SET_NULL");
        fk("employees", "quotations", "owner_id", "SET_NULL");
        fk("employees", "orders", "owner_id", "SET_NULL");
        fk("employees", "amc_contracts", "owner_id", "SET_NULL");
        fk("employees", "tickets", "assigned_to", "SET_NULL");
        fk("employees", "tickets", "owner_id", "SET_NULL");
        fk("employees", "welds", "welder_id", "RESTRICT");
        fk("employees", "welds", "supervisor_id", "SET_NULL");
        fk("employees", "welds", "usfd_by", "SET_NULL");
        fk("employees", "employees", "manager_id", "SET_NULL");
        fk("employees", "activities", "owner_id", "SET_NULL");
        fk("employees", "leaves", "employee_id", "CASCADE");
        fk("employees", "attendance", "employee_id", "CASCADE");
        fk("employees", "certifications", "employee_id", "CASCADE");
        fk("employees", "expenses", "employee_id", "CASCADE");

        fk("users", "sessions", "user_id", "CASCADE");
        fk("users", "quotations", "approved_by", "SET_NULL");
        fk("users", "leaves", "decided_by", "SET_NULL");
        fk("users", "expenses", "decided_by", "SET_NULL");

        fk("accounts", "contacts", "account_id", "CASCADE");
        fk("accounts", "opportunities", "account_id", "RESTRICT");
        fk("accounts", "leads", "account_id", "SET_NULL");
        fk("accounts", "tenders", "account_id", "SET_NULL");
        fk("accounts", "quotations", "account_id", "RESTRICT");
        fk("accounts", "orders", "account_id", "RESTRICT");
        fk("accounts", "amc_contracts", "account_id", "RESTRICT");
        fk("accounts", "tickets", "account_id", "RESTRICT");
        fk("accounts", "welds", "account_id", "RESTRICT");

        fk("contacts", "opportunities", "contact_id", "SET_NULL");
        fk("contacts", "quotations", "contact_id", "SET_NULL");

        fk("opportunities", "leads", "opportunity_id", "SET_NULL");
        fk("opportunities", "tenders", "opportunity_id", "SET_NULL");
        fk("opportunities", "quotations", "opportunity_id", "SET_NULL");
        fk("opportunities", "orders", "opportunity_id", "SET_NULL");

        fk("products", "batches", "product_id", "RESTRICT");
        fk("products", "quotation_items", "product_id", "RESTRICT");
        fk("products", "order_items", "product_id", "RESTRICT");
        fk("products", "amc_contracts", "product_id", "SET_NULL");
        fk("products", "tickets", "product_id", "SET_NULL");

        fk("batches", "welds", "batch_id", "RESTRICT");
        fk("batches", "order_items", "batch_id", "SET_NULL");

        fk("quotations", "quotation_items", "quotation_id", "CASCADE");
        fk("quotations", "orders", "quotation_id", "SET_NULL");

        fk("orders", "order_items", "order_id", "CASCADE");
        fk("orders", "payments", "order_id", "CASCADE");

        fk("amc_contracts", "tickets", "contract_id", "SET_NULL");
    }

    private static void def(String table, Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        DEFAULTS.put(table, m);
    }

    private static void fk(String parent, String child, String field, String action) {
        FKS.computeIfAbsent(parent, k -> new ArrayList<>()).add(new String[]{child, field, action});
    }

    private Store(Path file, Map<String, Object> root) {
        this.file = file;
        this.root = root;
    }

    // ---------- structure ----------

    @SuppressWarnings("unchecked")
    private Map<String, Object> section(String name) {
        Object v = root.get(name);
        if (v instanceof Map) return (Map<String, Object>) v;
        Map<String, Object> m = new LinkedHashMap<>();
        root.put(name, m);
        return m;
    }

    @SuppressWarnings("unchecked")
    public Map<String, List<Map<String, Object>>> tables() {
        return (Map<String, List<Map<String, Object>>>) (Map<?, ?>) section("tables");
    }

    public List<Map<String, Object>> table(String name) {
        return tables().computeIfAbsent(name, k -> new ArrayList<>());
    }

    @SuppressWarnings("unchecked")
    public Map<String, Long> seq() {
        Map<String, Object> s = section("seq");
        Map<String, Long> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : s.entrySet()) out.put(e.getKey(), Vals.lng(e.getValue(), 1L));
        // keep the live map in sync by replacing contents on write operations only
        return out;
    }

    private long nextId(String table) {
        Map<String, Object> s = section("seq");
        long next;
        Object cur = s.get(table);
        if (cur instanceof Number) {
            next = ((Number) cur).longValue();
        } else {
            long max = 0;
            for (Map<String, Object> r : table(table)) {
                long id = Vals.lng(r.get("id"), 0);
                if (id > max) max = id;
            }
            next = max + 1;
        }
        s.put(table, next + 1);
        return next;
    }

    public Map<String, Object> counters() { return section("counters"); }

    public Map<String, Object> rawSettings() { return section("settings"); }

    /** FY-scoped running counters such as CI/QT/2026-27/0007 (see records.docNumber). */
    public long nextCounter(String key) {
        Map<String, Object> c = counters();
        long v = Vals.lng(c.get(key), 0) + 1;
        c.put(key, v);
        dirty = true;
        return v;
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> getSetting(String key, Map<String, Object> fallback) {
        Object v = rawSettings().get(key);
        Map<String, Object> merged = new LinkedHashMap<>(fallback);
        if (v instanceof Map) merged.putAll((Map<String, Object>) v);
        return merged;
    }

    public void setSetting(String key, Map<String, Object> value) {
        rawSettings().put(key, new LinkedHashMap<>(value));
        dirty = true;
    }

    public Map<String, Object> company() { return getSetting("company", Constants.defaultCompany()); }

    public Map<String, Object> policy() { return getSetting("policy", Constants.defaultPolicy()); }

    @SuppressWarnings("unchecked")
    public List<Integer> weeklyOffDays() {
        Object v = policy().get("weeklyOffDays");
        List<Integer> out = new ArrayList<>();
        if (v instanceof List<?> list) {
            for (Object o : list) out.add((int) Vals.lng(o, 0));
        }
        if (out.isEmpty()) out.add(0);
        return out;
    }

    // ---------- load / save ----------

    public static Store open(Path file) throws IOException {
        Map<String, Object> root;
        if (file != null && Files.exists(file) && Files.size(file) > 0) {
            String text = Files.readString(file, StandardCharsets.UTF_8);
            root = Json.parseObj(text);
        } else {
            root = emptyRoot();
        }
        Store s = new Store(file, root);
        s.normalizeRoot();
        return s;
    }

    public static Map<String, Object> emptyRoot() {
        Map<String, Object> root = new LinkedHashMap<>();
        root.put("seq", new LinkedHashMap<>());
        root.put("counters", new LinkedHashMap<>());
        root.put("settings", new LinkedHashMap<>());
        Map<String, List<Map<String, Object>>> tables = new LinkedHashMap<>();
        for (String t : TABLE_NAMES) tables.put(t, new ArrayList<>());
        root.put("tables", tables);
        return root;
    }

    @SuppressWarnings("unchecked")
    private void normalizeRoot() {
        if (!root.containsKey("seq")) root.put("seq", new LinkedHashMap<>());
        if (!root.containsKey("counters")) root.put("counters", new LinkedHashMap<>());
        if (!root.containsKey("settings")) root.put("settings", new LinkedHashMap<>());
        Map<String, List<Map<String, Object>>> tables = tables();
        for (String t : TABLE_NAMES) tables.computeIfAbsent(t, k -> new ArrayList<>());
    }

    /** Replace the whole database (used when loading the demo seed fixture). */
    public void adoptRoot(Map<String, Object> newRoot) {
        this.root = newRoot;
        normalizeRoot();
        dirty = true;
    }

    public Map<String, Object> root() { return root; }

    public void markDirty() { dirty = true; }

    public boolean isDirty() { return dirty; }

    public void saveIfDirty() throws IOException {
        if (!dirty || file == null) return;
        save();
        dirty = false;
    }

    public void save() throws IOException {
        if (file == null) return;
        Path parent = file.toAbsolutePath().getParent();
        if (parent != null) Files.createDirectories(parent);
        Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
        Files.writeString(tmp, Json.write(root), StandardCharsets.UTF_8);
        try {
            Files.move(tmp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    public boolean hasUsers() {
        return !table("users").isEmpty();
    }

    // ---------- row access ----------

    public Map<String, Object> find(String table, long id) {
        for (Map<String, Object> r : table(table)) {
            if (Vals.lng(r.get("id"), -1) == id) return r;
        }
        return null;
    }

    public Map<String, Object> find(String table, Object idValue) {
        Long id = Vals.lngObj(idValue);
        return id == null ? null : find(table, id.longValue());
    }

    public List<Map<String, Object>> all(String table) {
        return new ArrayList<>(table(table));
    }

    public List<Map<String, Object>> where(String table, Predicate<Map<String, Object>> pred) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : table(table)) if (pred.test(r)) out.add(r);
        return out;
    }

    public Map<String, Object> firstWhere(String table, Predicate<Map<String, Object>> pred) {
        for (Map<String, Object> r : table(table)) if (pred.test(r)) return r;
        return null;
    }

    public long countWhere(String table, Predicate<Map<String, Object>> pred) {
        long n = 0;
        for (Map<String, Object> r : table(table)) if (pred.test(r)) n++;
        return n;
    }

    public String nameOf(String table, Object idValue) {
        Map<String, Object> r = find(table, idValue);
        return r == null ? null : Vals.getStr(r, "name");
    }

    // ---------- mutations ----------

    private static Object normalizeValue(Object v) {
        if (v instanceof Boolean b) return b ? 1L : 0L;
        return v;
    }

    private void checkUnique(String table, Map<String, Object> data, long excludeId) {
        List<String> fields = UNIQUE_SINGLE.get(table);
        if (fields != null) {
            for (String f : fields) {
                if (!data.containsKey(f) || data.get(f) == null) continue;
                Object wanted = data.get(f);
                for (Map<String, Object> r : table(table)) {
                    if (Vals.lng(r.get("id"), -1) == excludeId) continue;
                    Object existing = r.get(f);
                    boolean same = (table.equals("users") && f.equals("email"))
                            ? String.valueOf(existing).equalsIgnoreCase(String.valueOf(wanted))
                            : (existing instanceof Number && wanted instanceof Number
                               ? Double.compare(((Number) existing).doubleValue(), ((Number) wanted).doubleValue()) == 0
                               : java.util.Objects.equals(existing, wanted));
                    if (same) {
                        throw new HttpError(409, "A record with this " + f + " already exists");
                    }
                }
            }
        }
        if (table.equals("attendance")) {
            Long emp = Vals.lngObj(data.get("employee_id"));
            String date = Vals.str(data.get("date"));
            if (emp != null && date != null) {
                for (Map<String, Object> r : table(table)) {
                    if (Vals.lng(r.get("id"), -1) == excludeId) continue;
                    if (Vals.lngObj(r.get("employee_id")) != null && Vals.lngObj(r.get("employee_id")).equals(emp)
                            && date.equals(Vals.str(r.get("date")))) {
                        throw new HttpError(409, "A record with this employee_id, attendance.date already exists");
                    }
                }
            }
        }
    }

    public Map<String, Object> insert(String table, Map<String, Object> data) {
        checkUnique(table, data, -1);
        Map<String, Object> row = new LinkedHashMap<>();
        Map<String, Object> defaults = DEFAULTS.get(table);
        if (defaults != null) row.putAll(defaults);
        if (table.equals("opportunities") && !data.containsKey("stage_changed_at")) {
            row.put("stage_changed_at", TimeUtil.nowIso());
        }
        for (Map.Entry<String, Object> e : data.entrySet()) {
            if (e.getValue() == null && !e.getKey().equals("id")) {
                // Explicit null in the payload is stored as NULL (SQL INSERT semantics).
                row.put(e.getKey(), null);
            } else if (e.getValue() != null) {
                row.put(e.getKey(), normalizeValue(e.getValue()));
            }
        }
        if (!table.equals("sessions")) {
            row.put("id", nextId(table));
        }
        String now = TimeUtil.nowIso();
        if (CREATED_AND_UPDATED.contains(table)) {
            row.putIfAbsent("created_at", now);
            row.putIfAbsent("updated_at", now);
            row.put("created_at", row.get("created_at") == null ? now : row.get("created_at"));
            row.put("updated_at", row.get("updated_at") == null ? now : row.get("updated_at"));
        } else if (CREATED_ONLY.contains(table)) {
            if (row.get("created_at") == null) row.put("created_at", now);
        }
        table(table).add(row);
        dirty = true;
        return row;
    }

    /** Raw insert used only for seed/admin bootstrap (no unique checks, explicit values kept). */
    public Map<String, Object> insertRaw(String table, Map<String, Object> data) {
        Map<String, Object> row = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : data.entrySet()) row.put(e.getKey(), normalizeValue(e.getValue()));
        if (!table.equals("sessions") && row.get("id") == null) row.put("id", nextId(table));
        String now = TimeUtil.nowIso();
        if (CREATED_AND_UPDATED.contains(table)) {
            row.putIfAbsent("created_at", now);
            row.putIfAbsent("updated_at", now);
        } else if (CREATED_ONLY.contains(table)) {
            row.putIfAbsent("created_at", now);
        }
        table(table).add(row);
        dirty = true;
        return row;
    }

    public void update(String table, long id, Map<String, Object> patch) {
        update(table, id, patch, true);
    }

    public void update(String table, long id, Map<String, Object> patch, boolean touch) {
        Map<String, Object> row = find(table, id);
        if (row == null) return;
        checkUnique(table, patch, id);
        for (Map.Entry<String, Object> e : patch.entrySet()) {
            if (e.getKey().equals("id")) continue;
            row.put(e.getKey(), normalizeValue(e.getValue()));
        }
        if (touch && CREATED_AND_UPDATED.contains(table)) {
            row.put("updated_at", TimeUtil.nowIso());
        }
        dirty = true;
    }

    /** Set a field on every matching row without touching updated_at (FK-style actions). */
    public void updateWhere(String table, Predicate<Map<String, Object>> pred, String field, Object value) {
        for (Map<String, Object> r : table(table)) {
            if (pred.test(r)) {
                r.put(field, normalizeValue(value));
                dirty = true;
            }
        }
    }

    public void deleteRow(String table, long id) {
        table(table).removeIf(r -> Vals.lng(r.get("id"), -1) == id);
        dirty = true;
    }

    /** Throws 409 if a RESTRICT child still references this row. */
    public void assertDeletable(String table, long id) {
        for (String[] fk : FKS.getOrDefault(table, List.of())) {
            if (!fk[2].equals("RESTRICT")) continue;
            String childTable = fk[0], field = fk[1];
            for (Map<String, Object> r : table(childTable)) {
                if (Vals.lng(r.get(field), -1) == id) {
                    throw new HttpError(409, "This record is linked to other records, so the change is not allowed");
                }
            }
        }
    }

    /** Applies CASCADE / SET_NULL actions and removes the row. Call assertDeletable first. */
    public void applyDelete(String table, long id) {
        for (String[] fk : FKS.getOrDefault(table, List.of())) {
            String childTable = fk[0], field = fk[1], action = fk[2];
            if (action.equals("CASCADE")) {
                List<Long> childIds = new ArrayList<>();
                for (Map<String, Object> r : table(childTable)) {
                    Object v = r.get(field);
                    if (v instanceof Number && ((Number) v).longValue() == id) childIds.add(Vals.lng(r.get("id"), -1));
                }
                for (Long cid : childIds) {
                    assertDeletable(childTable, cid);
                    applyDelete(childTable, cid);
                }
            } else if (action.equals("SET_NULL")) {
                updateWhere(childTable, r -> Vals.lng(r.get(field), -1) == id, field, null);
            }
        }
        deleteRow(table, id);
    }

    public void delete(String table, long id) {
        assertDeletable(table, id);
        applyDelete(table, id);
    }
}
