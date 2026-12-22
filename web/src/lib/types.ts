/** API records are rows from SQLite; screens read the columns they need. */
export type Row = Record<string, any>;

export interface Page<T = Row> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Lookup {
  id: number;
  name: string;
  [key: string]: any;
}

export interface Meta {
  today: string;
  fy: string;
  company: { name: string; state: string };
  policy: { maxDiscountPercent: number; incentiveThresholdPercent: number; weldWarrantyMonths: number; weeklyOffDays: number[] };
  roles: Record<string, string>;
  productCategories: string[];
  serviceInterests: string[];
  accountTypes: string[];
  leadSources: string[];
  leadStatuses: string[];
  oppStages: string[];
  tenderPortals: string[];
  tenderStatuses: string[];
  emdModes: string[];
  emdStatuses: string[];
  orderStatuses: string[];
  inspectionAgencies: string[];
  ticketTypes: string[];
  ticketPriorities: string[];
  ticketStatuses: string[];
  ticketCert: Record<string, string>;
  railSections: string[];
  railGrades: string[];
  weldTypes: string[];
  usfdStatuses: string[];
  jointStatuses: string[];
  activityTypes: string[];
  departments: string[];
  employeeStatuses: string[];
  leaveTypes: string[];
  certTypes: string[];
  expenseCategories: string[];
  states: string[];
  currencies: string[];
}
