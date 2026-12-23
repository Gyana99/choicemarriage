import { Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';
import { catchError, map, shareReplay } from 'rxjs/operators';
import { ApiParameterScript } from 'src/app/script/api-parameter';

/**
 * Country → State → City lists from the existing `country` / `state` / `city` master tables.
 *
 * Members' locations are stored as NAMES (user_locations.user_country = 'India', user_state = 'Odisha',
 * user_city = 'Bhubaneswar'), and the tables are linked by name (state.country_name, city.state_name),
 * so every list here is a sorted list of names. Reads go through ApiParameterScript.fetchdata, which
 * already caches these master tables; each list is also kept in memory for the session, so revisiting
 * a country or state never re-requests it.
 */
@Injectable({ providedIn: 'root' })
export class LocationService {
  private countries$?: Observable<string[]>;
  private states = new Map<string, Observable<string[]>>();
  private cities = new Map<string, Observable<string[]>>();

  constructor(private api: ApiParameterScript) {}

  countries(): Observable<string[]> {
    return (this.countries$ ??= this.load('country', { status: 1 }, 'name', 500));
  }

  /** States of a country (empty list when the country has no state-level data). */
  statesOf(country: string): Observable<string[]> {
    if (!country) return of([]);
    if (!this.states.has(country)) {
      this.states.set(country, this.load('state', { country_name: country, status: 1 }, 'name', 1000));
    }
    return this.states.get(country)!;
  }

  /** Cities of a state. */
  citiesOf(state: string): Observable<string[]> {
    if (!state) return of([]);
    if (!this.cities.has(state)) {
      this.cities.set(state, this.load('city', { state_name: state }, 'city_name', 3000));
    }
    return this.cities.get(state)!;
  }

  /** "Bhubaneswar, Odisha, India" — skips empty / null / "undefined" parts, never doubles commas. */
  static format(...parts: any[]): string {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of parts) {
      const t = p === null || p === undefined ? '' : String(p).trim();
      if (!t || /^(na|null|undefined|nan|-)$/i.test(t)) continue;
      const k = t.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(t);
    }
    return out.join(', ');
  }

  private load(table: string, where: Record<string, any>, key: string, limit: number): Observable<string[]> {
    return this.api.fetchdata(table, { projection: ['*'], whereConditions: where }, 0, limit).pipe(
      map((res: any) => {
        if (!res?.success || !Array.isArray(res.data)) throw new Error('location list failed');
        const names = res.data
          .filter((r: any) => r && (r.status === undefined || r.status == 1 || r.status === true))
          .map((r: any) => String(r[key] ?? '').trim())
          .filter(Boolean);
        return Array.from(new Set<string>(names)).sort((a, b) => a.localeCompare(b));
      }),
      // a failed request is not cached: the next call retries
      catchError(() => {
        if (table === 'country') this.countries$ = undefined;
        else (table === 'state' ? this.states : this.cities).delete(String(Object.values(where)[0]));
        return of(null as any);
      }),
      shareReplay(1)
    );
  }
}
