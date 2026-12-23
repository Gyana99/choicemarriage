// Copy of Patarabibaha/src/app/shared/pb-membership/membership-theme.ts (the website), so the admin
// preview shows a plan with the same colour, price and benefit list as the website. Keep both in step.

/**
 * Central membership theme + specification config, shared by Subscription Plans, Payment and My Plan,
 * so a plan has the same colour, icon, price and specification list everywhere.
 *
 * Plans come from the `membership_plan` table (admin-managed). Nothing here invents prices or
 * benefits: every value shown is read from the plan record.
 */

export interface MembershipTheme {
  key: string;
  /** accents: borders, icons, progress bars, button gradient start */
  primary: string;
  /** text on light backgrounds (AA contrast) and button gradient end */
  ink: string;
  /** light tinted background */
  soft: string;
  icon: string;
}

/** Named themes, matched by plan type/name keywords (the spec's palette). */
const NAMED: MembershipTheme[] = [
  { key: 'free', primary: '#64748B', ink: '#475569', soft: '#F1F5F9', icon: 'fa-regular fa-user' },
  { key: 'basic', primary: '#64748B', ink: '#475569', soft: '#F1F5F9', icon: 'fa-regular fa-user' },
  { key: 'silver', primary: '#647E9E', ink: '#465C78', soft: '#EDF3FA', icon: 'fa-solid fa-medal' },
  { key: 'gold', primary: '#B8860B', ink: '#7A5A08', soft: '#FFF5D9', icon: 'fa-solid fa-crown' },
  { key: 'platinum', primary: '#7C3AED', ink: '#5B21B6', soft: '#F3E8FF', icon: 'fa-solid fa-star' },
  { key: 'diamond', primary: '#2563EB', ink: '#1D4ED8', soft: '#EAF2FF', icon: 'fa-regular fa-gem' },
  { key: 'premium', primary: '#BE185D', ink: '#9D174D', soft: '#FCE7F3', icon: 'fa-solid fa-heart' },
  { key: 'elite', primary: '#047857', ink: '#065F46', soft: '#DFF7ED', icon: 'fa-solid fa-award' },
  { key: 'vip', primary: '#4338CA', ink: '#3730A3', soft: '#EDE9FE', icon: 'fa-solid fa-chess-queen' },
  { key: 'exclusive', primary: '#C2410C', ink: '#9A3412', soft: '#FFF0E5', icon: 'fa-solid fa-fire' },
  { key: 'royal', primary: '#0F766E', ink: '#115E59', soft: '#E0F5F2', icon: 'fa-solid fa-chess-king' },
];

/**
 * For plans whose name matches no keyword (e.g. "Select", "Give_2_Get_20" or a future admin plan).
 * Hues deliberately different from the named themes and from each other.
 */
const FALLBACK: MembershipTheme[] = [
  { key: 'teal-ocean', primary: '#0E7490', ink: '#155E75', soft: '#E0F4F8', icon: 'fa-solid fa-gift' },
  { key: 'coral', primary: '#D9485F', ink: '#A8293F', soft: '#FDECEF', icon: 'fa-solid fa-bolt' },
  { key: 'olive', primary: '#4D7C0F', ink: '#3F6212', soft: '#EEF7DF', icon: 'fa-solid fa-leaf' },
  { key: 'plum', primary: '#A21CAF', ink: '#86198F', soft: '#FAE8FB', icon: 'fa-solid fa-wand-magic-sparkles' },
  { key: 'bronze', primary: '#A16207', ink: '#854D0E', soft: '#FDF3DC', icon: 'fa-solid fa-trophy' },
  { key: 'cobalt', primary: '#1E40AF', ink: '#1E3A8A', soft: '#E6ECFB', icon: 'fa-solid fa-shield-heart' },
  { key: 'rosewood', primary: '#9F1239', ink: '#881337', soft: '#FCE8EE', icon: 'fa-solid fa-ring' },
  { key: 'pine', primary: '#166534', ink: '#14532D', soft: '#E3F4E8', icon: 'fa-solid fa-seedling' },
];

const norm = (v: any) => String(v ?? '').toLowerCase().replace(/[_-]+/g, ' ');

