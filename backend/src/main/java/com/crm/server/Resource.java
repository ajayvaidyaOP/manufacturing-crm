package com.crm.server;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.function.Predicate;

/**
 * Generic CRUD for a table: list with search/filters/sort/pagination ("mine"),
 * get one, create, patch and delete — with owner restrictions and audit writes.
 * Mirrors the behaviour the Express resourceRouter provided.
 */
public final class Resource {
    public interface Presenter {
        Map<String, Object> present(Store s, MiniHttp.Ctx ctx, Map<String, Object> raw);
    }

    @FunctionalInterface
    public interface BeforeCreate {
        Map<String, Object> apply(Store s, MiniHttp.Ctx ctx, Map<String, Object> data);
    }

    @FunctionalInterface
    public interface BeforeUpdate {
        Map<String, Object> apply(Store s, MiniHttp.Ctx ctx, Map<String, Object> data, Map<String, Object> existingPresented);
    }

    @FunctionalInterface
    public interface After {
        void apply(Store s, MiniHttp.Ctx ctx, Map<String, Object> presented, Map<String, Object> existingPresented);
    }

    @FunctionalInterface
    public interface BeforeDelete {
        void apply(Store s, MiniHttp.Ctx ctx, Map<String, Object> existingPresented);
    }

    @FunctionalInterface
    public interface FilterFn {
        boolean test(String value, Map<String, Object> presented, MiniHttp.Ctx ctx);
    }

    public static final class Cfg {
        public String module;
        public String table;
        public String entity;
        public LinkedHashMap<String, Validate.F> createSpec;
        public LinkedHashMap<String, Validate.F> updateSpec; // null → partial(createSpec)
        public Presenter presenter;
        public List<String> searchKeys = List.of();
        public final LinkedHashMap<String, FilterFn> filters = new LinkedHashMap<>();
        public Map<String, String> sorts = Map.of();
        public Comparator<Map<String, Object>> defaultSort;
        public String ownerColumn;
        public Function<Map<String, Object>, String> title;
        public BeforeCreate beforeCreate;
        public BeforeUpdate beforeUpdate;
        public BeforeDelete beforeDelete;
        public After afterCreate;
        public After afterUpdate;
        public Function<MiniHttp.Ctx, Predicate<Map<String, Object>>> extraFilter;
        public boolean listOnly;
    }

    private final Cfg cfg;

    public Resource(Cfg cfg) {
        this.cfg = cfg;
    }

    public void register(MiniHttp.Router router, String base) {
        router.get(base, cfg.module, 'r', this::list);
        router.get(base + "/:id", cfg.module, 'r', this::getOne);
        if (!cfg.listOnly) {
            router.post(base, cfg.module, 'c', this::create);
            router.patch(base + "/:id", cfg.module, 'u', this::update);
            router.delete(base + "/:id", cfg.module, 'd', this::delete);
        }
    }

    public Map<String, Object> present(Store s, MiniHttp.Ctx ctx, Map<String, Object> raw) {
        return cfg.presenter.present(s, ctx, raw);
    }

    public Map<String, Object> mustFindPresented(Store s, MiniHttp.Ctx ctx, long id) {
        Map<String, Object> raw = s.find(cfg.table, id);
        if (raw == null) throw HttpError.notFound(cfg.entity);
        return present(s, ctx, raw);
    }

    // ---------- sorting helpers ----------

    /** Compare with explicit null placement (absolute, regardless of direction). */
    public static int compareWithNulls(Object a, Object b, boolean desc, boolean nullsLast) {
        if (a == null && b == null) return 0;
        if (a == null) return nullsLast ? 1 : -1;
        if (b == null) return nullsLast ? -1 : 1;
        int c = Vals.compare(a, b);
        return desc ? -c : c;
    }

    /** Explicit ?sort= keys: NULLS LAST in both directions (like the SQL it replaces). */
    public static Comparator<Map<String, Object>> byKey(String key, boolean desc) {
        return (a, b) -> compareWithNulls(a.get(key), b.get(key), desc, true);
    }

    /** Default sorts: SQLite puts NULLs first ascending, last descending. */
    public static Comparator<Map<String, Object>> byKeyDefault(String key, boolean desc) {
        return (a, b) -> compareWithNulls(a.get(key), b.get(key), desc, desc);
    }

