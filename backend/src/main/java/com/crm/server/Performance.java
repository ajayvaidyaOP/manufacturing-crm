package com.crm.server;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Sales achievement per employee for a financial year, ex-GST and in INR.
 * Incentive = achieved × incentive% once achievement crosses the policy threshold.
 */
public final class Performance {
    private Performance() {}

    public static List<Map<String, Object>> salesPerformance(Store s) {
        return salesPerformance(s, TimeUtil.financialYear(TimeUtil.today()));
    }

    public static List<Map<String, Object>> salesPerformance(Store s, String fy) {
        TimeUtil.FyRange range = TimeUtil.fyRange(fy);
        double threshold = Vals.num(s.policy().get("incentiveThresholdPercent"), 60);
        List<Map<String, Object>> out = new ArrayList<>();

        // achieved per owner within the FY
        Map<Long, double[]> byOwner = new LinkedHashMap<>(); // ownerId → [orders, valueInr]
        for (Map<String, Object> o : s.table("orders")) {
            if ("cancelled".equals(o.get("status"))) continue;
            String od = Vals.getStr(o, "order_date");
            if (od == null || od.compareTo(range.start()) < 0 || od.compareTo(range.end()) > 0) continue;
            Long owner = Vals.lngObj(o.get("owner_id"));
            if (owner == null) continue;
            double itemsSum = 0;
            long oid = Vals.lng(o.get("id"), -1);
            for (Map<String, Object> i : s.table("order_items")) {
                if (Vals.lng(i.get("order_id"), -1) == oid) itemsSum += Vals.num(i.get("amount"));
            }
            double[] agg = byOwner.computeIfAbsent(owner, k -> new double[2]);
            agg[0] += 1;
            agg[1] += itemsSum * Vals.num(o.get("exchange_rate"), 1);
        }

        for (Map<String, Object> e : s.table("employees")) {
            long eid = Vals.lng(e.get("id"), -1);
            double target = Vals.num(e.get("annual_target"));
            double[] agg = byOwner.getOrDefault(eid, new double[2]);
            long orders = (long) agg[0];
            if (!(target > 0 || orders > 0)) continue;
            double achieved = agg[1];
            double reimbursable = 0;
            for (Map<String, Object> c : s.table("expenses")) {
                if (Vals.lng(c.get("employee_id"), -1) == eid && "approved".equals(c.get("status"))) {
                    reimbursable += Vals.num(c.get("amount"));
                }
            }
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("employee_id", e.get("id"));
            r.put("emp_code", e.get("emp_code"));
            r.put("name", e.get("name"));
            r.put("designation", e.get("designation"));
            r.put("department", e.get("department"));
            r.put("status", e.get("status"));
            r.put("target", e.get("annual_target"));
            r.put("incentive_percent", e.get("incentive_percent"));
            r.put("orders", orders);
            double achievedRounded = Gst.round2(achieved);
            r.put("achieved", achievedRounded);
            r.put("reimbursable", reimbursable);
            Object percent = null;
            double incentive = 0;
            if (target > 0) {
                double pct = Gst.round2(achievedRounded / target * 100.0);
                percent = pct;
                if (pct >= threshold) {
                    incentive = Gst.round2(achievedRounded * Vals.num(e.get("incentive_percent")) / 100.0);
                }
            }
            r.put("percent", percent);
            r.put("incentive", incentive);
            out.add(r);
        }
        out.sort(Comparator
                .comparingDouble((Map<String, Object> r) -> -Vals.num(r.get("achieved")))
                .thenComparing(r -> Vals.str(r.get("name"), "")));
        return out;
    }
}
