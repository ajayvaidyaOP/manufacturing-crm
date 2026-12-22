// Sample data for demos. Every person, number, price and tender here is FICTIONAL.
// Public-sector organisations are named only to make the customer segments recognisable.
import { getSetting, insert, run, setSetting, tx, update, type DB, type Row } from './index.js';
import { hashPassword } from '../lib/auth.js';
import { DEFAULT_COMPANY, DEFAULT_POLICY, TICKET_CERT } from '../lib/constants.js';
import { computeTotals, round2 } from '../lib/gst.js';
import { docNumber } from '../lib/records.js';
import { addDays, addMonths, financialYear, today, workingDays } from '../lib/time.js';
import { scoreLead, stagePatch } from '../routes/crm.js';

export const DEMO_PASSWORD = 'demo1234';

export function seedDemo(db: DB) {
  tx(db, () => seed(db));
}

function seed(db: DB) {
  const now = today();
  const d = (offset: number) => addDays(now, offset);
  /** Timestamp `offset` days from today, mid-morning IST. */
  const at = (offset: number) => `${d(offset)}T05:00:00.000Z`;

  setSetting(db, 'company', {
    ...DEFAULT_COMPANY,
    gstin: '27XXXXX0000X1ZX',
    email: 'sales@chakradhar.example',
    phone: '+91 90000 00000',
    bankDetails: 'Add your bank details in Settings → Company profile.',
  });

  /* ---------------------------------- people ---------------------------------- */
  const emp: Record<string, number> = {};
  const people: [key: string, code: string, name: string, designation: string, dept: string, location: string, manager: string | null, target: number, incentive: number, joined: string][] = [
    ['gm', 'CDI-001', 'Anil Deshmukh', 'General Manager', 'Management', 'Vasai Works', null, 0, 0, '2012-06-01'],
    ['priya', 'CDI-002', 'Priya Nair', 'Sales Manager', 'Sales', 'Vasai Works', 'gm', 10_000_000, 0.5, '2016-03-14'],
    ['rahul', 'CDI-003', 'Rahul Patil', 'Sales Executive — Railways', 'Sales', 'Pune', 'priya', 25_000_000, 0.75, '2019-07-01'],
    ['sneha', 'CDI-004', 'Sneha Joshi', 'Sales Executive — Metro & Private', 'Sales', 'Mumbai', 'priya', 10_000_000, 0.75, '2021-01-11'],
    ['vikram', 'CDI-005', 'Vikram Singh', 'Business Development — Exports', 'Sales', 'Vasai Works', 'priya', 6_000_000, 1, '2022-09-05'],
    ['imran', 'CDI-007', 'Imran Shaikh', 'Welding Supervisor', 'Service & Welding', 'Pune', 'gm', 0, 0, '2015-11-02'],
    ['suresh', 'CDI-006', 'Suresh Yadav', 'Senior AT Welder', 'Service & Welding', 'Pune', 'imran', 0, 0, '2014-05-19'],
    ['deepak', 'CDI-008', 'Deepak Chavan', 'USFD Testing Engineer', 'Service & Welding', 'Mumbai', 'imran', 0, 0, '2018-02-01'],
    ['manoj', 'CDI-009', 'Manoj Gupta', 'Service Engineer — Lubricators', 'Service & Welding', 'Ahmedabad', 'imran', 0, 0, '2020-10-12'],
    ['kavita', 'CDI-010', 'Kavita Rao', 'QA / QC Manager', 'Quality', 'Vasai Works', 'gm', 0, 0, '2017-08-21'],
    ['sanjay', 'CDI-011', 'Sanjay More', 'Production Manager', 'Production', 'Vasai Works', 'gm', 0, 0, '2013-04-08'],
    ['neha', 'CDI-012', 'Neha Kapoor', 'Accounts Executive', 'Accounts', 'Vasai Works', 'gm', 0, 0, '2023-02-13'],
    ['pooja', 'CDI-013', 'Pooja Shinde', 'HR Manager', 'HR', 'Vasai Works', 'gm', 0, 0, '2019-12-02'],
    ['ganesh', 'CDI-014', 'Ganesh Pawar', 'AT Welder', 'Service & Welding', 'Pune', 'imran', 0, 0, '2022-04-18'],
  ];
  people.forEach(([key, emp_code, name, designation, department, location, manager, annual_target, incentive_percent, joined], i) => {
    emp[key] = insert(db, 'employees', {
      emp_code, name, designation, department, location, annual_target, incentive_percent,
      date_of_joining: joined,
      manager_id: manager ? emp[manager] : null,
      email: `${key}@chakradhar.example`,
      phone: `+91 90000 ${String(10001 + i)}`,
    });
  });

  const password_hash = hashPassword(DEMO_PASSWORD);
  const userIds: Record<string, number> = {};
  const logins: [string, string, string][] = [
    ['gm', 'admin@cdi.demo', 'admin'],
    ['priya', 'manager@cdi.demo', 'sales_manager'],
    ['rahul', 'sales@cdi.demo', 'sales'],
    ['imran', 'engineer@cdi.demo', 'engineer'],
    ['kavita', 'production@cdi.demo', 'production'],
    ['neha', 'accounts@cdi.demo', 'accounts'],
    ['pooja', 'hr@cdi.demo', 'hr'],
    ['sneha', 'sneha@cdi.example', 'sales'],
    ['vikram', 'vikram@cdi.example', 'sales'],
  ];
  for (const [key, email, role] of logins) {
    const name = people.find((p) => p[0] === key)![2];
    userIds[key] = insert(db, 'users', { email, name, role, password_hash, employee_id: emp[key] });
  }

  /* ---------------------------------- products ---------------------------------- */
  const prod: Record<string, Row> = {};
  type P = [sku: string, name: string, category: string, unit: string, hsn: string, price: number, stock: number, reorder: number, extra?: Row];
  const AT = 'Aluminothermic Welding';
  const lot = { batch_tracked: 1, shelf_life_months: 12, spec_ref: 'IRS T-19', rdso_approved: 1, image: '/products/at-welding-kit.jpg' };
  const products: P[] = [
    ['ATK-60-90', 'AT Welding Kit — 60 kg (UIC 60), 90 UTS, 25 mm gap', AT, 'Set', '3810', 3250, 0, 400, lot],
    ['ATK-52-90', 'AT Welding Kit — 52 kg, 90 UTS, 25 mm gap', AT, 'Set', '3810', 2900, 0, 300, lot],
    ['ATK-60-HH', 'AT Welding Kit — 60 kg R260 / 1080 HH', AT, 'Set', '3810', 3850, 0, 150, lot],
    ['ATK-CR100', 'AT Welding Kit — Crane Rail CR100', AT, 'Set', '3810', 5400, 0, 50, lot],
    ['CRU-SS', 'Single Shot Crucible with Auto Tapping Thimble', AT, 'Nos', '6903', 640, 2600, 800, { rdso_approved: 1 }],
    ['MLD-3P', '3-Piece Prefabricated Mould (Zircon washed)', AT, 'Set', '3824', 780, 2100, 800, { rdso_approved: 1 }],
    ['GRD-PM', 'Rail Profile Weld Grinder (Petrol)', 'Rail Welding Equipment', 'Nos', '8460', 185000, 9, 4, { image: '/products/rail-grinder.jpg' }],
    ['GEN-GR', 'Portable Genset for Rail Grinder', 'Rail Welding Equipment', 'Nos', '8502', 128000, 6, 3, { image: '/products/portable-genset.jpg' }],
    ['DRL-F', 'Rail Drilling Machine (Fuel Operated)', 'Small Track Machines', 'Nos', '8459', 145000, 4, 5, { image: '/products/rail-drilling.jpg', rdso_approved: 1 }],
    ['DRL-LW20', 'Light Weight Rail Drilling Machine (20 kg)', 'Small Track Machines', 'Nos', '8459', 168000, 7, 3],
    ['CUT-LW22', 'Light Weight Abrasive Rail Cutter (22 kg)', 'Small Track Machines', 'Nos', '8461', 138000, 8, 3, { image: '/products/rail-cutter.jpg' }],
    ['IMP-BAT', 'Battery Operated Impact Wrench', 'Small Track Machines', 'Nos', '8467', 62000, 14, 5, { image: '/products/impact-wrench.jpg' }],
    ['USFD-SRT', 'Single Rail Ultrasonic (USFD) Tester', 'Ultrasonic Testing Systems', 'Nos', '9031', 425000, 3, 2, { rdso_approved: 1 }],
    ['USFD-WLD', 'Ultrasonic Weld Testing Machine', 'Ultrasonic Testing Systems', 'Nos', '9031', 315000, 5, 2, { rdso_approved: 1 }],
    ['GFL-ES', 'Track Based Lubricator — Electronic (Solar / Electric)', 'Gauge Face Lubricating Systems', 'Nos', '8479', 245000, 6, 4, { rdso_approved: 1 }],
    ['GFL-HY', 'Track Based Lubricator — Hydraulic', 'Gauge Face Lubricating Systems', 'Nos', '8479', 98000, 2, 5, { rdso_approved: 1 }],
    ['GRS-180', 'Rail Curve Lubricating Grease (180 kg drum)', 'Gauge Face Lubricating Systems', 'Drum', '2710', 46000, 40, 15],
    ['HFE-4', 'Hard Facing Electrode 4.0 mm (5 kg pkt)', 'Hard-Facing Electrodes', 'Pkt', '8311', 2150, 350, 200],
    ['HFE-5', 'Hard Facing Electrode 5.0 mm (5 kg pkt)', 'Hard-Facing Electrodes', 'Pkt', '8311', 2300, 120, 150],
    ['TRB-01', 'Hand-held Tribometer Trolley', 'Track Measurement & Analysis', 'Nos', '9031', 680000, 2, 1],
    ['TMG-01', 'Digital Track Gauge & Cross-Level Meter', 'Track Measurement & Analysis', 'Nos', '9031', 92000, 10, 4],
    ['SFT-RT', 'Digital Rail Thermometer', 'Track Safety Equipment', 'Nos', '9025', 4800, 45, 20],
    ['SFT-KIT', 'Track Protection Safety Kit (flags, lamps)', 'Track Safety Equipment', 'Set', '8608', 6500, 60, 25],
    ['TRL-PSH', 'Rail Push Trolley', 'Track Transportation & Equipment', 'Nos', '8604', 74000, 5, 2],
    ['SVC-ATW', 'AT Welding Execution (per joint)', AT, 'Joint', '9987', 4800, 0, 0, { is_service: 1 }],
    ['SVC-USFD', 'USFD Testing of Rail / Weld (per joint)', 'Ultrasonic Testing Systems', 'Joint', '9983', 650, 0, 0, { is_service: 1 }],
    ['SVC-AMC', 'Lubricator Annual Maintenance (per unit)', 'Gauge Face Lubricating Systems', 'Unit', '9987', 36000, 0, 0, { is_service: 1 }],
    ['SVC-TRN', 'Training Workshop & Technical Assistance', AT, 'Batch', '9992', 45000, 0, 0, { is_service: 1 }],
  ];
  for (const [sku, name, category, unit, hsn_code, price, stock_qty, reorder_level, extra] of products) {
    const row = { sku, name, category, unit, hsn_code, price, stock_qty, reorder_level, gst_rate: 18, ...extra };
    prod[sku] = { id: insert(db, 'products', row), ...row };
  }

  /* -------------------------------- production lots -------------------------------- */
  const lots: Record<string, number> = {};
  const lotRows: [key: string, sku: string, mfg: number, section: string, grade: string, made: number, left: number, qc: string, insp: string][] = [
    ['old52', 'ATK-52-90', -325, '52 kg', '880 / 90 UTS', 400, 60, 'passed', 'passed'],
    ['cr100', 'ATK-CR100', -90, 'CR100', '880 / 90 UTS', 140, 100, 'passed', 'passed'],
    ['a60', 'ATK-60-90', -70, '60 kg (UIC 60)', '880 / 90 UTS', 2600, 940, 'passed', 'passed'],
    ['a52', 'ATK-52-90', -45, '52 kg', '880 / 90 UTS', 900, 720, 'passed', 'passed'],
    ['hh', 'ATK-60-HH', -20, '60 kg (UIC 60)', '1080 HH', 500, 500, 'passed', 'pending'],
    ['fresh', 'ATK-60-90', -6, '60 kg (UIC 60)', '880 / 90 UTS', 800, 800, 'pending', 'pending'],
  ];
  const lotSeq: Record<string, number> = {};
  for (const [key, sku, mfg, rail_section, rail_grade, qty_produced, qty_available, qc_status, inspection_status] of lotRows) {
    const mfg_date = d(mfg);
    const period = `${mfg_date.slice(2, 4)}${mfg_date.slice(5, 7)}`;
    lotSeq[period] = (lotSeq[period] ?? 0) + 1;
    run(db, 'INSERT INTO counters (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', `batch:${period}`, lotSeq[period]);
    const tested = qc_status === 'passed';
    lots[key] = insert(db, 'batches', {
      batch_no: `ATW-${period}-${String(lotSeq[period]).padStart(3, '0')}`,
      product_id: prod[sku].id,
      mfg_date,
      expiry_date: addMonths(mfg_date, 12),
      rail_section,
      rail_grade,
      qty_produced,
      qty_available,
      qc_status,
      hardness: tested ? 288 : null,
      transverse_load: tested ? 1420 : null,
      deflection: tested ? 14.5 : null,
      spectro_ok: tested ? 1 : null,
      macro_ok: tested ? 1 : null,
      inspection_status,
      inspection_cert_no: inspection_status === 'passed' ? `RDSO-QA/DEMO/${period}/${lotSeq[period]}` : null,
      inspected_on: inspection_status === 'passed' ? d(mfg + 8) : null,
    });
  }

  /* ---------------------------------- customers ---------------------------------- */
  const acc: Record<string, number> = {};
  const contact: Record<string, number> = {};
  const accounts: [key: string, name: string, type: string, zone: string | null, city: string, state: string | null, country: string, owner: string, rating: string][] = [
    ['cr', 'Central Railway — Pune Division', 'Indian Railways', 'Central Railway', 'Pune', 'Maharashtra', 'India', 'rahul', 'A'],
    ['wr', 'Western Railway — Mumbai Central Division', 'Indian Railways', 'Western Railway', 'Mumbai', 'Maharashtra', 'India', 'rahul', 'A'],
    ['swr', 'South Western Railway — Hubballi Division', 'Indian Railways', 'South Western Railway', 'Hubballi', 'Karnataka', 'India', 'rahul', 'B'],
    ['dfc', 'DFCCIL — Western Corridor', 'DFCCIL', 'WDFC', 'Ahmedabad', 'Gujarat', 'India', 'priya', 'A'],
    ['mm', 'Maha-Metro (Pune Metro)', 'Metro Rail', null, 'Pune', 'Maharashtra', 'India', 'sneha', 'A'],
    ['dmrc', 'Delhi Metro Rail Corporation', 'Metro Rail', null, 'New Delhi', 'Delhi', 'India', 'sneha', 'B'],
    ['sahyadri', 'Sahyadri Infra Projects Pvt Ltd', 'Contractor', null, 'Pune', 'Maharashtra', 'India', 'sneha', 'B'],
    ['deccan', 'Deccan Track Builders', 'Contractor', null, 'Hyderabad', 'Telangana', 'India', 'rahul', 'B'],
    ['gateway', 'Gateway Rail Traders', 'Trader', null, 'Navi Mumbai', 'Maharashtra', 'India', 'sneha', 'C'],
    ['vidarbha', 'Vidarbha Steel Works', 'Steel Plant / Industry', null, 'Nagpur', 'Maharashtra', 'India', 'sneha', 'B'],
    ['konark', 'Konark Port Logistics', 'Port / Shipyard', null, 'Paradip', 'Odisha', 'India', 'priya', 'B'],
    ['gulf', 'Gulf Track Contracting LLC', 'Export Customer', null, 'Dubai', null, 'United Arab Emirates', 'vikram', 'A'],
    ['rift', 'Rift Valley Railworks Ltd', 'Export Customer', null, 'Nairobi', null, 'Kenya', 'vikram', 'C'],
  ];
  const contacts: [account: string, name: string, designation: string][] = [
    ['cr', 'R. K. Sharma', 'Sr. DEN (Co-ordination)'], ['cr', 'S. Kulkarni', 'ADEN — Daund'],
    ['wr', 'M. Fernandes', 'Dy. CE (Track)'], ['swr', 'N. Hegde', 'DEN (Central)'],
    ['dfc', 'A. Mehta', 'General Manager (Civil)'], ['mm', 'P. Gokhale', 'Manager (Track)'],
    ['dmrc', 'V. Khanna', 'Dy. HOD (Permanent Way)'], ['sahyadri', 'Kiran Jagtap', 'Director'],
    ['deccan', 'Ravi Reddy', 'Purchase Manager'], ['gateway', 'Farhan Ansari', 'Proprietor'],
    ['vidarbha', 'Meera Bhoyar', 'Maintenance Head'], ['konark', 'D. Patnaik', 'Chief Engineer'],
    ['gulf', 'Omar Haddad', 'Procurement Lead'], ['rift', 'Grace Wanjiru', 'Project Engineer'],
  ];
  accounts.forEach(([key, name, type, zone, city, state, country, owner, rating], i) => {
    acc[key] = insert(db, 'accounts', {
      name, type, zone, city, state, country, rating,
      owner_id: emp[owner],
      vendor_code: ['Indian Railways', 'DFCCIL'].includes(type) ? `IREPS-DEMO-${1001 + i}` : null,
      email: `purchase@${key}.example`,
      created_at: at(-400 + i * 12),
    });
  });
  contacts.forEach(([account, name, designation], i) => {
    const primary = !contact[account];
    const id = insert(db, 'contacts', {
      account_id: acc[account], name, designation, is_primary: primary ? 1 : 0,
      email: `${name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@${account}.example`,
      phone: `+91 90000 ${String(20001 + i)}`,
    });
    if (primary) contact[account] = id;
  });

  /* ---------------------------------- deals ---------------------------------- */
  const opp: Record<string, number> = {};
  type Stage = 'enquiry' | 'technical' | 'quotation' | 'negotiation' | 'won' | 'lost';
  const addOpp = (key: string, account: string, title: string, category: string, value: number, stage: Stage, close: number, owner: string, created: number, source: string, lost_reason?: string) => {
    const patch = stagePatch(stage);
    opp[key] = insert(db, 'opportunities', {
      opp_no: docNumber(db, 'OPP', d(created)),
      title, account_id: acc[account], contact_id: contact[account], category, value,
      expected_close: d(close), owner_id: emp[owner], source, lost_reason,
      ...patch,
      closed_at: stage === 'won' || stage === 'lost' ? d(Math.min(close, 0)) : null,
      stage_changed_at: at(Math.max(created, -18)),
      created_at: at(created),
    });
  };
  addOpp('crKits', 'cr', 'Annual supply of 60 kg AT welding kits (8,000 sets)', AT, 26_000_000, 'negotiation', 20, 'rahul', -64, 'Tender Portal');
  addOpp('crGfl', 'cr', 'Track lubricators for ghat-section curves (24 nos)', 'Gauge Face Lubricating Systems', 5_880_000, 'technical', 45, 'rahul', -30, 'Referral');
  addOpp('wrUsfd', 'wr', 'USFD testers for suburban section', 'Ultrasonic Testing Systems', 1_480_000, 'quotation', 15, 'rahul', -26, 'Phone Call');
  addOpp('swrStm', 'swr', 'Rail drilling & cutting machines for P-Way gangs', 'Small Track Machines', 4_200_000, 'enquiry', 60, 'rahul', -8, 'Email');
  addOpp('dfcGfl', 'dfc', 'Lubricators with 3-year AMC — Rewari–Palanpur', 'Gauge Face Lubricating Systems', 11_500_000, 'negotiation', 12, 'priya', -75, 'Tender Portal');
  addOpp('mmWeld', 'mm', 'Depot AT welding execution (1,200 joints)', AT, 5_760_000, 'quotation', 25, 'sneha', -21, 'Exhibition');
  addOpp('dmrcCr', 'dmrc', 'Crane rail AT kits for depot cranes', AT, 216_000, 'won', -20, 'sneha', -50, 'Email');
  addOpp('sahGrd', 'sahyadri', 'Rail grinder + genset packages (6)', 'Rail Welding Equipment', 1_878_000, 'quotation', 10, 'sneha', -14, 'Website');
  addOpp('decHfe', 'deccan', 'Hard-facing electrodes — annual rate contract', 'Hard-Facing Electrodes', 920_000, 'technical', 30, 'rahul', -19, 'IndiaMART');
  addOpp('gwMld', 'gateway', 'Distributor stock — moulds & crucibles', AT, 1_420_000, 'won', -2, 'sneha', -30, 'IndiaMART');
  addOpp('vidCr', 'vidarbha', 'CR100 crane rail welding & kits', AT, 612_000, 'won', -12, 'sneha', -40, 'Website');
  addOpp('gulfAt', 'gulf', 'R260 AT kits for metro extension project', AT, 8_800_000, 'quotation', 40, 'vikram', -35, 'Exhibition');
  addOpp('riftGfl', 'rift', 'Tribometer + lubricator pilot', 'Gauge Face Lubricating Systems', 3_100_000, 'technical', 75, 'vikram', -44, 'Referral');
  addOpp('konKit', 'konark', 'Port siding track maintenance kit', 'Rail Welding Equipment', 1_400_000, 'enquiry', 50, 'priya', -5, 'Phone Call');
  addOpp('crImp', 'cr', 'Impact wrenches for yard maintenance', 'Small Track Machines', 740_000, 'lost', -40, 'rahul', -90, 'Tender Portal', 'Price — L2 by 3.1%');
  addOpp('dmrcTrb', 'dmrc', 'Tribometer for curve friction study', 'Track Measurement & Analysis', 680_000, 'lost', -60, 'sneha', -110, 'Email', 'Postponed by customer');

  /* ---------------------------------- leads ---------------------------------- */
  const lead: Record<string, number> = {};
  const addLead = (key: string, row: Row, created: number) => {
    const data = { ...row, interests: JSON.stringify(row.interests ?? []), owner_id: emp[row.owner] };
    delete (data as Row).owner;
    lead[key] = insert(db, 'leads', {
      ...data,
      lead_no: docNumber(db, 'LD', d(created)),
      score: scoreLead(data),
      created_at: at(created),
    });
  };
  addLead('balaji', { source: 'Website', company_type: 'Contractor', company_name: 'Shree Balaji Rail Infra', contact_name: 'Amit Sahu', email: 'amit@balajirail.example', phone: '+91 90000 30001', city: 'Raipur', interests: ['AluminoThermit Welding Execution', 'USFD Testing for Rail / Weld'], message: 'We have a siding work of 340 joints in Raipur. Please share rates for welding with USFD testing.', status: 'new', owner: 'rahul', next_follow_up: d(1) }, 0);
  addLead('nagpur', { source: 'Website', company_type: 'Trader', company_name: 'Nagpur Industrial Supplies', contact_name: 'Sachin Wankhede', email: 'sachin@nis.example', phone: '+91 90000 30002', city: 'Nagpur', interests: ['Hard-Facing Electrodes'], message: 'Need dealership price for hard facing electrodes.', status: 'new', owner: 'vikram', next_follow_up: d(1) }, 0);
  addLead('lanka', { source: 'Email', company_type: 'Export Customer', company_name: 'Lanka Rail Engineering', contact_name: 'N. Perera', email: 'perera@lankarail.example', phone: '+94 70 000 0000', city: 'Colombo', country: 'Sri Lanka', interests: ['Aluminothermic Welding'], message: 'Requesting offer for R260 AT welding kits, 1500 sets.', status: 'new', owner: 'vikram', next_follow_up: d(0) }, -1);
  addLead('mahalaxmi', { source: 'IndiaMART', company_type: 'Contractor', company_name: 'Mahalaxmi Engineering Works', contact_name: 'Prakash Jadhav', phone: '+91 90000 30004', city: 'Solapur', interests: ['Aluminothermic Welding'], message: '52 kg AT kits — 200 sets', status: 'contacted', owner: 'rahul', next_follow_up: d(-1) }, -6);
  addLead('eastern', { source: 'Exhibition', company_type: 'Metro Rail', company_name: 'Eastern Metro Consultants', contact_name: 'Ananya Sen', email: 'ananya@emc.example', city: 'Kolkata', interests: ['Track Measurement & Analysis'], message: 'Met at the rail expo; interested in tribometer demo.', status: 'qualified', owner: 'sneha', next_follow_up: d(3) }, -12);
  addLead('bprs', { source: 'Referral', company_type: 'Contractor', company_name: 'Bharat Port Rail Services', contact_name: 'Joseph D’Souza', email: 'joseph@bprs.example', phone: '+91 90000 30006', city: 'Mangaluru', interests: ['USFD Testing for Rail / Weld', 'Track Maintenance Services'], message: 'Annual USFD testing contract for port sidings.', status: 'qualified', owner: 'rahul', next_follow_up: d(2) }, -9);
  addLead('steel', { source: 'WhatsApp', company_type: 'Manufacturer', company_name: 'Siddhivinayak Alloys', contact_name: 'Rohit Shah', phone: '+91 90000 30007', city: 'Surat', interests: ['Aluminothermic Welding'], status: 'contacted', owner: 'sneha', next_follow_up: d(4) }, -4);
  addLead('student', { source: 'Website', company_type: 'Manufacturer', contact_name: 'Test Enquiry', email: 'someone@mail.example', interests: ['Training Workshops & Technical Assistance'], status: 'disqualified', disqualify_reason: 'Not a business requirement', owner: 'sneha' }, -20);
  addLead('sah', { source: 'Website', company_type: 'Contractor', company_name: 'Sahyadri Infra Projects Pvt Ltd', contact_name: 'Kiran Jagtap', email: 'kiran@sahyadri.example', phone: '+91 90000 30009', city: 'Pune', interests: ['Rail Welding Equipment'], status: 'converted', owner: 'sneha' }, -15);
  update(db, 'leads', lead.sah, { account_id: acc.sahyadri, opportunity_id: opp.sahGrd });

  /* ---------------------------------- tenders ---------------------------------- */
  const tender: Record<string, number> = {};
  const tenders: [key: string, no: string, title: string, account: string, portal: string, category: string, due: number, est: number, emd: number, emdStatus: string, status: string, owner: string, extra?: Row][] = [
    ['t1', 'DEMO-CR-PUNE-AT-118', 'Supply of AT welding portions (60 kg / 90 UTS) with accessories', 'cr', 'IREPS', AT, 3, 26_000_000, 260_000, 'to_pay', 'preparing', 'rahul'],
    ['t2', 'DEMO-WR-TRK-2291', 'Supply & commissioning of electronic track lubricators', 'wr', 'IREPS', 'Gauge Face Lubricating Systems', 9, 7_350_000, 147_000, 'to_pay', 'identified', 'rahul'],
    ['t3', 'DEMO-MM-PW-07', 'AT welding execution at metro depot (rate contract)', 'mm', 'Metro e-Procurement', AT, 16, 5_760_000, 115_000, 'to_pay', 'preparing', 'sneha'],
    ['t4', 'DEMO-SWR-USFD-44', 'Ultrasonic rail & weld testing machines', 'swr', 'IREPS', 'Ultrasonic Testing Systems', -6, 3_400_000, 68_000, 'paid', 'submitted', 'rahul', { bid_value: 3_260_000 }],
    ['t5', 'DEMO-DFC-GFL-12', 'Track based lubricators with 3 years AMC', 'dfc', 'DFCCIL e-Tender', 'Gauge Face Lubricating Systems', -20, 11_800_000, 236_000, 'paid', 'technical_evaluation', 'priya', { bid_value: 11_500_000 }],
    ['t6', 'DEMO-CR-STM-309', 'Rail drilling machines (fuel operated)', 'cr', 'IREPS', 'Small Track Machines', -32, 2_900_000, 58_000, 'paid', 'reverse_auction', 'rahul', { bid_value: 2_760_000 }],
    ['t7', 'DEMO-WR-AT-1907', 'AT welding kits 60 kg — annual requirement', 'wr', 'IREPS', AT, -255, 3_900_000, 78_000, 'refunded', 'awarded', 'rahul', { bid_value: 3_900_000, rank: 'L1' }],
    ['t8', 'DEMO-CR-WR-552', 'Battery operated impact wrenches', 'cr', 'GeM', 'Small Track Machines', -55, 760_000, 15_200, 'refund_pending', 'lost', 'rahul', { bid_value: 740_000, rank: 'L2' }],
  ];
  for (const [key, tender_no, title, account, portal, category, due, estimated_value, emd_amount, emd_status, status, owner, extra] of tenders) {
    tender[key] = insert(db, 'tenders', {
      tender_no, title, account_id: acc[account], authority: accounts.find((a) => a[0] === account)![1], portal, category,
      publish_date: d(due - 30), due_date: d(due), opening_date: d(due + 1), estimated_value, emd_amount, emd_status,
      emd_mode: 'Online', status, owner_id: emp[owner], ...extra,
    });
  }
  update(db, 'tenders', tender.t5, { opportunity_id: opp.dfcGfl });
  update(db, 'tenders', tender.t1, { opportunity_id: opp.crKits });

  /* ------------------------------ quotations & orders ------------------------------ */
  const company = getSetting(db, 'company', DEFAULT_COMPANY);
  type Line = [sku: string, qty: number, discount?: number, rate?: number];
  const addQuote = (opts: {
    account: string; owner: string; date: number; lines: Line[]; status: string; subject: string;
    opportunity?: string; approval?: string; currency?: string; fx?: number; freight?: number;
  }) => {
    const a = accounts.find((x) => x[0] === opts.account)!;
    const isExport = a[6] !== 'India';
    const currency = opts.currency ?? 'INR';
    const fx = opts.fx ?? 1;
    const lines = opts.lines.map(([sku, qty, discount = 0, rate]) => {
      const p = prod[sku];
      return { p, qty, rate: rate ?? round2(p.price / fx), discount_percent: discount, gst_rate: 18 };
    });
    const placeOfSupply = isExport ? a[6] : a[5];
    const totals = computeTotals(lines, { companyState: company.state, placeOfSupply, isExport, freight: opts.freight ?? 0 });
    const { lineAmounts, ...money } = totals;
    const date = d(opts.date);
    const id = insert(db, 'quotations', {
      quote_no: docNumber(db, 'QT', date),
      account_id: acc[opts.account], contact_id: contact[opts.account],
      opportunity_id: opts.opportunity ? opp[opts.opportunity] : null,
      subject: opts.subject, quote_date: date, valid_till: addDays(date, 45), status: opts.status,
      approval_status: opts.approval ?? 'not_required', place_of_supply: placeOfSupply, is_export: isExport ? 1 : 0,
      currency, exchange_rate: fx, ...money,
      payment_terms: isExport ? '30% advance, balance by irrevocable LC at sight.' : '95% on receipt of material, 5% after warranty.',
      delivery_terms: isExport ? 'FOB Nhava Sheva, within 45 days of PO and advance.' : 'FOR destination, within 45 days of purchase order.',
      owner_id: emp[opts.owner],
      created_at: at(opts.date),
    });
    lines.forEach((l, i) =>
      insert(db, 'quotation_items', {
        quotation_id: id, position: i + 1, product_id: l.p.id, description: l.p.name, hsn_code: l.p.hsn_code,
        unit: l.p.unit, qty: l.qty, rate: l.rate, discount_percent: l.discount_percent,
        gst_rate: isExport ? 0 : 18, amount: lineAmounts[i],
      }),
    );
    return { id, lines, lineAmounts, total: money.total, taxable: money.taxable, currency, fx, isExport };
  };

  const addOrder = (opts: {
    account: string; owner: string; date: number; lines: Line[]; status: string; agency: string;
    paid: number; po: string; opportunity?: string; currency?: string; fx?: number; lots?: Record<string, string>;
  }) => {
    const q = addQuote({
      account: opts.account, owner: opts.owner, date: opts.date - 8, lines: opts.lines, status: 'accepted',
      subject: `Supply against enquiry — ${accounts.find((a) => a[0] === opts.account)![1]}`,
      opportunity: opts.opportunity, currency: opts.currency, fx: opts.fx,
    });
    const flow = ['confirmed', 'in_production', 'inspection', 'ready', 'dispatched', 'delivered', 'closed'];
    const step = flow.indexOf(opts.status);
    const inspected = opts.agency === 'none' ? 'not_required' : step >= 3 ? 'passed' : 'pending';
    const id = insert(db, 'orders', {
      order_no: docNumber(db, 'SO', d(opts.date)),
      quotation_id: q.id, account_id: acc[opts.account], opportunity_id: opts.opportunity ? opp[opts.opportunity] : null,
      po_number: opts.po, po_date: d(opts.date - 2), order_date: d(opts.date), status: opts.status,
      delivery_due: d(opts.date + 45), inspection_agency: opts.agency, inspection_status: inspected,
      inspection_cert_no: inspected === 'passed' ? `${opts.agency.toUpperCase().slice(0, 5)}/IC/${1000 + q.id}` : null,
      transporter: step >= 4 ? 'Western Roadlines' : null,
      lr_no: step >= 4 ? `LR${480000 + q.id * 7}` : null,
      eway_bill_no: step >= 4 && !q.isExport ? `2710${String(10000000 + q.id * 7919)}` : null,
      dispatched_on: step >= 4 ? d(Math.min(opts.date + 22, -1)) : null,
      delivered_on: step >= 5 ? d(Math.min(opts.date + 30, -1)) : null,
      currency: q.currency, exchange_rate: q.fx, total: q.total, total_inr: round2(q.total * q.fx),
      owner_id: emp[opts.owner], created_at: at(opts.date),
    });
    q.lines.forEach((l, i) =>
      insert(db, 'order_items', {
        order_id: id, position: i + 1, product_id: l.p.id, description: l.p.name, unit: l.p.unit, qty: l.qty,
        rate: l.rate, discount_percent: l.discount_percent, gst_rate: q.isExport ? 0 : 18, amount: q.lineAmounts[i],
        batch_id: opts.lots?.[l.p.sku] ? lots[opts.lots[l.p.sku]] : null,
      }),
    );
    if (opts.paid > 0) {
      const amount = opts.paid >= 1 ? q.total : round2(q.total * opts.paid);
      insert(db, 'payments', {
        order_id: id, paid_on: d(Math.min(opts.date + 40, -1)), amount,
        mode: q.isExport ? 'Wire (SWIFT)' : 'NEFT/RTGS', reference: `UTR-DEMO-${5000 + id}`,
      });
      update(db, 'orders', id, { amount_received: amount });
    }
    return id;
  };

  addOrder({ account: 'wr', owner: 'rahul', date: -250, lines: [['ATK-60-90', 1200]], status: 'closed', agency: 'RDSO', paid: 1, po: 'WR/DEMO/PO/4471' });
  addOrder({ account: 'cr', owner: 'rahul', date: -222, lines: [['ATK-52-90', 800], ['CRU-SS', 800]], status: 'closed', agency: 'RDSO', paid: 1, po: 'CR/DEMO/PO/1022' });
  addOrder({ account: 'dfc', owner: 'priya', date: -190, lines: [['GFL-ES', 18], ['GRS-180', 30]], status: 'closed', agency: 'RITES', paid: 1, po: 'DFCC/DEMO/338' });
  addOrder({ account: 'mm', owner: 'sneha', date: -158, lines: [['SVC-ATW', 650]], status: 'closed', agency: 'Consignee', paid: 1, po: 'MMRCL/DEMO/91' });
  addOrder({ account: 'sahyadri', owner: 'sneha', date: -128, lines: [['GRD-PM', 4, 5], ['GEN-GR', 4, 5]], status: 'delivered', agency: 'none', paid: 0.7, po: 'SIPL/26/204' });
  addOrder({ account: 'gulf', owner: 'vikram', date: -104, lines: [['ATK-60-HH', 900, 0, 46]], status: 'delivered', agency: 'Third Party', paid: 0.5, po: 'GTC-PO-2207', currency: 'USD', fx: 84.5 });
  addOrder({ account: 'swr', owner: 'rahul', date: -81, lines: [['USFD-SRT', 3], ['USFD-WLD', 2]], status: 'delivered', agency: 'RITES', paid: 0.6, po: 'SWR/DEMO/PO/77' });
  addOrder({ account: 'deccan', owner: 'rahul', date: -57, lines: [['HFE-4', 400, 4], ['HFE-5', 200, 4]], status: 'closed', agency: 'none', paid: 1, po: 'DTB/PO/118' });
  addOrder({ account: 'cr', owner: 'rahul', date: -36, lines: [['ATK-60-90', 1500]], status: 'dispatched', agency: 'RDSO', paid: 0, po: 'CR/DEMO/PO/1388', lots: { 'ATK-60-90': 'a60' } });
  addOrder({ account: 'dmrc', owner: 'sneha', date: -20, lines: [['ATK-CR100', 40]], status: 'ready', agency: 'Consignee', paid: 0, po: 'DMRC/DEMO/5521', opportunity: 'dmrcCr', lots: { 'ATK-CR100': 'cr100' } });
  addOrder({ account: 'vidarbha', owner: 'sneha', date: -12, lines: [['ATK-CR100', 60], ['SVC-ATW', 60]], status: 'in_production', agency: 'none', paid: 0.3, po: 'VSW/1203', opportunity: 'vidCr' });
  addOrder({ account: 'wr', owner: 'rahul', date: -5, lines: [['DRL-F', 3], ['CUT-LW22', 6], ['IMP-BAT', 10, 3]], status: 'inspection', agency: 'RITES', paid: 0, po: 'WR/DEMO/PO/5102' });
  addOrder({ account: 'gateway', owner: 'sneha', date: -2, lines: [['CRU-SS', 1000, 8], ['MLD-3P', 1000, 8]], status: 'confirmed', agency: 'none', paid: 0, po: 'GRT/77', opportunity: 'gwMld' });

  addQuote({ account: 'dfc', owner: 'priya', date: -11, lines: [['GFL-ES', 42, 6], ['SVC-AMC', 42]], status: 'sent', subject: 'Track based lubricators with AMC — Rewari–Palanpur', opportunity: 'dfcGfl', freight: 85000 });
  addQuote({ account: 'mm', owner: 'sneha', date: -9, lines: [['SVC-ATW', 1200]], status: 'sent', subject: 'AT welding execution at depot — 1,200 joints', opportunity: 'mmWeld' });
  addQuote({ account: 'wr', owner: 'rahul', date: -7, lines: [['USFD-SRT', 2], ['USFD-WLD', 2]], status: 'sent', subject: 'Ultrasonic testing machines', opportunity: 'wrUsfd' });
  addQuote({ account: 'gulf', owner: 'vikram', date: -4, lines: [['ATK-60-HH', 2200, 0, 45]], status: 'sent', subject: 'R260 AT welding kits — metro extension', opportunity: 'gulfAt', currency: 'USD', fx: 84.5 });
  addQuote({ account: 'sahyadri', owner: 'sneha', date: -1, lines: [['GRD-PM', 6, 12], ['GEN-GR', 6, 12]], status: 'draft', subject: 'Rail grinder + genset packages', opportunity: 'sahGrd', approval: 'pending' });

  /* ------------------------------ AMC & service jobs ------------------------------ */
  const amc: Record<string, number> = {};
  const addAmc = (key: string, account: string, title: string, units: number, site: string, start: number, end: number, value: number, next: number | null, owner: string) => {
    amc[key] = insert(db, 'amc_contracts', {
      contract_no: docNumber(db, 'AMC', d(Math.max(start, -260))),
      account_id: acc[account], product_id: prod['GFL-ES'].id, title, units, site, start_date: d(start), end_date: d(end),
      value, visit_frequency_days: 90, next_visit_date: next === null ? null : d(next), owner_id: emp[owner],
    });
  };
  addAmc('dfc', 'dfc', 'Lubricator AMC — WDFC curves', 18, 'Palanpur section', -185, 180, 648_000, 4, 'priya');
  addAmc('cr', 'cr', 'Lubricator AMC — Bhor Ghat', 12, 'Lonavala – Karjat', -320, 45, 432_000, 12, 'rahul');
  addAmc('mm', 'mm', 'Depot lubricator maintenance', 4, 'Range Hill depot', -60, 305, 144_000, 30, 'sneha');
  addAmc('konark', 'konark', 'Port siding lubricators', 2, 'Paradip port yard', -400, -35, 72_000, null, 'priya');

  const ticket: Record<string, number> = {};
  const addTicket = (key: string, row: Row, created: number) => {
    const type = row.type as keyof typeof TICKET_CERT;
    ticket[key] = insert(db, 'tickets', {
      required_cert: TICKET_CERT[type] ?? null,
      ...row,
      ticket_no: docNumber(db, 'SR', d(created)),
      created_at: at(created),
      resolved_at: row.status === 'resolved' || row.status === 'closed' ? at(created + 3) : null,
    });
  };
  addTicket('gfl', { account_id: acc.dfc, contract_id: amc.dfc, product_id: prod['GFL-ES'].id, type: 'Breakdown', title: 'Lubricator not dispensing grease — KM 142/6 curve', site_location: 'Palanpur section, KM 142/6', priority: 'critical', status: 'assigned', assigned_to: emp.manoj, scheduled_date: d(0), owner_id: emp.priya }, -1);
  addTicket('failure', { account_id: acc.cr, type: 'Warranty Claim', title: 'Weld failure investigation — Daund yard line 3', site_location: 'Daund yard', priority: 'high', status: 'assigned', assigned_to: emp.imran, scheduled_date: d(2), owner_id: emp.rahul }, -2);
  addTicket('usfdWr', { account_id: acc.wr, type: 'USFD Testing', title: 'USFD testing of 120 AT joints — Virar section', site_location: 'Virar – Dahanu', priority: 'medium', status: 'assigned', assigned_to: emp.deepak, scheduled_date: d(4), owner_id: emp.rahul }, -3);
  addTicket('depot', { account_id: acc.mm, type: 'Welding Execution', title: 'AT welding execution — depot lines 4 to 7', site_location: 'Range Hill depot', priority: 'high', status: 'in_progress', assigned_to: emp.suresh, scheduled_date: d(0), owner_id: emp.sneha }, -10);
  addTicket('grinder', { account_id: acc.sahyadri, product_id: prod['GRD-PM'].id, type: 'Installation & Commissioning', title: 'Commissioning & operator training for rail grinders', site_location: 'Loni Kalbhor yard', priority: 'medium', status: 'open', scheduled_date: d(6), owner_id: emp.sneha }, -2);
  addTicket('usfdSwr', { account_id: acc.swr, product_id: prod['USFD-SRT'].id, type: 'Breakdown', title: 'USFD tester probe calibration drift', site_location: 'Hubballi', priority: 'medium', status: 'resolved', resolution: 'Probe cable replaced and recalibrated.', assigned_to: emp.deepak, scheduled_date: d(-24), owner_id: emp.rahul }, -27);
  addTicket('train', { account_id: acc.dmrc, type: 'Training', title: 'Training on crane rail AT welding', site_location: 'Delhi depot', priority: 'low', status: 'closed', resolution: 'Batch of 14 staff trained; feedback shared.', assigned_to: emp.imran, scheduled_date: d(-12), owner_id: emp.sneha }, -18);
  addTicket('amcPm', { account_id: acc.dfc, contract_id: amc.dfc, product_id: prod['GFL-ES'].id, type: 'Preventive Maintenance', title: 'AMC visit — Lubricator AMC — WDFC curves', site_location: 'Palanpur section', priority: 'medium', status: 'closed', resolution: 'All 18 units serviced, grease topped up.', assigned_to: emp.manoj, scheduled_date: d(-86), owner_id: emp.priya }, -90);

  /* ---------------------------------- weld register ---------------------------------- */
  const weldSeq: Record<string, number> = {};
  const addWeld = (row: Row) => {
    const fy = financialYear(row.welded_on);
    weldSeq[fy] = (weldSeq[fy] ?? 0) + 1;
    insert(db, 'welds', {
      ...row,
      weld_no: `WLD/${fy}/${String(weldSeq[fy]).padStart(5, '0')}`,
      warranty_till: addMonths(row.welded_on, DEFAULT_POLICY.weldWarrantyMonths),
    });
    run(db, 'INSERT INTO counters (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', `weld:${fy}`, weldSeq[fy]);
  };
  for (let i = 0; i < 18; i++) {
    const day = -34 + Math.floor(i / 2) * 3;
    const defective = i === 5;
    const pending = i >= 16;
    addWeld({
      account_id: acc.cr, project: 'Daund – Pune LWR conversion', section: 'Daund – Khutbav', km_post: `KM ${72 + Math.floor(i / 4)}/${(i % 4) * 2 + 1}`,
      line: i % 2 ? 'DN' : 'UP', rail_section: '60 kg (UIC 60)', rail_grade: '880 / 90 UTS', weld_type: 'SKV 25 mm', batch_id: lots.a60,
      welder_id: i % 3 === 0 ? emp.ganesh : emp.suresh, supervisor_id: emp.imran, welded_on: d(day),
      usfd_status: defective ? 'defective' : pending ? 'pending' : 'passed',
      usfd_tested_on: pending ? null : d(day + 2), usfd_by: pending ? null : emp.deepak,
      joint_status: defective ? 'cut_and_rewelded' : 'in_service',
      remarks: defective ? 'Flaw at weld foot; joint cut and re-welded.' : null,
    });
  }
  for (let i = 0; i < 8; i++) {
    const day = -8 + i;
    addWeld({
      account_id: acc.mm, project: 'Range Hill depot track work', section: `Depot line ${4 + (i % 4)}`, km_post: `Joint ${101 + i}`, line: 'Yard',
      rail_section: '60 kg (UIC 60)', rail_grade: '880 / 90 UTS', weld_type: 'SKV 25 mm', batch_id: lots.a60,
      welder_id: emp.suresh, supervisor_id: emp.imran, welded_on: d(Math.min(day, -1)),
      usfd_status: i < 4 ? 'passed' : 'pending', usfd_tested_on: i < 4 ? d(Math.min(day + 1, -1)) : null, usfd_by: i < 4 ? emp.deepak : null,
    });
  }

  /* -------------------------------------- HR -------------------------------------- */
  const certs: [string, string, number | null, string][] = [
    ['suresh', 'AT Welder (IRS T-19)', 210, 'IRS T-19 competency — Demo'],
    ['suresh', 'Track Safety & HSE', 90, 'Internal HSE'],
    ['suresh', 'First Aid', -15, 'Red Cross (demo)'],
    ['ganesh', 'AT Welder (IRS T-19)', 22, 'IRS T-19 competency — Demo'],
    ['ganesh', 'Track Safety & HSE', 140, 'Internal HSE'],
    ['imran', 'AT Welding Supervisor', 400, 'IRS T-19 competency — Demo'],
    ['imran', 'AT Welder (IRS T-19)', 150, 'IRS T-19 competency — Demo'],
    ['deepak', 'USFD Level-II', 320, 'ISNT (demo)'],
    ['deepak', 'Track Safety & HSE', 12, 'Internal HSE'],
    ['manoj', 'Lubricator Service', 500, 'Internal'],
    ['manoj', 'Track Safety & HSE', 200, 'Internal HSE'],
    ['kavita', 'USFD Level-II', -40, 'ISNT (demo)'],
  ];
  certs.forEach(([who, type, validFor, issuer], i) =>
    insert(db, 'certifications', {
      employee_id: emp[who], type, issued_by: issuer, certificate_no: `CERT-${2301 + i}`,
      issued_on: validFor === null ? null : d(validFor - 1095), valid_till: validFor === null ? null : d(validFor),
    }),
  );

  const leave = (who: string, type: string, from: number, to: number, status: string, reason: string) =>
    insert(db, 'leaves', {
      employee_id: emp[who], type, from_date: d(from), to_date: d(to), status, reason,
      days: Math.max(workingDays(d(from), d(to)), 1),
      decided_by: status === 'approved' ? userIds.pooja : null,
      decided_at: status === 'approved' ? at(from - 3) : null,
    });
  leave('sneha', 'Casual', 0, 0, 'approved', 'Family function');
  leave('ganesh', 'Sick', -1, 1, 'approved', 'Fever');
  leave('rahul', 'Earned', 10, 14, 'pending', 'Family trip');
  leave('deepak', 'Casual', 4, 4, 'pending', 'Personal work');
  leave('manoj', 'Comp Off', 20, 20, 'approved', 'Sunday breakdown duty');
  leave('vikram', 'Earned', -41, -37, 'approved', 'Vacation');

  const site: Record<string, string> = { suresh: 'Range Hill depot', imran: 'Daund yard', deepak: 'Virar section', manoj: 'Palanpur KM 142/6' };
  const rosterNow = ['gm', 'priya', 'rahul', 'vikram', 'imran', 'suresh', 'deepak', 'manoj', 'kavita', 'sanjay', 'neha', 'pooja'];
  rosterNow.forEach((who, i) =>
    insert(db, 'attendance', {
      employee_id: emp[who], date: now,
      status: site[who] ? 'site_duty' : who === 'vikram' ? 'wfh' : 'present',
      check_in: `0${8 + (i % 2)}:${String(30 + (i % 3) * 7).padStart(2, '0')}`,
      location: site[who] ?? null,
    }),
  );
  for (let back = 1; back <= 10; back++) {
    if (new Date(`${d(-back)}T00:00:00Z`).getUTCDay() === 0) continue;
    for (const who of rosterNow) {
      insert(db, 'attendance', { employee_id: emp[who], date: d(-back), status: site[who] ? 'site_duty' : 'present', check_in: '09:05', check_out: '18:10', location: site[who] ?? null });
    }
  }

  const expense = (who: string, on: number, category: string, amount: number, description: string, status: string, related?: [string, number]) =>
    insert(db, 'expenses', {
      claim_no: docNumber(db, 'EXP', d(on)), employee_id: emp[who], spent_on: d(on), category, amount, description, status,
      related_type: related?.[0], related_id: related?.[1],
      decided_by: status === 'submitted' ? null : userIds.pooja, decided_at: status === 'submitted' ? null : at(on + 2),
      paid_at: status === 'paid' ? at(on + 5) : null,
    });
  expense('rahul', -3, 'Travel', 4850, 'Pune – Daund site visit (cab)', 'submitted', ['opportunity', opp.crKits]);
  expense('manoj', -1, 'Travel', 12400, 'Emergency travel to Palanpur for breakdown', 'submitted', ['ticket', ticket.gfl]);
  expense('suresh', -9, 'Lodging', 6200, 'Stay during depot welding block', 'approved', ['ticket', ticket.depot]);
  expense('vikram', -48, 'Travel', 58000, 'Dubai customer visit', 'paid', ['opportunity', opp.gulfAt]);
  expense('sneha', -16, 'Local Conveyance', 1150, 'Maha-Metro office visit', 'paid', ['opportunity', opp.mmWeld]);

  /* ---------------------------------- follow-ups ---------------------------------- */
  const activity = (owner: string, type: string, subject: string, due: number, related?: [string, number], extra: Row = {}) =>
    insert(db, 'activities', {
      type, subject, due_date: d(due), owner_id: emp[owner], related_type: related?.[0], related_id: related?.[1], ...extra,
    });
  activity('rahul', 'Call', 'Follow up on price negotiation for annual AT kits', -2, ['opportunity', opp.crKits]);
  activity('rahul', 'Call', 'Call Sr. DEN about lubricator trial on ghat curves', 0, ['opportunity', opp.crGfl], { due_time: '11:30' });
  activity('rahul', 'Task', 'Prepare EMD payment for CR AT tender', 0, ['tender', tender.t1], { due_time: '14:00' });
  activity('rahul', 'Demo', 'Rail cutter demo at Hubballi', 5, ['opportunity', opp.swrStm]);
  activity('rahul', 'Call', 'Call back website enquiry: Shree Balaji Rail Infra', 1, ['lead', lead.balaji]);
  activity('priya', 'Meeting', 'DFCCIL commercial negotiation', 0, ['opportunity', opp.dfcGfl], { due_time: '15:00' });
  activity('priya', 'Task', 'Review Sahyadri discount request', 0, ['account', acc.sahyadri]);
  activity('sneha', 'Email', 'Share welding block schedule with Maha-Metro', -1, ['opportunity', opp.mmWeld]);
  activity('sneha', 'Site Visit', 'Vidarbha plant visit for crane rail survey', 3, ['account', acc.vidarbha]);
  activity('vikram', 'Email', 'Send R260 kit datasheet & test reports to Gulf Track', 0, ['opportunity', opp.gulfAt]);
  activity('vikram', 'Call', 'Intro call with Lanka Rail Engineering', 0, ['lead', lead.lanka], { due_time: '12:00' });
  activity('gm', 'Task', 'Review bid for CR annual AT kit tender', 0, ['tender', tender.t1], { due_time: '16:30' });
  activity('gm', 'Meeting', 'Monthly sales review', 2);
  activity('imran', 'Site Visit', 'Weld failure site inspection at Daund', 2, ['ticket', ticket.failure]);
  activity('imran', 'Task', 'Renew Ganesh’s AT welder certificate', 5);
  activity('neha', 'Call', 'Payment follow-up: SWR balance', 0, ['account', acc.swr]);
  activity('pooja', 'Task', 'Schedule HSE refresher for field team', 4);
  activity('rahul', 'Meeting', 'Technical discussion with WR track team', -6, ['opportunity', opp.wrUsfd], { status: 'done', outcome: 'Agreed on specs; quotation requested.', completed_at: at(-6) });
  activity('sneha', 'Call', 'Qualification call with Sahyadri', -13, ['account', acc.sahyadri], { status: 'done', outcome: 'Needs 6 grinder sets this quarter.', completed_at: at(-13) });

  insert(db, 'audit_log', { user_name: 'System', action: 'seed', entity: 'system', summary: 'Demo data loaded' });
}