    public static Comparator<Map<String, Object>> idDesc() {
        return (a, b) -> {
            Long ai = Vals.lngObj(a.get("id"));
            Long bi = Vals.lngObj(b.get("id"));
            if (ai == null && bi == null) return 0;
            if (ai == null) return 1;
            if (bi == null) return -1;
            return Long.compare(bi, ai);
        };
    }

    public static FilterFn eq(String presentedKey) {
        return (value, presented, ctx) -> Vals.sqlEq(presented.get(presentedKey), value);
    }

    // ---------- list ----------

    public MiniHttp.Reply list(MiniHttp.Ctx ctx) {
        return MiniHttp.Reply.ok(page(ctx, cfg.table, cfg.presenter, cfg.searchKeys, cfg.filters,
                cfg.sorts, cfg.defaultSort, cfg.ownerColumn,
                cfg.extraFilter == null ? null : cfg.extraFilter.apply(ctx)));
    }

    /** Shared list pipeline: search → filters → mine → sort → paginate. Returns the page map. */
    public static Map<String, Object> page(MiniHttp.Ctx ctx, String table, Presenter presenter,
                                           List<String> searchKeys, Map<String, FilterFn> filters,
                                           Map<String, String> sorts,
                                           Comparator<Map<String, Object>> defaultSort,
                                           String ownerColumn,
                                           Predicate<Map<String, Object>> extra) {
        Store s = ctx.store;
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> raw : s.table(table)) rows.add(presenter.present(s, ctx, raw));

        String q = ctx.q("q");
        if (q != null && searchKeys != null && !searchKeys.isEmpty()) {
            String needle = q.toLowerCase();
            rows.removeIf(r -> {
                for (String key : searchKeys) {
                    Object v = r.get(key);
                    if (v != null && String.valueOf(v).toLowerCase().contains(needle)) return false;
                }
                return true;
            });
        }
        if (filters != null) {
            for (Map.Entry<String, FilterFn> e : filters.entrySet()) {
                String value = ctx.q(e.getKey());
                if (value == null) continue;
                rows.removeIf(r -> !e.getValue().test(value, r, ctx));
            }
        }
        if ("1".equals(ctx.q("mine")) && ownerColumn != null) {
            Long me = ctx.user == null ? null : ctx.user.employeeId();
            rows.removeIf(r -> !Objects.equals(Vals.lngObj(r.get(ownerColumn)), me));
        }
        if (extra != null) rows.removeIf(extra.negate());

        String sortKey = ctx.q("sort");
        String sortColumn = sortKey == null ? null : (sorts == null ? null : sorts.get(sortKey));
        Comparator<Map<String, Object>> cmp;
        if (sortColumn != null) {
            boolean desc = "desc".equals(ctx.q("dir"));
            cmp = byKey(sortColumn, desc).thenComparing(idDesc());
        } else if (defaultSort != null) {
            cmp = defaultSort.thenComparing(idDesc());
        } else {
            cmp = idDesc();
        }
        rows.sort(cmp);