/** Keyword theme for a plan, or null. Word match on type, then name ("Gold Plus" -> gold). */
function namedTheme(plan: any): MembershipTheme | null {
  for (const field of [plan?.membership_plan_type, plan?.membership_plan_name]) {
    const words = norm(field).split(/\s+/);
    const hit = NAMED.find((t) => words.includes(t.key));
    if (hit) return hit;
  }
  return null;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/**
 * Themes for a set of plans, keyed by membership_plan_id.
 * - keyword plans get their named theme;
 * - the rest get fallback themes in order of their (stable, creation-time) plan ID — never the
 *   array order — skipping any already used, so plans shown together never share a theme;
 * - a second plan with the same keyword (e.g. two "Gold" plans) also moves to a fallback theme.
 * Pass the full plan list wherever possible so every page computes the same result.
 */
export function assignThemes(plans: any[]): Record<string, MembershipTheme> {
  const out: Record<string, MembershipTheme> = {};
  const used = new Set<string>();
  const list = [...(plans || [])].filter((p) => p?.membership_plan_id != null)
    .sort((a, b) => String(a.membership_plan_id).localeCompare(String(b.membership_plan_id), undefined, { numeric: true }));
  const rest: any[] = [];
  for (const p of list) {
    const t = namedTheme(p);
    if (t && !used.has(t.key)) {
      out[p.membership_plan_id] = t;
      used.add(t.key);
    } else rest.push(p);
  }
  for (const p of rest) {
    const usedThemes = Object.values(out);
    const free = FALLBACK.filter((t) => !used.has(t.key));
    const pool = free.length ? free : FALLBACK;
    // start at a stable, ID-based position; prefer a hue clearly different from every theme already
    // on screen (>= 40°), so e.g. a fallback blue never sits next to Diamond's blue
    const start = hash(String(p.membership_plan_id)) % pool.length;
    const ordered = [...pool.slice(start), ...pool.slice(0, start)];
    const t = ordered.find((c) => usedThemes.every((u) => hueGap(c.primary, u.primary) >= 40)) || ordered[0];
    out[p.membership_plan_id] = t;
    used.add(t.key);
  }
  return out;
}

function hue(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function hueGap(a: string, b: string): number {
  const d = Math.abs(hue(a) - hue(b));
  return Math.min(d, 360 - d);
}

/** Single plan without the list (e.g. list request failed): keyword theme, else a stable hash. */
export function themeForSingle(plan: any): MembershipTheme {
  return namedTheme(plan) || FALLBACK[hash(String(plan?.membership_plan_id ?? plan?.membership_plan_type ?? '')) % FALLBACK.length];
}

/** Inline CSS custom properties for a themed element. */
export function themeVars(t: MembershipTheme | null | undefined): Record<string, string> {
  if (!t) return {};
  return { '--plan': t.primary, '--plan-ink': t.ink, '--plan-soft': t.soft };
}

// ----------------------------------------------------------------- display helpers

export function planName(plan: any): string {
  const n = String(plan?.membership_plan_type || plan?.membership_plan_name || 'Plan').replace(/_/g, ' ').trim();
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/** Admin's free-text note, only when it adds something beyond the plan type. */
export function planDescription(plan: any): string {
  const name = String(plan?.membership_plan_name || '').trim();
  return name && norm(name) !== norm(plan?.membership_plan_type) ? name : '';
}

export function isFreePlan(plan: any): boolean {
  return Number(plan?.membership_plan_amount) === 0;
}

export function discountPercent(plan: any): number {
  const d = Number(plan?.membership_plan_dicount);
  return d > 0 && d < 100 ? d : 0;
}

/**
 * Amount to pay — the same formula the payment page has always used
 * (amount × (100 − discount%) / 100, rounded up). There is no separate server-calculated total.
 */
export function payableAmount(plan: any): number {
  const amount = Number(plan?.membership_plan_amount) || 0;
  return Math.ceil((amount * (100 - discountPercent(plan))) / 100);
}

export function inr(n: number): string {
  return '₹' + Math.round(n).toLocaleString('en-IN');
}

// ----------------------------------------------------------------- specifications

export type SpecState = 'available' | 'unavailable' | 'unknown';

export interface PlanSpec {
  key: string;
  label: string;
  icon: string;
  value: string;
  state: SpecState;
}

/**
 * Every specification stored on a plan, always in this order (so cards line up for comparison).
 * Field names are the existing membership_plan columns; the usage counters they feed are noted.
 */
export const SPEC_DEFS: { key: string; field: string; label: string; icon: string; unit?: string }[] = [
  { key: 'validity', field: 'membership_plan_validity_date', label: 'Validity', icon: 'fa-regular fa-calendar', unit: 'days' },
  { key: 'profile', field: 'membership_plan_visibility', label: 'Profile views', icon: 'fa-regular fa-eye' }, // profile_viwe
  { key: 'photo', field: 'membership_plan_no_of_photo', label: 'Photo views', icon: 'fa-regular fa-image' }, // photoviwe
  { key: 'contact', field: 'membership_plan_no_of_contact', label: 'Contact views', icon: 'fa-solid fa-address-book' }, // contact_view
  { key: 'contact_other', field: 'membership_plan_show_contact_number_other', label: 'Your number shown to others', icon: 'fa-solid fa-phone' }, // contact_view_other
  { key: 'message', field: 'membership_plan_of_send_message', label: 'Messages', icon: 'fa-regular fa-paper-plane' }, // sendmessage
  { key: 'chat', field: 'membership_plan_chating', label: 'Chats', icon: 'fa-regular fa-comments' }, // chating
  { key: 'horoscope', field: 'membership_plan_no_of_horscope', label: 'Horoscope views', icon: 'fa-solid fa-moon' }, // horscope
];

/** 0 = not included; missing = not provided (never "unlimited": the data has no such value). */
export function planSpecs(plan: any): PlanSpec[] {
  return SPEC_DEFS.map((d) => {
    const raw = plan?.[d.field];
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      return { key: d.key, label: d.label, icon: d.icon, value: 'Not provided', state: 'unknown' as SpecState };
    }
    const n = Number(raw);
    // -1 = unlimited (membership_plan convention, see node-backend-api membershipService)
    if (n === -1) return { key: d.key, label: d.label, icon: d.icon, value: 'Unlimited', state: 'available' as SpecState };
    if (!isNaN(n) && n <= 0) return { key: d.key, label: d.label, icon: d.icon, value: 'Not included', state: 'unavailable' as SpecState };
    const unit = d.unit ? ' ' + (n === 1 ? d.unit.replace(/s$/, '') : d.unit) : '';
    const value = isNaN(n) ? String(raw) : n.toLocaleString('en-IN') + unit;
    return { key: d.key, label: d.label, icon: d.icon, value, state: 'available' as SpecState };
  });
}
