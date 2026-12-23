import { Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { ApiParameterScript } from 'src/app/script/api-parameter';

/** Card-level public profile facts (the same kind of data Search Match cards show). */
export interface PbMemberSummary {
  user_id: string;
  user_gender?: string;
  user_dob?: string;
  user_profile_image?: string;
  user_marital_status?: string;
  user_membership_plan_type?: string;
  /** bit(1) — may arrive as 1/0, "1"/"0", true/false or "\u0001"/"\u0000". */
  user_membership_plan_active?: any;
  user_status?: string;
  user_religion?: string;
  user_caste?: string;
  user_city?: string;
  user_state?: string;
  user_Permanent_city?: string;
  user_Permanent_state?: string;
  user_height?: number | string;
  user_highest_education?: string;
  user_occupation?: string;
  user_deg?: string;
}

/** Profile IDs look like "CMB2D3I8722" (some contain "@"); anything else is dropped, never interpolated. */
const SAFE_ID = /^[A-Za-z0-9@._-]{1,60}$/;

/**
 * One read-only query for all cards on a page (instead of one request per card).
 * Explicit columns only: no login/auth columns, no phone numbers or e-mail addresses.
 */
@Injectable({ providedIn: 'root' })
export class MemberSummaryService {
  constructor(private api: ApiParameterScript) {}

  fetch(ids: string[]): Observable<Record<string, PbMemberSummary>> {
    const safe = Array.from(new Set(ids.filter((id) => typeof id === 'string' && SAFE_ID.test(id))));
    if (!safe.length) return of({});
    const list = safe.map((id) => `'${id}'`).join(',');
    const query = `SELECT i.user_id, i.user_gender, i.user_dob, i.user_profile_image, i.user_marital_status,
      i.user_membership_plan_type, i.user_status,
      r.user_religion, r.user_caste,
      l.user_city, l.user_state, l.user_Permanent_city, l.user_Permanent_state,
      p.user_height,
      e.user_highest_education, e.user_occupation, e.user_deg
      FROM user_info i
      LEFT JOIN user_religion r ON r.user_ID = i.user_id
      LEFT JOIN user_locations l ON l.user_ID = i.user_id
      LEFT JOIN user_physical_details p ON p.user_ID = i.user_id
      LEFT JOIN user_education_occupations e ON e.user_ID = i.user_id
      WHERE i.user_id IN (${list})`;
    return this.api.fetchDataFormQuery(query).pipe(
      map((res: any) => {
        const out: Record<string, PbMemberSummary> = {};
        for (const row of res?.data || []) if (row?.user_id) out[row.user_id] = row;
        return out;
      }),
      // cards still render (ID, photo, activity) if the details can't be loaded
      catchError(() => of({}))
    );
  }
}