        int pageSize = clampInt(ctx.q("pageSize"), 20, 1, 500);
        int page = Math.max(clampInt(ctx.q("page"), 1, 1, Integer.MAX_VALUE), 1);
        int total = rows.size();
        int from = Math.min((page - 1) * pageSize, total);
        int to = Math.min(from + pageSize, total);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", new ArrayList<>(rows.subList(from, to)));
        out.put("total", (long) total);
        out.put("page", (long) page);
        out.put("pageSize", (long) pageSize);
        return out;
    }

    private static int clampInt(String v, int def, int min, int max) {
        if (v == null) return def;
        try {
            int n = Integer.parseInt(v);
            return Math.min(Math.max(n, min), max);
        } catch (Exception e) {
            return def;
        }
    }

    // ---------- single-record endpoints ----------

    public MiniHttp.Reply getOne(MiniHttp.Ctx ctx) {
        long id = ctx.idParam();
        return MiniHttp.Reply.ok(mustFindPresented(ctx.store, ctx, id));
    }

    public MiniHttp.Reply create(MiniHttp.Ctx ctx) {
        Store s = ctx.store;
        Map<String, Object> data = Validate.validate(ctx.body(), cfg.createSpec, false);
        // Creation skips nulls so column defaults apply.
        data.values().removeIf(Objects::isNull);
        if (cfg.ownerColumn != null && !data.containsKey(cfg.ownerColumn)) {
            data.put(cfg.ownerColumn, ctx.user.employeeId());
        }
        if (cfg.beforeCreate != null) data = cfg.beforeCreate.apply(s, ctx, data);
        Map<String, Object> raw = s.insert(cfg.table, data);
        long id = Vals.lng(raw.get("id"), -1);
        Map<String, Object> presented = present(s, ctx, s.find(cfg.table, id));
        if (cfg.afterCreate != null) cfg.afterCreate.apply(s, ctx, presented, presented);
        Records.audit(s, ctx.user, "create", cfg.entity, id, cfg.title == null ? null : cfg.title.apply(presented));
        return MiniHttp.Reply.created(present(s, ctx, s.find(cfg.table, id)));
    }

    public MiniHttp.Reply update(MiniHttp.Ctx ctx) {
        Store s = ctx.store;
        long id = ctx.idParam();
        Map<String, Object> raw = s.find(cfg.table, id);
        if (raw == null) throw HttpError.notFound(cfg.entity);
        Map<String, Object> existingPresented = present(s, ctx, raw);
        if (cfg.ownerColumn != null) assertCanEdit(ctx.user, raw, cfg.ownerColumn);

        LinkedHashMap<String, Validate.F> spec = cfg.updateSpec != null ? cfg.updateSpec : cfg.createSpec;
        Map<String, Object> data = Validate.validate(ctx.body(), spec, true);
        if (cfg.ownerColumn != null && Auth.OWNER_RESTRICTED.contains(ctx.user.role())
                && data.containsKey(cfg.ownerColumn)) {
            Object wanted = data.get(cfg.ownerColumn);
            if (!valueEquals(wanted, raw.get(cfg.ownerColumn)) && !valueEquals(wanted, ctx.user.employeeId())) {
                throw HttpError.forbidden("Only a manager can reassign records");
            }
        }
        if (cfg.beforeUpdate != null) data = cfg.beforeUpdate.apply(s, ctx, data, existingPresented);

        Map<String, Object> rawBefore = new LinkedHashMap<>(raw);
        List<String> changed = new ArrayList<>();
        for (Map.Entry<String, Object> e : data.entrySet()) {
            if (!valueEquals(e.getValue(), rawBefore.get(e.getKey()))) changed.add(e.getKey());
        }
        s.update(cfg.table, id, data);
        Map<String, Object> updatedPresented = present(s, ctx, s.find(cfg.table, id));
        if (cfg.afterUpdate != null) cfg.afterUpdate.apply(s, ctx, updatedPresented, existingPresented);
        if (!changed.isEmpty()) {
            String title = cfg.title == null ? null : cfg.title.apply(updatedPresented);
            Records.audit(s, ctx.user, "update", cfg.entity, id,
                    (title == null ? "" : title) + " — changed " + String.join(", ", changed));
        }
        return MiniHttp.Reply.ok(present(s, ctx, s.find(cfg.table, id)));
    }

    public MiniHttp.Reply delete(MiniHttp.Ctx ctx) {
        Store s = ctx.store;
        long id = ctx.idParam();
        Map<String, Object> raw = s.find(cfg.table, id);
        if (raw == null) throw HttpError.notFound(cfg.entity);
        Map<String, Object> presented = present(s, ctx, raw);
        s.assertDeletable(cfg.table, id);
        if (cfg.beforeDelete != null) cfg.beforeDelete.apply(s, ctx, presented);
        s.applyDelete(cfg.table, id);
        Records.audit(s, ctx.user, "delete", cfg.entity, id, cfg.title == null ? null : cfg.title.apply(presented));
        return MiniHttp.Reply.noContent();
    }

    // ---------- shared helpers ----------

    public static void assertCanEdit(Auth.AuthUser user, Map<String, Object> row) {
        assertCanEdit(user, row, "owner_id");
    }

    public static void assertCanEdit(Auth.AuthUser user, Map<String, Object> row, String ownerColumn) {
        Object owner = row.get(ownerColumn);
        if (owner != null && Auth.OWNER_RESTRICTED.contains(user.role())
                && !valueEquals(owner, user.employeeId())) {
            throw HttpError.forbidden("Only the owner or a manager can change this record");
        }
    }

    public static boolean valueEquals(Object a, Object b) {
        Object na = a instanceof Boolean ? Vals.bit((Boolean) a) : a;
        Object nb = b instanceof Boolean ? Vals.bit((Boolean) b) : b;
        if (na == null || nb == null) return na == nb;
        if (na instanceof Number n1 && nb instanceof Number n2) {
            return Double.compare(n1.doubleValue(), n2.doubleValue()) == 0;
        }
        return Objects.equals(na, nb);
    }
}
