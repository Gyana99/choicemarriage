import { Injectable } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { Observable, of, timer } from 'rxjs';
import { mergeMap } from 'rxjs/operators';

/**
 * Downloads lazy route bundles in the background once the first page has settled, so the first
 * visit to Matches / Chat / Login does not wait for its chunk. Skipped on Save-Data and 2G
 * connections, and for routes marked `data: { preload: false }`.
 * Preloading only fetches code: guards still run on navigation, so nothing about access changes.
 */
@Injectable({ providedIn: 'root' })
export class IdlePreloadStrategy implements PreloadingStrategy {
  private queued = 0;

  preload(route: Route, load: () => Observable<any>): Observable<any> {
    if (route.data?.['preload'] === false || !IdlePreloadStrategy.networkAllows()) return of(null);
    // stagger chunks so they never compete with the current page's own requests
    const delay = 2500 + this.queued++ * 400;
    return timer(delay).pipe(mergeMap(() => IdlePreloadStrategy.whenIdle().pipe(mergeMap(() => load()))));
  }

  private static networkAllows(): boolean {
    const c: any = (navigator as any).connection;
    if (!c) return true;
    return !c.saveData && !/(^|-)2g$/.test(c.effectiveType || '');
  }

  private static whenIdle(): Observable<void> {
    return new Observable<void>((sub) => {
      const w: any = window;
      if (typeof w.requestIdleCallback === 'function') {
        const id = w.requestIdleCallback(() => { sub.next(); sub.complete(); }, { timeout: 4000 });
        return () => w.cancelIdleCallback(id);
      }
      const t = setTimeout(() => { sub.next(); sub.complete(); }, 200);
      return () => clearTimeout(t);
    });
  }
}
