import { Injectable } from '@angular/core';
import { forkJoin, Observable, of, throwError } from 'rxjs';
import { catchError, map, shareReplay } from 'rxjs/operators';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { PbMemberSummary } from '../pb-activity/member-summary.service';
import { incomeOptions } from '../occupation-rules';

export interface PbOpt { value: string; label: string; }

/** Master lists for the Advanced Search form. Every list is optional: a failed one is just empty. */
export interface AdvancedSearchMasters {
  religions: PbOpt[];
  castes: PbOpt[];
  marital: PbOpt[];
  education: PbOpt[];
  occupations: PbOpt[];
  incomes: PbOpt[];
  complexions: PbOpt[];
  zodiacs: PbOpt[];
  nakshatras: PbOpt[];
  diets: PbOpt[];
  /** Lists that could not be loaded (shown as a soft warning). */
  failed: string[];
}

export interface AdvancedSearchFilters {
  gender: string;            // 'Male' | 'Female'
  ageMin: string; ageMax: string;
  heightMin: string; heightMax: string; // inches
  complexion: string;
  religion: string; caste: string; subcaste: string;
  marital: string[];
  education: string[];
  occupation: string[];
  incomeMin: string; incomeMax: string; // annual_income.annualincome (lakh)
  country: string; state: string; city: string;
  manglik: string;           // '' | 'Yes' | 'No'
  rashi: string;
  nakshatra: string;
  diet: string[];
  photoOnly: boolean;
}

export interface AdvancedSearchPage { total: number; rows: PbMemberSummary[]; }

/** Allowed values for one search, used as a whitelist: anything not in these lists is dropped. */
export interface AdvancedSearchAllowed {
  masters: AdvancedSearchMasters;
  subcastes: PbOpt[];
  countries: string[]; states: string[]; cities: string[];
}

export const AGE_RANGE: PbOpt[] = Array.from({ length: 53 }, (_, i) => ({ value: String(18 + i), label: `${18 + i} yrs` }));

/** 4ft 6in … 7ft, value = total inches. Heights are stored in cm (user_physical_details.user_height). */
export const HEIGHT_RANGE: PbOpt[] = Array.from({ length: 31 }, (_, i) => {
  const inches = 54 + i;
  const ft = Math.floor(inches / 12), inch = inches % 12;
  return { value: String(inches), label: `${ft}ft${inch ? ' ' + inch + 'in' : ''} · ${Math.floor(inches * 2.54)}cm` };
});

/** Display names for stored diet values (the stored value is still what is searched). */
const DIET_LABELS: Record<string, string> = {
  'full vegetarian': 'Vegetarian',
  'non vegetarian': 'Non-Vegetarian',
  'eggiterian': 'Eggetarian',
  'occasional nonveg': 'Occasional Non-Veg',
};
/** Values the profile forms save; merged with whatever else is already in the database. */
const DIET_DEFAULTS = ['Full Vegetarian', 'Non Vegetarian', 'Eggiterian', 'Occasional Nonveg'];
const COMPLEXION_DEFAULTS = ['Very Fair', 'Fair', 'Wheatish', 'Wheatish Brown', 'Dark'];
const MARITAL_DEFAULTS = ['Single', 'Divorced', 'Widowed', 'Separated'];

const SAFE_ID = /^[A-Za-z0-9@._-]{1,60}$/;
const PAGE_SIZE = 12;

/**
 * Advanced Search data + query.
 *
 * There is no filter-search endpoint in the backend, so (as agreed) the search runs as one read-only
 * SELECT through the existing query endpoint (ApiParameterScript.fetchDataFormQuery), like the other
 * list pages do. To keep that safe the query is never built from free text:
 *  - every text value must be one of the options that were loaded for the form (whitelist), and is
 *    then quoted with escapeSql();
 *  - every number is parsed and range-checked; the member ID must match SAFE_ID.
 * Only card-level public columns are selected (no phone numbers, e-mail addresses or auth columns).
 */
@Injectable({ providedIn: 'root' })
export class AdvancedSearchService {
  readonly pageSize = PAGE_SIZE;
  private masters$?: Observable<AdvancedSearchMasters>;
  private subcastes = new Map<string, Observable<PbOpt[] | null>>();

  constructor(private api: ApiParameterScript) {}

