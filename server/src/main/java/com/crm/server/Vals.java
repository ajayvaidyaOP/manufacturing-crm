package com.crm.server;

import java.util.Map;

/** Small helpers for reading loosely-typed row values (Long/Double/String/Boolean/null). */
public final class Vals {
    private Vals() {}

    public static String str(Object o) {
        if (o == null) return null;
        if (o instanceof String s) return s;
        if (o instanceof Double d && d == Math.rint(d) && Math.abs(d) < 1e15) return String.valueOf(d.longValue());
        return String.valueOf(o);
    }

    public static String str(Object o, String def) {
        String s = str(o);
        return s == null ? def : s;
    }

    public static double num(Object o) { return num(o, 0.0); }

    public static double num(Object o, double def) {
        if (o == null) return def;
        if (o instanceof Number n) return n.doubleValue();
        if (o instanceof String s) {
            try { return Double.parseDouble(s.trim()); } catch (Exception e) { return def; }
        }
        if (o instanceof Boolean b) return b ? 1.0 : 0.0;
        return def;
    }

    public static long lng(Object o, long def) {
        if (o == null) return def;
        if (o instanceof Number n) return n.longValue();
        if (o instanceof String s) {
            try { return Long.parseLong(s.trim()); } catch (Exception e) { return def; }
        }
        if (o instanceof Boolean b) return b ? 1L : 0L;
        return def;
    }

    public static Long lngObj(Object o) {
        if (o == null) return null;
        if (o instanceof Number n) return n.longValue();
        if (o instanceof String s && !s.isBlank()) {
            try { return Long.parseLong(s.trim()); } catch (Exception e) { return null; }
        }
        return null;
    }

    public static boolean truthy(Object o) {
        if (o == null) return false;
        if (o instanceof Boolean b) return b;
        if (o instanceof Number n) return n.doubleValue() != 0;
        if (o instanceof String s) return s.equals("1") || s.equalsIgnoreCase("true");
        return false;
    }

    /** int 1/0 form used by integer DB columns. */
    public static long bit(boolean b) { return b ? 1L : 0L; }

    public static Object raw(Map<String, Object> row, String key) {
        return row == null ? null : row.get(key);
    }

    public static String getStr(Map<String, Object> row, String key) {
        return row == null ? null : str(row.get(key));
    }

    public static double getNum(Map<String, Object> row, String key) {
        return row == null ? 0.0 : num(row.get(key));
    }

    public static Long getId(Map<String, Object> row, String key) {
        return row == null ? null : lngObj(row.get(key));
    }

    /** Numbers compare numerically, strings lexicographically; nulls handled by caller. */
    public static int compare(Object a, Object b) {
        if (a instanceof Number na && b instanceof Number nb) {
            return Double.compare(na.doubleValue(), nb.doubleValue());
        }
        if (a instanceof Number na && b instanceof String sb) {
            Double d = tryDouble(sb);
            if (d != null) return Double.compare(na.doubleValue(), d);
        }
        if (a instanceof String sa && b instanceof Number nb) {
            Double d = tryDouble(sa);
            if (d != null) return Double.compare(d, nb.doubleValue());
        }
        return String.valueOf(a).compareTo(String.valueOf(b));
    }

    private static Double tryDouble(String s) {
        try { return Double.parseDouble(s.trim()); } catch (Exception e) { return null; }
    }

    /** Equality with SQL-ish semantics: numeric columns compare numerically to query strings. */
    public static boolean sqlEq(Object columnValue, String param) {
        if (columnValue == null || param == null) return false;
        if (columnValue instanceof Number n) {
            Double d = tryDouble(param);
            return d != null && Double.compare(n.doubleValue(), d) == 0;
        }
        if (columnValue instanceof Boolean b) {
            return param.equals(b ? "1" : "0") || param.equalsIgnoreCase(b.toString());
        }
        return String.valueOf(columnValue).equals(param);
    }
}
