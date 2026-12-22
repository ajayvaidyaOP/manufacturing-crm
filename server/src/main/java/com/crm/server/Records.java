package com.crm.server;

import java.util.LinkedHashMap;
import java.util.Map;

/** Audit trail writes and FY-scoped document numbers. */
public final class Records {
    private Records() {}

    public static void audit(Store store, Auth.AuthUser user, String action, String entity, Long entityId, String summary) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("user_id", user == null ? null : user.id());
        row.put("user_name", user == null ? "System" : user.name());
        row.put("action", action);
        row.put("entity", entity);
        row.put("entity_id", entityId);
        row.put("summary", summary);
        store.insertRaw("audit_log", row);
    }

    /** FY-scoped running numbers such as CO/QT/2026-27/0007. */
    public static String docNumber(Store store, String code) {
        return docNumber(store, code, TimeUtil.today());
    }

    public static String docNumber(Store store, String code, String date) {
        String fy = TimeUtil.financialYear(date);
        String prefix = Vals.str(store.company().get("docPrefix"), "CO");
        long value = store.nextCounter(code + ":" + fy);
        return prefix + "/" + code + "/" + fy + "/" + String.format("%04d", value);
    }
}
