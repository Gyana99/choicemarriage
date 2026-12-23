/** Shapes shared by the landing page and the analytics dashboard (answer of POST /dashboardStats). */

export type DashboardView = 'overview' | 'analytics';

/** cohort = members who registered in the range (all members without one); lifetime = never filtered; period = inside the range */
export type StatScope = 'cohort' | 'lifetime' | 'period';

export interface StatCard {
  key: string;
  title: string;
  icon: string;
  tone: string;
  value: number;
  currency?: boolean;
  note?: string;
  /** undefined = no comparison shown, null = new (nothing to compare with) */
  growth?: number | null;
  route?: string;
  scope?: StatScope;
}

export interface RingItem {
  label: string;
  value: number;
  color: string;
}

export interface RecentRow {
  id?: string;
  name?: string;
  partner?: string;
  photo?: string;
  gender?: string;
  plan?: string;
  kind?: string;
  text?: string;
  amount?: number;
  date?: string;
  status?: string;
  mode?: string;
}

export interface DateRange {
  preset: string;
  label: string;
  from: string | null;
  to: string | null;
}

export interface DashboardAlert {
  key: string;
  label: string;
  count: number;
  route: string;
  level: 'warn' | 'danger' | 'info';
}
