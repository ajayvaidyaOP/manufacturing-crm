export const ROLES = {
  admin: 'Administrator',
  sales_manager: 'Sales Manager',
  sales: 'Sales Executive',
  engineer: 'Service / Welding Engineer',
  production: 'Production & QC',
  accounts: 'Accounts',
  hr: 'HR Manager',
} as const;
export type Role = keyof typeof ROLES;

export const MODULES = [
  'leads', 'accounts', 'contacts', 'opportunities', 'tenders', 'quotations', 'orders', 'payments',
  'products', 'batches', 'welds', 'tickets', 'amc', 'activities',
  'employees', 'leaves', 'attendance', 'certifications', 'expenses', 'incentives',
  'reports', 'users', 'settings',
] as const;
export type Module = (typeof MODULES)[number];

/** r = read, c = create, u = update, d = delete, a = approve (or pay). */
export type Action = 'r' | 'c' | 'u' | 'd' | 'a';

type Grant = Partial<Record<Module, string>>;

const everything: Grant = Object.fromEntries(MODULES.map((m) => [m, 'rcuda']));

const MATRIX: Record<Role, Grant> = {
  admin: everything,
  sales_manager: {
    leads: 'rcud', accounts: 'rcud', contacts: 'rcud', opportunities: 'rcud', tenders: 'rcud',
    quotations: 'rcuda', orders: 'rcu', payments: 'r', products: 'r', batches: 'r', welds: 'r',
    tickets: 'rcu', amc: 'rcu', activities: 'rcud', employees: 'r', leaves: 'ra', attendance: 'r',
    certifications: 'r', expenses: 'ra', incentives: 'r', reports: 'r',
  },
  sales: {
    leads: 'rcu', accounts: 'rcu', contacts: 'rcud', opportunities: 'rcu', tenders: 'rcu',
    quotations: 'rcu', orders: 'rc', payments: 'r', products: 'r', batches: 'r',
    tickets: 'rcu', amc: 'r', activities: 'rcud',
  },
  engineer: {
    accounts: 'r', contacts: 'r', tickets: 'rcu', amc: 'r', welds: 'rcu', batches: 'r',
    products: 'r', orders: 'r', activities: 'rcud',
  },
  production: {
    accounts: 'r', products: 'rcu', batches: 'rcu', orders: 'ru', welds: 'r', tickets: 'r', activities: 'rcud',
  },
  accounts: {
    accounts: 'r', contacts: 'r', quotations: 'r', orders: 'ru', payments: 'rcd', products: 'r',
    expenses: 'ra', reports: 'r', activities: 'rcud',
  },
  hr: {
    employees: 'rcud', leaves: 'ra', attendance: 'rcu', certifications: 'rcud', expenses: 'ra',
    incentives: 'r', reports: 'r', activities: 'rcud',
  },
};

export function can(role: Role, module: Module, action: Action): boolean {
  return MATRIX[role]?.[module]?.includes(action) ?? false;
}

export function permissionsFor(role: Role): Grant {
  return MATRIX[role] ?? {};
}

/** These roles may only change records they own (or unowned ones). */
export const OWNER_RESTRICTED: Role[] = ['sales', 'engineer'];
