package com.crm.server;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Field validation/coercion for HTML-form payloads, mirroring the old zod field
 * builders: "nullable" variants turn '' into NULL (clears the value), "optional"
 * variants turn '' into "not provided" (leaves the column alone on update).
 * Errors throw HttpError(400) with a per-field details map.
 */
public final class Validate {
    private Validate() {}

    public enum Kind {
        REQ_TEXT, TEXT, OPT_TEXT, REQ_DATE, DATE, OPT_DATE, REQ_NUM, NUM, OPT_NUM,
        REQ_ID, ID, BOOL, REQ_ONEOF, ONEOF, OPT_ONEOF, EMAIL, PHONE, GSTIN, ANY
    }

    public static final class F {
        final Kind kind;
        final int maxLen;
        final double min;
        final double max;
        final List<String> values;

        private F(Kind kind, int maxLen, double min, double max, List<String> values) {
            this.kind = kind;
            this.maxLen = maxLen;
            this.min = min;
            this.max = max;
            this.values = values;
        }

        public static F reqText(int max) { return new F(Kind.REQ_TEXT, max, 0, 0, null); }
        public static F text(int max) { return new F(Kind.TEXT, max, 0, 0, null); }
        public static F optText(int max) { return new F(Kind.OPT_TEXT, max, 0, 0, null); }
        public static F reqDate() { return new F(Kind.REQ_DATE, 0, 0, 0, null); }
        public static F date() { return new F(Kind.DATE, 0, 0, 0, null); }
        public static F optDate() { return new F(Kind.OPT_DATE, 0, 0, 0, null); }
        public static F reqNum(double min, double max) { return new F(Kind.REQ_NUM, 0, min, max, null); }
        public static F reqNum(double min) { return reqNum(min, 1e12); }
        public static F num(double min, double max) { return new F(Kind.NUM, 0, min, max, null); }
        public static F num(double min) { return num(min, 1e12); }
        public static F optNum(double min, double max) { return new F(Kind.OPT_NUM, 0, min, max, null); }
        public static F optNum(double min) { return optNum(min, 1e12); }
        public static F reqId() { return new F(Kind.REQ_ID, 0, 0, 0, null); }
        public static F id() { return new F(Kind.ID, 0, 0, 0, null); }
        public static F bool() { return new F(Kind.BOOL, 0, 0, 0, null); }
        public static F reqOneOf(List<String> v) { return new F(Kind.REQ_ONEOF, 0, 0, 0, v); }
        public static F oneOf(List<String> v) { return new F(Kind.ONEOF, 0, 0, 0, v); }
        public static F optOneOf(List<String> v) { return new F(Kind.OPT_ONEOF, 0, 0, 0, v); }
        public static F email() { return new F(Kind.EMAIL, 200, 0, 0, null); }
        public static F phone() { return new F(Kind.PHONE, 0, 0, 0, null); }
        public static F gstin() { return new F(Kind.GSTIN, 0, 0, 0, null); }
        public static F any() { return new F(Kind.ANY, 0, 0, 0, null); }
    }

    private static final Pattern EMAIL_RE = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern PHONE_RE = Pattern.compile("^\\+?[0-9 ()-]{7,20}$");
    private static final Pattern GSTIN_RE = Pattern.compile("^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$");
    private static final DateTimeFormatter STRICT_DATE =
            DateTimeFormatter.ISO_LOCAL_DATE.withResolverStyle(ResolverStyle.STRICT);

    private static boolean blankStr(Object v) {
        return v instanceof String s && s.trim().isEmpty();
    }

    private static String asString(Object v) {
        if (v instanceof String s) return s;
        return null;
    }

    private static Double toDouble(Object v) {
        if (v instanceof Number n) return n.doubleValue();
        if (v instanceof String s && !s.trim().isEmpty()) {
            try { return Double.parseDouble(s.trim()); } catch (Exception e) { return null; }
        }
        return null;
    }

    private static Object numOut(double d) {
        if (d == Math.rint(d) && Math.abs(d) < 1e15) return (long) d;
        return d;
    }