  masters(): Observable<AdvancedSearchMasters> {
    if (this.masters$) return this.masters$;
    const failed: string[] = [];
    const list = (name: string, src: Observable<PbOpt[]>) =>
      src.pipe(catchError(() => { failed.push(name); return of([] as PbOpt[]); }));

    this.masters$ = forkJoin({
      religions: list('religion', this.table('religion', { status: 1 }, 'religion_name')),
      castes: list('caste', this.table('cast_table', { status: 1 }, 'cast_name')),
      education: list('education', this.table('highest_education', { status: 1 }, 'highest_education_name')),
      occupations: list('occupation', this.table('occupation', { status: 1 }, 'occupation_name')),
      zodiacs: list('rashi', this.table('zodiacs', { status: 1 }, 'name', (r) => (r.odia_name ? `${r.name} / ${r.odia_name}` : r.name))),
      nakshatras: list('nakshatra', this.table('nakshatra', {}, 'nakshatra_name')),
      incomes: list('income', this.incomes()),
      marital: list('marital status', this.distinct('user_info', 'user_marital_status', MARITAL_DEFAULTS)),
      complexions: list('complexion', this.distinct('user_physical_details', 'user_complextion', COMPLEXION_DEFAULTS)),
      diets: list('diet', this.distinct('user_diet_hobbies', 'user_diet', DIET_DEFAULTS, (v) => DIET_LABELS[v.toLowerCase()] || v)),
    }).pipe(
      map((m) => {
        const out = { ...m, failed: [...failed] };
        // don't keep a partly failed result for the whole session
        if (failed.length) this.masters$ = undefined;
        return out;
      }),
      shareReplay(1)
    );
    return this.masters$;
  }

  /** Sub-castes of a caste (sub_cast.cast_name). null = could not be loaded. */
  subcastesOf(caste: string): Observable<PbOpt[] | null> {
    if (!caste) return of([]);
    if (!this.subcastes.has(caste)) {
      this.subcastes.set(
        caste,
        this.table('sub_cast', { cast_name: caste }, 'sub_cast_name').pipe(
          catchError(() => { this.subcastes.delete(caste); return of(null); }),
          shareReplay(1)
        )
      );
    }
    return this.subcastes.get(caste)!;
  }

  /** The searching member's gender, used to search the opposite one. null = not known. */
  memberGender(profileId: string): Observable<string | null> {
    if (!SAFE_ID.test(profileId || '')) return of(null);
    return this.api.fetchdata('user_info', { projection: ['user_gender'], whereConditions: { user_id: profileId } }).pipe(
      map((res: any) => {
        const g = String((res?.success && res.data?.[0]?.user_gender) || '').toLowerCase();
        return g === 'male' ? 'Male' : g === 'female' ? 'Female' : null;
      }),
      catchError(() => of(null))
    );
  }

  /** One page of results plus the total count. Errors are passed on to the caller. */
  search(f: AdvancedSearchFilters, allowed: AdvancedSearchAllowed, page: number, profileId: string | null): Observable<AdvancedSearchPage> {
    const where = this.where(f, allowed, profileId);
    const from = `FROM user_info i
      LEFT JOIN user_religion r ON r.user_ID = i.user_id
      LEFT JOIN user_locations l ON l.user_ID = i.user_id
      LEFT JOIN user_physical_details p ON p.user_ID = i.user_id
      LEFT JOIN user_education_occupations e ON e.user_ID = i.user_id
      LEFT JOIN user_horoscope h ON h.user_id = i.user_id
      LEFT JOIN user_diet_hobbies d ON d.user_ID = i.user_id
      WHERE ${where.join(' AND ')}`;
    const offset = Math.max(0, Math.floor(page)) * PAGE_SIZE;
    const rowsQ = `SELECT i.user_id, i.user_gender, i.user_dob, i.user_profile_image, i.user_marital_status,
      i.user_membership_plan_type, i.user_status, i.user_privacy, i.user_mother_toungh,
      r.user_religion, r.user_caste,
      l.user_city, l.user_state, l.user_Permanent_city, l.user_Permanent_state,
      p.user_height, e.user_highest_education, e.user_occupation, e.user_deg
      ${from}
      ORDER BY i.Id DESC
      LIMIT ${PAGE_SIZE} OFFSET ${offset}`;
    const countQ = `SELECT COUNT(DISTINCT i.user_id) AS total ${from}`;

    const run = (q: string) =>
      this.api.fetchDataFormQuery(q, false).pipe(
        map((res: any) => {
          if (!res || res.success === false || !Array.isArray(res.data)) throw new Error('search failed');
          return res.data as any[];
        })
      );

    return forkJoin({ rows: run(rowsQ), count: run(countQ) }).pipe(
      map(({ rows, count }) => {
        const seen = new Set<string>();
        const unique = rows.filter((r) => r?.user_id && !seen.has(r.user_id) && seen.add(r.user_id));
        return { total: Number(count[0]?.total) || 0, rows: unique as PbMemberSummary[] };
      }),
      catchError((e) => throwError(() => e))
    );
  }

