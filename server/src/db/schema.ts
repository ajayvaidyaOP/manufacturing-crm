// Each entry is one migration; PRAGMA user_version tracks how many have run.
// Never edit an entry that has shipped — append a new one instead.
const now = `(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
const stamps = `created_at TEXT NOT NULL DEFAULT ${now}, updated_at TEXT NOT NULL DEFAULT ${now}`;

export const MIGRATIONS: string[] = [
  `
  CREATE TABLE employees (
    id INTEGER PRIMARY KEY,
    emp_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    designation TEXT,
    department TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    location TEXT,
    manager_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    date_of_joining TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    annual_target REAL NOT NULL DEFAULT 0,
    incentive_percent REAL NOT NULL DEFAULT 0,
    external_ref TEXT,
    ${stamps}
  );

  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    employee_id INTEGER UNIQUE REFERENCES employees(id) ON DELETE SET NULL,
    active INTEGER NOT NULL DEFAULT 1,
    last_login_at TEXT,
    ${stamps}
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${now}
  );

  CREATE TABLE counters (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    zone TEXT,
    gstin TEXT,
    vendor_code TEXT,
    address TEXT,
    city TEXT,
    state TEXT,
    country TEXT NOT NULL DEFAULT 'India',
    phone TEXT,
    email TEXT,
    website TEXT,
    rating TEXT NOT NULL DEFAULT 'B',
    owner_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    notes TEXT,
    ${stamps}
  );

  CREATE TABLE contacts (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    designation TEXT,
    email TEXT,
    phone TEXT,
    is_primary INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    ${stamps}
  );

  CREATE TABLE opportunities (
    id INTEGER PRIMARY KEY,
    opp_no TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    category TEXT,
    value REAL NOT NULL DEFAULT 0,
    stage TEXT NOT NULL DEFAULT 'enquiry',
    probability INTEGER NOT NULL DEFAULT 10,
    expected_close TEXT,
    owner_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    source TEXT,
    lost_reason TEXT,
    closed_at TEXT,
    stage_changed_at TEXT NOT NULL DEFAULT ${now},
    notes TEXT,
    ${stamps}
  );

  CREATE TABLE leads (
    id INTEGER PRIMARY KEY,
    lead_no TEXT NOT NULL UNIQUE,
    source TEXT NOT NULL,
    company_type TEXT,
    company_name TEXT,
    contact_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    city TEXT,
    country TEXT,
    interests TEXT,
    message TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    score INTEGER NOT NULL DEFAULT 0,
    owner_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    next_follow_up TEXT,
    disqualify_reason TEXT,
    account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    opportunity_id INTEGER REFERENCES opportunities(id) ON DELETE SET NULL,
    ${stamps}
  );

  CREATE TABLE tenders (
    id INTEGER PRIMARY KEY,
    tender_no TEXT NOT NULL,
    title TEXT NOT NULL,
    account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    authority TEXT,
    portal TEXT NOT NULL DEFAULT 'IREPS',
    category TEXT,
    publish_date TEXT,
    due_date TEXT NOT NULL,
    opening_date TEXT,
    estimated_value REAL,
    bid_value REAL,
    emd_amount REAL NOT NULL DEFAULT 0,
    emd_mode TEXT,
    emd_status TEXT NOT NULL DEFAULT 'not_required',
    status TEXT NOT NULL DEFAULT 'identified',
    rank TEXT,
    owner_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    opportunity_id INTEGER REFERENCES opportunities(id) ON DELETE SET NULL,
    notes TEXT,
    ${stamps}
  );

  CREATE TABLE products (
    id INTEGER PRIMARY KEY,
    sku TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT,
    unit TEXT NOT NULL DEFAULT 'Nos',
    hsn_code TEXT,
    gst_rate REAL NOT NULL DEFAULT 18,
    price REAL NOT NULL DEFAULT 0,
    stock_qty REAL NOT NULL DEFAULT 0,
    reorder_level REAL NOT NULL DEFAULT 0,
    batch_tracked INTEGER NOT NULL DEFAULT 0,
    is_service INTEGER NOT NULL DEFAULT 0,
    shelf_life_months INTEGER,
    spec_ref TEXT,
    rdso_approved INTEGER NOT NULL DEFAULT 0,
    image TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    ${stamps}
  );

  CREATE TABLE batches (
    id INTEGER PRIMARY KEY,
    batch_no TEXT NOT NULL UNIQUE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    mfg_date TEXT NOT NULL,
    expiry_date TEXT,
    rail_section TEXT,
    rail_grade TEXT,
    qty_produced REAL NOT NULL,
    qty_available REAL NOT NULL,
    qc_status TEXT NOT NULL DEFAULT 'pending',
    hardness REAL,
    transverse_load REAL,
    deflection REAL,
    spectro_ok INTEGER,
    macro_ok INTEGER,
    inspection_status TEXT NOT NULL DEFAULT 'pending',
    inspection_cert_no TEXT,
    inspected_on TEXT,
    remarks TEXT,
    ${stamps}
  );

  CREATE TABLE quotations (
    id INTEGER PRIMARY KEY,
    quote_no TEXT NOT NULL UNIQUE,
    revision INTEGER NOT NULL DEFAULT 0,
    parent_id INTEGER REFERENCES quotations(id) ON DELETE SET NULL,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    opportunity_id INTEGER REFERENCES opportunities(id) ON DELETE SET NULL,
    subject TEXT,
    quote_date TEXT NOT NULL,
    valid_till TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    approval_status TEXT NOT NULL DEFAULT 'not_required',
    approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    place_of_supply TEXT,
    is_export INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'INR',
    exchange_rate REAL NOT NULL DEFAULT 1,
    freight REAL NOT NULL DEFAULT 0,
    subtotal REAL NOT NULL DEFAULT 0,
    discount_total REAL NOT NULL DEFAULT 0,
    taxable REAL NOT NULL DEFAULT 0,
    cgst REAL NOT NULL DEFAULT 0,
    sgst REAL NOT NULL DEFAULT 0,
    igst REAL NOT NULL DEFAULT 0,
    round_off REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    payment_terms TEXT,
    delivery_terms TEXT,
    notes TEXT,
    owner_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    ${stamps}
  );

  CREATE TABLE quotation_items (
    id INTEGER PRIMARY KEY,
    quotation_id INTEGER NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    product_id INTEGER REFERENCES products(id) ON DELETE RESTRICT,
    description TEXT NOT NULL,
    hsn_code TEXT,
    unit TEXT,
    qty REAL NOT NULL,
    rate REAL NOT NULL,
    discount_percent REAL NOT NULL DEFAULT 0,
    gst_rate REAL NOT NULL DEFAULT 18,
    amount REAL NOT NULL
  );

  CREATE TABLE orders (
    id INTEGER PRIMARY KEY,
    order_no TEXT NOT NULL UNIQUE,
    quotation_id INTEGER UNIQUE REFERENCES quotations(id) ON DELETE SET NULL,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    opportunity_id INTEGER REFERENCES opportunities(id) ON DELETE SET NULL,
    po_number TEXT,
    po_date TEXT,
    order_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed',
    delivery_due TEXT,
    inspection_agency TEXT NOT NULL DEFAULT 'none',
    inspection_status TEXT NOT NULL DEFAULT 'pending',
    inspection_cert_no TEXT,
    transporter TEXT,
    lr_no TEXT,
    eway_bill_no TEXT,
    dispatched_on TEXT,
    delivered_on TEXT,
    currency TEXT NOT NULL DEFAULT 'INR',
    exchange_rate REAL NOT NULL DEFAULT 1,
    total REAL NOT NULL DEFAULT 0,
    total_inr REAL NOT NULL DEFAULT 0,
    amount_received REAL NOT NULL DEFAULT 0,
    owner_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    notes TEXT,
    ${stamps}
  );

  CREATE TABLE order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    product_id INTEGER REFERENCES products(id) ON DELETE RESTRICT,
    description TEXT NOT NULL,
    unit TEXT,
    qty REAL NOT NULL,
    rate REAL NOT NULL,
    discount_percent REAL NOT NULL DEFAULT 0,
    gst_rate REAL NOT NULL DEFAULT 18,
    amount REAL NOT NULL,
    batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL
  );

  CREATE TABLE payments (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    paid_on TEXT NOT NULL,
    amount REAL NOT NULL,
    mode TEXT,
    reference TEXT,
    created_at TEXT NOT NULL DEFAULT ${now}
  );

  CREATE TABLE amc_contracts (
    id INTEGER PRIMARY KEY,
    contract_no TEXT NOT NULL UNIQUE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    units INTEGER NOT NULL DEFAULT 1,
    site TEXT,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    value REAL NOT NULL DEFAULT 0,
    visit_frequency_days INTEGER NOT NULL DEFAULT 90,
    next_visit_date TEXT,
    cancelled INTEGER NOT NULL DEFAULT 0,
    owner_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    notes TEXT,
    ${stamps}
  );

  CREATE TABLE tickets (
    id INTEGER PRIMARY KEY,
    ticket_no TEXT NOT NULL UNIQUE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    contract_id INTEGER REFERENCES amc_contracts(id) ON DELETE SET NULL,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    site_location TEXT,
    priority TEXT NOT NULL DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'open',
    assigned_to INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    scheduled_date TEXT,
    required_cert TEXT,
    resolution TEXT,
    resolved_at TEXT,
    owner_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    ${stamps}
  );

  CREATE TABLE welds (
    id INTEGER PRIMARY KEY,
    weld_no TEXT NOT NULL UNIQUE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    project TEXT,
    section TEXT,
    km_post TEXT,
    line TEXT,
    rail_section TEXT NOT NULL,
    rail_grade TEXT,
    weld_type TEXT,
    batch_id INTEGER REFERENCES batches(id) ON DELETE RESTRICT,
    welder_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    supervisor_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    welded_on TEXT NOT NULL,
    usfd_status TEXT NOT NULL DEFAULT 'pending',
    usfd_tested_on TEXT,
    usfd_by INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    joint_status TEXT NOT NULL DEFAULT 'in_service',
    warranty_till TEXT,
    remarks TEXT,
    ${stamps}
  );

  CREATE TABLE activities (
    id INTEGER PRIMARY KEY,
    type TEXT NOT NULL,
    subject TEXT NOT NULL,
    notes TEXT,
    due_date TEXT,
    due_time TEXT,
    status TEXT NOT NULL DEFAULT 'planned',
    outcome TEXT,
    completed_at TEXT,
    related_type TEXT,
    related_id INTEGER,
    owner_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    ${stamps}
  );

  CREATE TABLE leaves (
    id INTEGER PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    from_date TEXT NOT NULL,
    to_date TEXT NOT NULL,
    days REAL NOT NULL,
    reason TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at TEXT,
    ${stamps}
  );

  CREATE TABLE attendance (
    id INTEGER PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'present',
    check_in TEXT,
    check_out TEXT,
    location TEXT,
    UNIQUE (employee_id, date)
  );

  CREATE TABLE certifications (
    id INTEGER PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    certificate_no TEXT,
    issued_by TEXT,
    issued_on TEXT,
    valid_till TEXT,
    notes TEXT,
    ${stamps}
  );

  CREATE TABLE expenses (
    id INTEGER PRIMARY KEY,
    claim_no TEXT NOT NULL UNIQUE,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    spent_on TEXT NOT NULL,
    category TEXT NOT NULL,
    amount REAL NOT NULL,
    description TEXT,
    related_type TEXT,
    related_id INTEGER,
    status TEXT NOT NULL DEFAULT 'submitted',
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at TEXT,
    paid_at TEXT,
    ${stamps}
  );

  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    user_id INTEGER,
    user_name TEXT,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id INTEGER,
    summary TEXT,
    created_at TEXT NOT NULL DEFAULT ${now}
  );

  CREATE INDEX idx_contacts_account ON contacts(account_id);
  CREATE INDEX idx_opps_account ON opportunities(account_id);
  CREATE INDEX idx_opps_stage ON opportunities(stage);
  CREATE INDEX idx_leads_status ON leads(status);
  CREATE INDEX idx_tenders_due ON tenders(due_date);
  CREATE INDEX idx_quotes_account ON quotations(account_id);
  CREATE INDEX idx_orders_account ON orders(account_id);
  CREATE INDEX idx_tickets_assigned ON tickets(assigned_to, status);
  CREATE INDEX idx_welds_account ON welds(account_id);
  CREATE INDEX idx_welds_batch ON welds(batch_id);
  CREATE INDEX idx_activities_owner ON activities(owner_id, status, due_date);
  CREATE INDEX idx_activities_related ON activities(related_type, related_id);
  CREATE INDEX idx_leaves_employee ON leaves(employee_id, from_date);
  CREATE INDEX idx_certs_employee ON certifications(employee_id);
  CREATE INDEX idx_audit_entity ON audit_log(entity, entity_id);
  `,
];
