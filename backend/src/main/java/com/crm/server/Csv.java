package com.crm.server;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

/** CSV rendering with a BOM (so Excel opens UTF-8 correctly) and formula-injection guard. */
public final class Csv {
    private Csv() {}

    private static String cell(Object value) {
        if (value == null) return "";
        String s;
        if (value instanceof Number n) {
            double d = n.doubleValue();
            s = d == Math.rint(d) && Math.abs(d) < 1e15 ? String.valueOf((long) d) : String.valueOf(d);
            return s;
        }
        s = String.valueOf(value);
        // Neutralise spreadsheet formula injection from user-entered text.
        if (!s.isEmpty() && "=+-@\t\r".indexOf(s.charAt(0)) >= 0) s = "'" + s;
        if (s.contains("\"") || s.contains("\n") || s.contains("\r") || s.contains(",")) {
            s = "\"" + s.replace("\"", "\"\"") + "\"";
        }
        return s;
    }

    /** columns: list of [key, header] pairs. */
    public static String toCsv(List<Map<String, Object>> rows, List<String[]> columns) {
        StringBuilder sb = new StringBuilder();
        sb.append('\ufeff');
        StringBuilder header = new StringBuilder();
        for (int i = 0; i < columns.size(); i++) {
            if (i > 0) header.append(',');
            header.append(cell(columns.get(i)[1]));
        }
        sb.append(header);
        for (Map<String, Object> row : rows) {
            sb.append("\r\n");
            for (int i = 0; i < columns.size(); i++) {
                if (i > 0) sb.append(',');
                sb.append(cell(row.get(columns.get(i)[0])));
            }
        }
        sb.append("\r\n");
        return sb.toString();
    }

    public static MiniHttp.Reply reply(String filename, List<Map<String, Object>> rows, List<String[]> columns) {
        byte[] bytes = toCsv(rows, columns).getBytes(StandardCharsets.UTF_8);
        return MiniHttp.Reply.bytes(bytes, "text/csv; charset=utf-8", filename);
    }
}