  // ------------------------------------------------------------------ query parts

  private where(f: AdvancedSearchFilters, a: AdvancedSearchAllowed, profileId: string | null): string[] {
    const m = a.masters;
    const w: string[] = [
      `i.user_status = 'Approved'`,
      `i.deleted = 1`,
      `i.status = 1`,
      `i.marriage_status = 0`,
    ];

    if (f.gender === 'Male' || f.gender === 'Female') w.push(`i.user_gender = '${f.gender}'`);

    if (profileId && SAFE_ID.test(profileId)) {
      w.push(`i.user_id <> '${profileId}'`);
      w.push(`NOT FIND_IN_SET(i.user_id, COALESCE((SELECT ua.user_block_list FROM user_activities ua WHERE ua.user_id = '${profileId}' LIMIT 1), ''))`);
    }

    // ranges (numbers only)
    const ageMin = this.int(f.ageMin, 18, 70), ageMax = this.int(f.ageMax, 18, 70);
    const age = `TIMESTAMPDIFF(YEAR, STR_TO_DATE(i.user_dob, '%Y-%m-%d'), CURDATE())`;
    if (ageMin !== null) w.push(`${age} >= ${ageMin}`);
    if (ageMax !== null) w.push(`${age} <= ${ageMax}`);

    const hMin = this.int(f.heightMin, 54, 84), hMax = this.int(f.heightMax, 54, 84);
    if (hMin !== null) w.push(`p.user_height >= ${Math.floor(hMin * 2.54)}`);
    // everyone shorter than the next inch
    if (hMax !== null) w.push(`p.user_height <= ${Math.ceil((hMax + 1) * 2.54) - 1}`);

    const incomes = m.incomes.map((o) => o.value);
    const iMin = incomes.includes(f.incomeMin) ? Number(f.incomeMin) : null;
    const iMax = incomes.includes(f.incomeMax) ? Number(f.incomeMax) : null;
    if (iMin !== null && isFinite(iMin)) w.push(`e.user_anual_income >= ${iMin}`);
    if (iMax !== null && isFinite(iMax)) w.push(`e.user_anual_income <= ${iMax}`);

    // single choices (whitelisted, then quoted)
    this.eq(w, 'TRIM(p.user_complextion)', f.complexion, m.complexions);
    this.eq(w, 'TRIM(r.user_religion)', f.religion, m.religions);
    this.eq(w, 'TRIM(r.user_caste)', f.caste, m.castes);
    this.eq(w, 'TRIM(r.user_subcaste)', f.subcaste, a.subcastes);
    this.eq(w, 'TRIM(h.user_zodiacs)', f.rashi, m.zodiacs);
    this.eq(w, 'TRIM(h.user_nakhyatra)', f.nakshatra, m.nakshatras);
    if (f.manglik === 'Yes' || f.manglik === 'No') w.push(`TRIM(h.user_mangalik) = '${f.manglik}'`);

    // location: current or permanent address
    const loc = (cur: string, perm: string, value: string, list: string[]) => {
      if (value && list.includes(value)) {
        const v = this.quote(value);
        w.push(`(TRIM(l.${cur}) = ${v} OR TRIM(l.${perm}) = ${v})`);
      }
    };
    loc('user_country', 'user_Permanent_country', f.country, a.countries);
    loc('user_state', 'user_Permanent_state', f.state, a.states);
    loc('user_city', 'user_Permanent_city', f.city, a.cities);

    // multi choices
    this.inList(w, 'TRIM(i.user_marital_status)', f.marital, m.marital);
    this.inList(w, 'TRIM(e.user_highest_education)', f.education, m.education);
    this.inList(w, 'TRIM(e.user_occupation)', f.occupation, m.occupations);
    this.inList(w, 'TRIM(d.user_diet)', f.diet, m.diets);

    if (f.photoOnly) {
      w.push(`i.user_profile_image IS NOT NULL AND TRIM(i.user_profile_image) <> '' AND i.user_profile_image <> 'no_profile_picture_found.jpg'`);
    }
    return w;
  }

