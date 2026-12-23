import { Injectable } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { catchError, shareReplay } from 'rxjs/operators';
import { AuthService } from 'src/app/auth/auth.service';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';
import { DashboardView, DateRange } from './dashboard.models';

const CACHE_MS = 60 * 1000;
const DEFAULT_AVATAR = 'assets/images/default-avatar.svg';

/**
 * Loads /dashboardStats for both dashboard pages and holds the helpers they share.
 * The same view and range asked again within a minute (going back and forth between pages,
 * two components asking at once) reuses the answer instead of calling the API again.
 */
@Injectable({ providedIn: 'root' })
export class DashboardService {
  readonly defaultAvatar = DEFAULT_AVATAR;
  private readonly cache = new Map<string, { at: number; data$: Observable<any> }>();

  constructor(private api: ApiService, private app: AppService, private auth: AuthService) {}

  load(view: DashboardView, range: DateRange | null, refresh = false): Observable<any> {
    const body: any = { view, tz: this.tzOffset() };
    if (range && range.from && range.to) {
      body.from = range.from;
      body.to = range.to;
    }
    const key = `${view}|${body.from || ''}|${body.to || ''}`;
    const hit = this.cache.get(key);
    if (!refresh && hit && Date.now() - hit.at < CACHE_MS) return hit.data$;

    const data$ = this.api.dashboardStats(body).pipe(
      catchError((err) => {
        this.cache.delete(key);
        return throwError(() => err);
      }),
      shareReplay({ bufferSize: 1, refCount: false })
    );
    this.cache.set(key, { at: Date.now(), data$ });
    return data$;
  }

  // ------------------------------------------------------------------ account and permissions

  get adminName(): string {
    return (this.app.authStatus as any)?.name || '';
  }

  /** Same rule as AuthGuard: SUPER_ADMIN everywhere, others where Role Management ticked the page. */
  canOpen(route: string | undefined | null): boolean {
    if (!route) return false;
    if ((this.app.authStatus as any)?.role === 'SUPER_ADMIN') return true;
    const granted: string[] = (this.auth.getAppUrlPermission?.['routerLinksPermission'] || []).filter((l: any) => !!l);
    const path = route.split(/[?#]/)[0];
    return granted.some((l) => path === l || path.startsWith(l + '/'));
  }

  // ------------------------------------------------------------------ formatting

  photo(file: string | null | undefined): string {
    if (!file || /no_profile_picture_found/i.test(file)) return DEFAULT_AVATAR;
    return /^https?:\/\//.test(file) ? file : this.app.getFilePath() + 'storage/' + file;
  }

  n(v: any): string {
    return (Number(v) || 0).toLocaleString('en-IN');
  }

  money(v: any): string {
    return '₹' + (Number(v) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  pct(v: any, total: any): string {
    const t = Number(total) || 0;
    if (!t) return '0%';
    return `${Math.round(((Number(v) || 0) / t) * 1000) / 10}%`;
  }

  /** DB timestamps come as UTC 'YYYY-MM-DD HH:mm:ss': make them ISO so every browser parses them. */
  isoDates(rows: any[] | null | undefined): any[] {
    return (rows || []).map((r) =>
      typeof r?.date === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r.date) ? { ...r, date: r.date.replace(' ', 'T') + 'Z' } : r
    );
  }

  /** '2026-12' -> 'Dec 2026', '2026-12-19' -> '19 Dec' */
  bucketLabel(l: string): string {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (/^\d{4}-\d{2}-\d{2}$/.test(l)) return `${Number(l.slice(8))} ${months[Number(l.slice(5, 7)) - 1]}`;
    if (/^\d{4}-\d{2}$/.test(l)) return `${months[Number(l.slice(5, 7)) - 1]} ${l.slice(0, 4)}`;
    return l;
  }

  rangeText(from: string, to: string): string {
    const f = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    return from === to ? f(from) : `${f(from)} – ${f(to)}`;
  }

  isoDay(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private tzOffset(): string {
    const mins = -new Date().getTimezoneOffset();
    const sign = mins < 0 ? '-' : '+';
    const abs = Math.abs(mins);
    return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  }
}