    private static boolean validDate(String s) {
        try {
            LocalDate.parse(s, STRICT_DATE);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Validates {@code input} against {@code spec}, returning cleaned values for the
     * keys that were provided (absent stays absent). With {@code partial} (PATCH),
     * required fields may be omitted.
     */
    public static Map<String, Object> validate(Map<String, Object> input, LinkedHashMap<String, F> spec, boolean partial) {
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, String> details = new LinkedHashMap<>();
        if (input == null) input = Map.of();

        for (Map.Entry<String, F> e : spec.entrySet()) {
            String name = e.getKey();
            F f = e.getValue();
            boolean present = input.containsKey(name);
            Object v = input.get(name);

            switch (f.kind) {
                case ANY -> {
                    if (present && v != null) out.put(name, v);
                }
                case REQ_TEXT -> {
                    if (!present) { if (!partial) details.put(name, "Required"); }
                    else {
                        String s = asString(v);
                        if (s == null || s.trim().isEmpty()) details.put(name, "Required");
                        else if (s.trim().length() > f.maxLen) details.put(name, "Must be at most " + f.maxLen + " characters");
                        else out.put(name, s.trim());
                    }
                }
                case TEXT -> {
                    if (!present) { /* skip */ }
                    else if (v == null || blankStr(v)) out.put(name, null);
                    else {
                        String s = asString(v);
                        if (s == null) details.put(name, "Must be text");
                        else if (s.trim().length() > f.maxLen) details.put(name, "Must be at most " + f.maxLen + " characters");
                        else out.put(name, s.trim());
                    }
                }
                case OPT_TEXT -> {
                    if (!present || v == null || blankStr(v)) { /* skip */ }
                    else {
                        String s = asString(v);
                        if (s == null) details.put(name, "Must be text");
                        else if (s.trim().length() > f.maxLen) details.put(name, "Must be at most " + f.maxLen + " characters");
                        else out.put(name, s.trim());
                    }
                }
                case DATE -> {
                    if (!present) { /* skip */ }
                    else if (v == null || blankStr(v)) out.put(name, null);
                    else {
                        String s = asString(v);
                        if (s == null || !validDate(s.trim())) details.put(name, "Use YYYY-MM-DD");
                        else out.put(name, s.trim());
                    }
                }
                case OPT_DATE -> {
                    if (!present || v == null || blankStr(v)) { /* skip */ }
                    else {
                        String s = asString(v);
                        if (s == null || !validDate(s.trim())) details.put(name, "Use YYYY-MM-DD");
                        else out.put(name, s.trim());
                    }
                }
                case REQ_DATE -> {
                    if (!present) { if (!partial) details.put(name, "Pick a date"); }
                    else {
                        String s = asString(v);
                        if (s == null || s.trim().isEmpty()) details.put(name, "Pick a date");
                        else if (!validDate(s.trim())) details.put(name, "Use YYYY-MM-DD");
                        else out.put(name, s.trim());
                    }
                }
                case NUM, OPT_NUM -> {
                    boolean optSkip = f.kind == Kind.OPT_NUM;
                    if (!present) { /* skip */ }
                    else if (v == null || blankStr(v)) { if (!optSkip) out.put(name, null); }
                    else {
                        Double d = toDouble(v);
                        if (d == null) details.put(name, "Enter a number");
                        else if (d < f.min || d > f.max) details.put(name, "Must be between " + plain(f.min) + " and " + plain(f.max));
                        else out.put(name, numOut(d));
                    }
                }
                case REQ_NUM -> {
                    if (!present) { if (!partial) details.put(name, "Enter a number"); }
                    else {
                        Double d = toDouble(v);
                        if (d == null) details.put(name, "Enter a number");
                        else if (d < f.min || d > f.max) details.put(name, "Must be between " + plain(f.min) + " and " + plain(f.max));
                        else out.put(name, numOut(d));
                    }
                }
                case ID -> {
                    if (!present) { /* skip */ }
                    else if (v == null || blankStr(v)) out.put(name, null);
                    else {
                        Double d = toDouble(v);
                        if (d == null || d != Math.rint(d) || d <= 0) details.put(name, "Invalid id");
                        else out.put(name, (long) d.doubleValue());
                    }
                }
                case REQ_ID -> {
                    if (!present) { if (!partial) details.put(name, "Required"); }
                    else if (v == null || blankStr(v)) details.put(name, "Required");
                    else {
                        Double d = toDouble(v);
                        if (d == null || d != Math.rint(d) || d <= 0) details.put(name, "Invalid id");
                        else out.put(name, (long) d.doubleValue());
                    }
                }
                case BOOL -> {
                    if (!present || v == null) { /* skip */ }
                    else out.put(name, v.equals(Boolean.TRUE) || v.equals(1L) || v.equals(1)
                            || "true".equals(v) || "1".equals(v));
                }
                case ONEOF, OPT_ONEOF -> {
                    boolean skip = f.kind == Kind.OPT_ONEOF;
                    if (!present) { /* skip */ }
                    else if (v == null || blankStr(v)) { if (!skip) out.put(name, null); }
                    else {
                        String s = asString(v);
                        if (s == null || !f.values.contains(s)) details.put(name, "Invalid value");
                        else out.put(name, s);
                    }
                }
                case REQ_ONEOF -> {
                    if (!present) { if (!partial) details.put(name, "Required"); }
                    else {
                        String s = asString(v);
                        if (s == null || !f.values.contains(s)) details.put(name, "Invalid value");
                        else out.put(name, s);
                    }
                }
                case EMAIL -> {
                    if (!present) { /* skip */ }
                    else if (v == null || blankStr(v)) out.put(name, null);
                    else {
                        String s = asString(v);
                        if (s == null || s.trim().length() > 200 || !EMAIL_RE.matcher(s.trim()).matches()) details.put(name, "Enter a valid email");
                        else out.put(name, s.trim());
                    }
                }
                case PHONE -> {
                    if (!present) { /* skip */ }
                    else if (v == null || blankStr(v)) out.put(name, null);
                    else {
                        String s = asString(v);
                        if (s == null || !PHONE_RE.matcher(s.trim()).matches()) details.put(name, "Enter a valid phone number");
                        else out.put(name, s.trim());
                    }
                }
                case GSTIN -> {
                    if (!present) { /* skip */ }
                    else if (v == null || blankStr(v)) out.put(name, null);
                    else {
                        String s = asString(v);
                        if (s == null) details.put(name, "GSTIN must be 15 characters");
                        else {
                            String t = s.trim().toUpperCase();
                            if (t.isEmpty()) out.put(name, null);
                            else if (!GSTIN_RE.matcher(t).matches()) details.put(name, "GSTIN must be 15 characters");
                            else out.put(name, t);
                        }
                    }
                }
            }
        }

        if (!details.isEmpty()) {
            Map.Entry<String, String> first = details.entrySet().iterator().next();
            throw new HttpError(400, first.getKey().replace('_', ' ') + ": " + first.getValue(), details);
        }
        return out;
    }

    private static String plain(double d) {
        if (d == Math.rint(d) && Math.abs(d) < 1e15) return String.valueOf((long) d);
        return String.valueOf(d);
    }

    /** Build a spec from alternating field/factory pairs. */
    public static LinkedHashMap<String, F> spec(Object... pairs) {
        LinkedHashMap<String, F> m = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) m.put((String) pairs[i], (F) pairs[i + 1]);
        return m;
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> asMap(Object v) {
        return v instanceof Map ? (Map<String, Object>) v : new LinkedHashMap<>();
    }

    @SuppressWarnings("unchecked")
    public static List<Object> asList(Object v) {
        return v instanceof List ? (List<Object>) v : List.of();
    }

    @SuppressWarnings("unchecked")
    public static List<Map<String, Object>> asMapList(Object v) {
        List<Map<String, Object>> out = new java.util.ArrayList<>();
        if (v instanceof List<?> list) {
            for (Object o : list) {
                out.add(o instanceof Map ? (Map<String, Object>) o : new LinkedHashMap<>());
            }
        }
        return out;
    }

    public static boolean isValidDate(String s) {
        return s != null && validDate(s.trim());
    }
}