  private eq(w: string[], col: string, value: string, opts: PbOpt[]) {
    if (value && opts.some((o) => o.value === value)) w.push(`${col} = ${this.quote(value)}`);
  }

  private inList(w: string[], col: string, values: string[], opts: PbOpt[]) {
    const ok = (values || []).filter((v) => opts.some((o) => o.value === v));
    if (ok.length) w.push(`${col} IN (${ok.map((v) => this.quote(v)).join(', ')})`);
  }

  private int(v: string, min: number, max: number): number | null {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  }

  /** MySQL string literal: backslashes and quotes escaped, control characters dropped. */
  private quote(v: string): string {
    const clean = String(v).replace(/[\u0000-\u001f]/g, '').slice(0, 120);
    return `'${clean.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
  }

  // ------------------------------------------------------------------ master lists

  private table(t: string, where: Record<string, any>, key: string, label?: (r: any) => string): Observable<PbOpt[]> {
    const req = Object.keys(where).length ? { projection: ['*'], whereConditions: where } : { projection: ['*'] };
    return this.api.fetchdata(t, req, 0, 1000).pipe(
      map((res: any) => {
        if (!res?.success || !Array.isArray(res.data)) {
          // fetch reports "no rows" as success:false with an empty list; treat that as empty, not failed
          if (res && Array.isArray(res.data) && !res.data.length) return [];
          throw new Error(t + ' failed');
        }
        const out: PbOpt[] = [];
        const seen = new Set<string>();
        for (const r of res.data) {
          if (!r || (r.status !== undefined && r.status !== null && r.status != 1 && r.status !== true)) continue;
          const v = String(r[key] ?? '').trim();
          if (!v || seen.has(v.toLowerCase())) continue;
          seen.add(v.toLowerCase());
          out.push({ value: v, label: label ? label(r) : v });
        }
        return out.sort((x, y) => x.label.localeCompare(y.label));
      })
    );
  }

  private incomes(): Observable<PbOpt[]> {
    return this.api.fetchdata('annual_income', { projection: ['*'], whereConditions: { status: 1 } }, 0, 500).pipe(
      map((res: any) => {
        if (!res?.success || !Array.isArray(res.data)) throw new Error('income failed');
        // the shared low-to-high income list (shared/occupation-rules.ts), as search options
        return incomeOptions(res.data)
          .filter((o) => Number.isFinite(o.amount))
          .map((o) => ({ value: o.value, label: o.name }));
      })
    );
  }

  /** Values that are actually stored in a profile column, merged with the form's defaults. */
  private distinct(table: string, col: string, defaults: string[], label?: (v: string) => string): Observable<PbOpt[]> {
    const q = `SELECT DISTINCT TRIM(${col}) AS v FROM ${table} WHERE ${col} IS NOT NULL AND TRIM(${col}) <> '' LIMIT 100`;
    return this.api.fetchDataFormQuery(q, true, 30 * 60 * 1000).pipe(
      map((res: any) => {
        if (!res || res.success === false || !Array.isArray(res.data)) throw new Error(col + ' failed');
        return res.data.map((r: any) => String(r?.v ?? '').trim());
      }),
      catchError(() => of([] as string[])), // the defaults are still useful
      map((stored: string[]) => {
        const seen = new Set<string>();
        const out: PbOpt[] = [];
        for (const v of [...defaults, ...stored]) {
          if (!v || /^(na|null|undefined)$/i.test(v) || seen.has(v.toLowerCase())) continue;
          seen.add(v.toLowerCase());
          out.push({ value: v, label: label ? label(v) : v });
        }
        return out;
      })
    );
  }
}
