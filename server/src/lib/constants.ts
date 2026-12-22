// Single source of truth for dropdown values; the web app reads these via /api/meta.
// Categories mirror the "What We Do" section of chakradharindustries.com.

export const PRODUCT_CATEGORIES = [
  'Aluminothermic Welding',
  'Rail Welding Equipment',
  'Small Track Machines',
  'Track Measurement & Analysis',
  'Track Transportation & Equipment',
  'Ultrasonic Testing Systems',
  'Track Safety Equipment',
  'Gauge Face Lubricating Systems',
  'Hard-Facing Electrodes',
] as const;

/** Step 2 of the website enquiry form. */
export const SERVICE_INTERESTS = [
  'AluminoThermit Welding Execution',
  'USFD Testing for Rail / Weld',
  'Track Maintenance Services',
  'Training Workshops & Technical Assistance',
] as const;

/** Step 1 of the website enquiry form. */
export const WEBSITE_COMPANY_TYPES = ['Contractor', 'Trader', 'Manufacturer'] as const;

export const ACCOUNT_TYPES = [
  'Indian Railways',
  'DFCCIL',
  'Metro Rail',
  'Port / Shipyard',
  'Steel Plant / Industry',
  'Private Siding',
  'Contractor',
  'Trader',
  'Manufacturer',
  'Export Customer',
  'Other',
] as const;

export const LEAD_SOURCES = [
  'Website',
  'IndiaMART',
  'Exhibition',
  'Referral',
  'Tender Portal',
  'Phone Call',
  'Email',
  'WhatsApp',
  'Other',
] as const;

export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'converted', 'disqualified'] as const;

export const OPP_STAGES = ['enquiry', 'technical', 'quotation', 'negotiation', 'won', 'lost'] as const;
export const STAGE_PROBABILITY: Record<(typeof OPP_STAGES)[number], number> = {
  enquiry: 10,
  technical: 30,
  quotation: 50,
  negotiation: 75,
  won: 100,
  lost: 0,
};

export const TENDER_PORTALS = ['IREPS', 'GeM', 'DFCCIL e-Tender', 'Metro e-Procurement', 'Global Tender', 'Other'] as const;
export const TENDER_STATUSES = [
  'identified',
  'preparing',
  'submitted',
  'technical_evaluation',
  'financial_opened',
  'reverse_auction',
  'awarded',
  'lost',
  'cancelled',
] as const;
export const EMD_MODES = ['Online', 'Bank Guarantee', 'FDR', 'Exempt (MSE)'] as const;
export const EMD_STATUSES = ['not_required', 'to_pay', 'paid', 'refund_pending', 'refunded', 'forfeited'] as const;

export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'rejected', 'revised'] as const;

export const ORDER_STATUSES = [
  'confirmed',
  'in_production',
  'inspection',
  'ready',
  'dispatched',
  'delivered',
  'closed',
  'cancelled',
] as const;
export const INSPECTION_AGENCIES = ['none', 'RDSO', 'RITES', 'Consignee', 'Third Party'] as const;

export const TICKET_TYPES = [
  'Breakdown',
  'Installation & Commissioning',
  'Preventive Maintenance',
  'USFD Testing',
  'Welding Execution',
  'Warranty Claim',
  'Training',
] as const;
export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export const TICKET_STATUSES = ['open', 'assigned', 'in_progress', 'on_hold', 'resolved', 'closed'] as const;

export const RAIL_SECTIONS = ['60 kg (UIC 60)', '52 kg', '54 kg', '45 kg', 'BS80', 'BS100', 'CR80', 'CR100', 'CR120', 'A75', 'A100', 'A120'] as const;
export const RAIL_GRADES = ['880 / 90 UTS', '110 UTS', 'R260', '1080 HH', '1175 HT', '350 HT'] as const;
export const WELD_TYPES = ['SKV 25 mm', 'Wide Gap 50 mm', 'Wide Gap 75 mm', 'Combination Weld', 'Crane Rail'] as const;
export const USFD_STATUSES = ['pending', 'passed', 'defective'] as const;
export const JOINT_STATUSES = ['in_service', 'cut_and_rewelded', 'failed'] as const;

export const ACTIVITY_TYPES = ['Call', 'Meeting', 'Site Visit', 'Email', 'WhatsApp', 'Demo', 'Task', 'Note'] as const;

export const DEPARTMENTS = [
  'Management',
  'Sales',
  'Service & Welding',
  'Production',
  'Quality',
  'R&D',
  'Accounts',
  'HR',
] as const;
export const EMPLOYEE_STATUSES = ['active', 'on_notice', 'inactive'] as const;

export const LEAVE_TYPES = ['Casual', 'Sick', 'Earned', 'Comp Off', 'Unpaid'] as const;

export const CERT_TYPES = [
  'AT Welder (IRS T-19)',
  'AT Welding Supervisor',
  'USFD Level-II',
  'Track Safety & HSE',
  'Lubricator Service',
  'First Aid',
] as const;

/** Certificate a field job needs, by ticket type. */
export const TICKET_CERT: Partial<Record<(typeof TICKET_TYPES)[number], (typeof CERT_TYPES)[number]>> = {
  'USFD Testing': 'USFD Level-II',
  'Welding Execution': 'AT Welder (IRS T-19)',
};

export const EXPENSE_CATEGORIES = ['Travel', 'Lodging', 'Food', 'Local Conveyance', 'Site Material', 'Other'] as const;

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jammu & Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra',
  'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Chandigarh', 'Puducherry', 'Ladakh',
] as const;

export const CURRENCIES = ['INR', 'USD', 'EUR', 'AED', 'GBP'] as const;

export const DEFAULT_COMPANY = {
  name: 'Chakradhar Industries LLP',
  tagline: 'Keeping Railway On Track',
  address: 'Vasai, Maharashtra, India',
  state: 'Maharashtra',
  gstin: '',
  email: '',
  phone: '',
  website: 'chakradharindustries.com',
  bankDetails: '',
  quoteTerms: [
    'Prices are exclusive of any charges not mentioned above.',
    'Supply as per the applicable IRS / RDSO specification.',
    'Inspection as per purchase order (RDSO / RITES / consignee).',
    'Warranty as per the governing tender / IRS specification.',
  ].join('\n'),
  docPrefix: 'CI',
};

export const DEFAULT_POLICY = {
  /** Sales reps need manager approval above this line discount %. */
  maxDiscountPercent: 10,
  /** No incentive below this % of annual target. */
  incentiveThresholdPercent: 60,
  weldWarrantyMonths: 24,
  /** Sunday is always off; add 6 for Saturday. */
  weeklyOffDays: [0] as number[],
};
