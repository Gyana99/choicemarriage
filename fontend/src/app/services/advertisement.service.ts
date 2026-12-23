import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { environment } from 'src/environments/environment';

/** Positions configured in the admin panel (advertisement.type). */
export const AD_POSITION = {
  /** Home page, slider above "How it works" (admin: "Top on Success story") */
  HOME_TOP: 1,
  /** Home page, slider above the footer (admin: "Top on Footer") */
  HOME_BOTTOM: 2,
  /** Member area, Find Matches page (admin: "After Login") */
  AFTER_LOGIN: 3,
} as const;

export interface Advertisement {
  id: number;
  type: number;
  title: string;
  image: string;
  /** absolute image URL built from environment.filePath */
  imageUrl: string;
  redirect_url: string;
  /** true when redirect_url points to another site (open in a new tab) */
  external: boolean;
  sort_order: number;
}

/**
 * Active banners from GET /advertisements. The API already filters on status, start and
 * expiry date and on the visitor's cities (global ads always match), and returns only the
 * public fields, sorted by display order.
 */
@Injectable({ providedIn: 'root' })
export class AdvertisementService {
  readonly imageBase = environment.filePath + 'Advertisement/banner/';

  constructor(private http: HttpClient, private router: Router) {}

  /**
   * @param types   positions wanted
   * @param cities  visitor's nearest city names (optional)
   * @returns ads grouped by position; never errors (an empty list hides the section)
   */
  getActive(types: number[], cities: string[] = []): Observable<{ [type: number]: Advertisement[] }> {
    let params = new HttpParams().set('type', types.join(','));
    const names = (cities || []).filter((c) => typeof c === 'string' && c.trim()).slice(0, 10);
    if (names.length) params = params.set('cities', names.join(','));
    return this.http.get<any>(environment.baseApiURL + 'advertisements', { params }).pipe(
      map((res) => {
        const grouped: { [type: number]: Advertisement[] } = {};
        for (const t of types) grouped[t] = [];
        const rows: any[] = res?.success && Array.isArray(res.data) ? res.data : [];
        for (const r of rows) {
          if (!r?.image || !grouped[r.type]) continue;
          const url = String(r.redirect_url || '');
          grouped[r.type].push({
            id: r.id,
            type: r.type,
            title: r.title || '',
            image: r.image,
            imageUrl: this.imageBase + encodeURIComponent(r.image),
            redirect_url: url,
            external: /^https?:\/\//i.test(url) && !url.startsWith(location.origin + '/'),
            sort_order: r.sort_order || 0,
          });
        }
        return grouped;
      }),
      catchError(() => {
        const empty: { [type: number]: Advertisement[] } = {};
        for (const t of types) empty[t] = [];
        return of(empty);
      })
    );
  }

  /** Site-relative path for routerLink when the redirect URL points inside this site. */
  internalPath(ad: Advertisement): string | null {
    const url = ad.redirect_url;
    if (!url || ad.external) return null;
    if (url.startsWith('/')) return url;
    try {
      const u = new URL(url);
      return u.pathname + u.search + u.hash;
    } catch {
      return null;
    }
  }

  /** Click handler for an internal banner link: navigate inside the SPA (keeps ctrl/middle-click working). */
  openInternal(event: MouseEvent, ad: Advertisement): void {
    const path = this.internalPath(ad);
    if (!path || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    this.router.navigateByUrl(path);
  }
}
