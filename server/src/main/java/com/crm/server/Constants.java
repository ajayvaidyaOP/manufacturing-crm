package com.crm.server;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Single source of truth for dropdown values; the web app reads these via /api/meta. */
public final class Constants {
    private Constants() {}

    public static final List<String> PRODUCT_CATEGORIES = List.of(
            "Fabricated Assemblies", "Machined Components", "Welded Structures & Kits",
            "Electrical & Control Equipment", "Hydraulic & Pneumatic Equipment",
            "Industrial Tools & Machines", "Testing & Inspection Equipment",
            "Consumables & Electrodes", "Safety Equipment", "Industrial Services", "Other");

    public static final List<String> SERVICE_INTERESTS = List.of(
            "Installation & Commissioning", "Maintenance & Repair",
            "Inspection & Testing", "Training & Support");

    public static final List<String> WEBSITE_COMPANY_TYPES = List.of("Contractor", "Trader", "Manufacturer");

    public static final List<String> ACCOUNT_TYPES = List.of(
            "Manufacturer", "Contractor", "Trader / Distributor", "Government / PSU",
            "Export Customer", "Institution", "Retail / End User", "Other");

    public static final List<String> LEAD_SOURCES = List.of(
            "Website", "IndiaMART", "Exhibition", "Referral", "Tender Portal", "Phone Call", "Email", "WhatsApp", "Other");

    public static final List<String> LEAD_STATUSES = List.of("new", "contacted", "qualified", "converted", "disqualified");

    public static final List<String> OPP_STAGES = List.of("enquiry", "technical", "quotation", "negotiation", "won", "lost");

    public static final Map<String, Integer> STAGE_PROBABILITY = new LinkedHashMap<>();
    static {
        STAGE_PROBABILITY.put("enquiry", 10);
        STAGE_PROBABILITY.put("technical", 30);
        STAGE_PROBABILITY.put("quotation", 50);
        STAGE_PROBABILITY.put("negotiation", 75);
        STAGE_PROBABILITY.put("won", 100);
        STAGE_PROBABILITY.put("lost", 0);
    }

    public static final List<String> TENDER_PORTALS = List.of("GeM", "CPP Portal", "e-Procurement Portal", "Company Tender Portal", "Global Tender", "Other");
    public static final List<String> TENDER_STATUSES = List.of(
            "identified", "preparing", "submitted", "technical_evaluation", "financial_opened",
            "reverse_auction", "awarded", "lost", "cancelled");
    public static final List<String> EMD_MODES = List.of("Online", "Bank Guarantee", "FDR", "Exempt (MSE)");
    public static final List<String> EMD_STATUSES = List.of("not_required", "to_pay", "paid", "refund_pending", "refunded", "forfeited");

    public static final List<String> QUOTE_STATUSES = List.of("draft", "sent", "accepted", "rejected", "revised");

    public static final List<String> ORDER_STATUSES = List.of(
            "confirmed", "in_production", "inspection", "ready", "dispatched", "delivered", "closed", "cancelled");
    public static final List<String> INSPECTION_AGENCIES = List.of("none", "Customer", "Third Party", "Government Inspector");

    public static final List<String> TICKET_TYPES = List.of(
            "Breakdown", "Installation & Commissioning", "Preventive Maintenance", "Inspection & Testing",
            "Welding Execution", "Warranty Claim", "Training");
    public static final List<String> TICKET_PRIORITIES = List.of("low", "medium", "high", "critical");
    public static final List<String> TICKET_STATUSES = List.of("open", "assigned", "in_progress", "on_hold", "resolved", "closed");

    public static final List<String> RAIL_SECTIONS = List.of(
            "60 kg (UIC 60)", "52 kg", "54 kg", "45 kg", "BS80", "BS100", "CR80", "CR100", "CR120", "A75", "A100", "A120");
    public static final List<String> RAIL_GRADES = List.of("880 / 90 UTS", "110 UTS", "R260", "1080 HH", "1175 HT", "350 HT");
    public static final List<String> WELD_TYPES = List.of("SKV 25 mm", "Wide Gap 50 mm", "Wide Gap 75 mm", "Combination Weld", "Crane Rail");
    public static final List<String> USFD_STATUSES = List.of("pending", "passed", "defective");
    public static final List<String> JOINT_STATUSES = List.of("in_service", "cut_and_rewelded", "failed");

    public static final List<String> ACTIVITY_TYPES = List.of("Call", "Meeting", "Site Visit", "Email", "WhatsApp", "Demo", "Task", "Note");

    public static final List<String> DEPARTMENTS = List.of(
            "Management", "Sales", "Service", "Production", "Quality", "R&D", "Accounts", "HR");
    public static final List<String> EMPLOYEE_STATUSES = List.of("active", "on_notice", "inactive");

    public static final List<String> LEAVE_TYPES = List.of("Casual", "Sick", "Earned", "Comp Off", "Unpaid");

    public static final List<String> CERT_TYPES = List.of(
            "Welding Certification", "Welding Supervisor", "NDT Level-II",
            "Safety & HSE", "First Aid", "Equipment Operation");

    /** Certificate a field job needs, by ticket type. */
    public static final Map<String, String> TICKET_CERT = new LinkedHashMap<>();
    static {
        TICKET_CERT.put("Inspection & Testing", "NDT Level-II");
        TICKET_CERT.put("Welding Execution", "Welding Certification");
    }

    public static final List<String> EXPENSE_CATEGORIES = List.of("Travel", "Lodging", "Food", "Local Conveyance", "Site Material", "Other");

    public static final List<String> INDIAN_STATES = List.of(
            "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Delhi", "Goa", "Gujarat", "Haryana",
            "Himachal Pradesh", "Jammu & Kashmir", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra",
            "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
            "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Chandigarh", "Puducherry", "Ladakh");

    public static final List<String> CURRENCIES = List.of("INR", "USD", "EUR", "AED", "GBP");

    public static Map<String, Object> defaultCompany() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", "Your Company");
        m.put("tagline", "");
        m.put("address", "");
        m.put("state", "Maharashtra");
        m.put("gstin", "");
        m.put("email", "");
        m.put("phone", "");
        m.put("website", "yourcompany.com");
        m.put("bankDetails", "");
        m.put("quoteTerms", String.join("\n",
                "Prices are exclusive of taxes and charges not mentioned above.",
                "Delivery as per order confirmation and the agreed schedule.",
                "Inspection as per purchase-order terms.",
                "Warranty as per product / contract terms."));
        m.put("docPrefix", "CO");
        return m;
    }

    public static Map<String, Object> defaultPolicy() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("maxDiscountPercent", 10L);
        m.put("incentiveThresholdPercent", 60L);
        m.put("weldWarrantyMonths", 24L);
        m.put("weeklyOffDays", List.of(0L)); // Sunday is always off; add 6 for Saturday.
        return m;
    }
}
