package com.crm.server;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** The CRM ↔ HR link: who is available and who is certified for a job. */
public final class HrLib {
    private HrLib() {}

    public static Map<String, Object> leaveOn(Store s, long employeeId, String date) {
        return s.firstWhere("leaves", l -> Vals.lng(l.get("employee_id"), -1) == employeeId
                && "approved".equals(l.get("status"))
                && Vals.getStr(l, "from_date") != null && Vals.getStr(l, "from_date").compareTo(date) <= 0
                && Vals.getStr(l, "to_date") != null && Vals.getStr(l, "to_date").compareTo(date) >= 0);
    }

    public static Map<String, Object> validCert(Store s, long employeeId, String type, String date) {
        Map<String, Object> best = null;
        for (Map<String, Object> c : s.table("certifications")) {
            if (Vals.lng(c.get("employee_id"), -1) != employeeId) continue;
            if (!type.equals(c.get("type"))) continue;
            String issued = Vals.getStr(c, "issued_on");
            String validTill = Vals.getStr(c, "valid_till");
            if (issued != null && issued.compareTo(date) > 0) continue;
            if (validTill != null && validTill.compareTo(date) < 0) continue;
            // Latest valid_till wins (NULL counts as smallest, like SQL ORDER BY … DESC).
            if (best == null) { best = c; continue; }
            String bestTill = Vals.getStr(best, "valid_till");
            if (validTill != null && (bestTill == null || validTill.compareTo(bestTill) > 0)) best = c;
        }
        return best;
    }

    /** Reasons an employee should not be given a job on {@code date} (empty = good to go). */
    public static List<String> assignmentIssues(Store s, long employeeId, String date, String requiredCert) {
        Map<String, Object> emp = s.find("employees", employeeId);
        if (emp == null) return List.of("Employee not found");
        String name = Vals.getStr(emp, "name");
        List<String> issues = new ArrayList<>();
        if ("inactive".equals(emp.get("status"))) issues.add(name + " is no longer active");
        Map<String, Object> leave = leaveOn(s, employeeId, date);
        if (leave != null) issues.add(name + " is on approved " + leave.get("type") + " leave on " + date);
        if (requiredCert != null && !requiredCert.isEmpty() && validCert(s, employeeId, requiredCert, date) == null) {
            issues.add(name + " does not hold a valid \"" + requiredCert + "\" certificate on " + date);
        }
        return issues;
    }

    /** Field staff ranked for a job: eligible first, then lightest open workload. */
    public static List<Map<String, Object>> fieldCandidates(Store s, String date, String requiredCert) {
        String cert = requiredCert == null ? "" : requiredCert;
        List<Map<String, Object>> staff = new ArrayList<>();
        for (Map<String, Object> e : s.table("employees")) {
            if ("inactive".equals(e.get("status"))) continue;
            boolean inDept = "Service".equals(e.get("department"));
            boolean hasCertType = !cert.isEmpty() && s.firstWhere("certifications",
                    c -> Vals.lng(c.get("employee_id"), -1) == Vals.lng(e.get("id"), -2) && cert.equals(c.get("type"))) != null;
            if (!inDept && !hasCertType) continue;
            long eid = Vals.lng(e.get("id"), -1);
            long openJobs = s.countWhere("tickets", t -> Vals.lng(t.get("assigned_to"), -1) == eid
                    && List.of("assigned", "in_progress", "on_hold").contains(Vals.getStr(t, "status")));
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", e.get("id"));
            m.put("name", e.get("name"));
            m.put("designation", e.get("designation"));
            m.put("location", e.get("location"));
            m.put("open_jobs", openJobs);
            List<String> issues = assignmentIssues(s, eid, date, requiredCert);
            Map<String, Object> certRow = (requiredCert == null || requiredCert.isEmpty()) ? null : validCert(s, eid, requiredCert, date);
            m.put("eligible", issues.isEmpty());
            m.put("issues", issues);
            m.put("cert_valid_till", certRow == null ? null : certRow.get("valid_till"));
            staff.add(m);
        }
        staff.sort(Comparator
                .comparing((Map<String, Object> m) -> !Boolean.TRUE.equals(m.get("eligible")))
                .thenComparingLong(m -> Vals.lng(m.get("open_jobs"), 0)));
        return staff;
    }

    /** Load-balanced owner for inbound leads: an available salesperson with the fewest open leads. */
    public static Long pickSalesOwner(Store s, String date) {
        for (String role : List.of("sales", "sales_manager")) {
            List<Map<String, Object>> candidates = new ArrayList<>();
            for (Map<String, Object> e : s.table("employees")) {
                if (!"active".equals(e.get("status"))) continue;
                Map<String, Object> user = s.firstWhere("users", u -> Vals.lngObj(u.get("employee_id")) != null
                        && Vals.lngObj(u.get("employee_id")).equals(Vals.lngObj(e.get("id")))
                        && role.equals(u.get("role")) && Vals.truthy(u.get("active")));
                if (user == null) continue;
                long eid = Vals.lng(e.get("id"), -1);
                long openLeads = 0;
                long maxLeadId = -1;
                for (Map<String, Object> l : s.table("leads")) {
                    if (Vals.lng(l.get("owner_id"), -1) != eid) continue;
                    if (List.of("new", "contacted", "qualified").contains(Vals.getStr(l, "status"))) openLeads++;
                    maxLeadId = Math.max(maxLeadId, Vals.lng(l.get("id"), -1));
                }
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", eid);
                m.put("open_leads", openLeads);
                m.put("max_lead_id", maxLeadId);
                candidates.add(m);
            }
            candidates.sort(Comparator
                    .comparingLong((Map<String, Object> m) -> Vals.lng(m.get("open_leads"), 0))
                    .thenComparingLong(m -> Vals.lng(m.get("max_lead_id"), -1))
                    .thenComparingLong(m -> Vals.lng(m.get("id"), 0)));
            for (Map<String, Object> c : candidates) {
                long eid = Vals.lng(c.get("id"), -1);
                if (leaveOn(s, eid, date) == null) return eid;
            }
        }
        return null;
    }
}
