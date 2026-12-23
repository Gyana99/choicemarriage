import { Injectable } from '@angular/core';
import { Observable, of, race, Subject, timer } from 'rxjs';
import { catchError, map, shareReplay, take, tap } from 'rxjs/operators';
import { AppService } from './app.service';
import { ApiService } from './api.service';
import { pbLogger } from './logger';
import { essentialRequest } from './page-loading.service';
import { BrandingService } from './branding.service';

/** Longest the app start waits for settings on a first visit; after that it starts anyway and the
 *  page preloader keeps waiting for them (then offers Retry), so the start never hangs. */
const FIRST_VISIT_WAIT_MS = 8000;

@Injectable({
  providedIn: 'root',
})
export class AppInitializationServiceService {
  /** Emits each time fresh settings have been stored (pages that read them once can re-read). */
  readonly settingsUpdated = new Subject<any>();

  constructor(private app: AppService, private api: ApiService, private branding: BrandingService) {}

  /**
   * APP_INITIALIZER. Settings (logo, contact numbers, home page content) used to be fetched before
   * anything could render, on every visit once the 60 s cache had expired, and with no time limit.
   * Now: with a stored copy the app starts at once and the settings refresh in the background; only a
   * first visit (nothing stored) waits for them, for at most FIRST_VISIT_WAIT_MS.
   */
  getAppConfiguration(): Observable<unknown> {
    const stored = !!this.app.appConfig;
    // Not essential when a stored copy can be shown; essential (preloader / Retry) on a first visit.
    const request = this.loadSettings(!stored).pipe(shareReplay({ bufferSize: 1, refCount: false }));
    request.subscribe({ error: () => {} }); // runs to the end even if the start stops waiting
    if (stored) return of(true);
    return race(
      request.pipe(map(() => true), catchError(() => of(false))),
      timer(FIRST_VISIT_WAIT_MS).pipe(map(() => false))
    ).pipe(take(1));
  }

  /** Fetches and stores the settings. `essential`: the page preloader waits for it and offers Retry. */
  loadSettings(essential = false): Observable<any> {
    return this.api
      .dynamicGetApi('setting', { cacheEnable: true, cacheTTL: 60 * 1000 }, essential ? essentialRequest() : undefined)
      .pipe(
        tap({
          next: (config: any) => {
            if (!config) return;
            localStorage.setItem('AppConfig', JSON.stringify(config));
            this.branding.applyConfig(config); // logos, names, title, favicon, SEO tags
            this.settingsUpdated.next(config);
          },
          // Settings are not needed to start: the last stored AppConfig, if any, stays in localStorage
          // and every reader already handles it missing.
          error: (e: any) => pbLogger.error('App settings could not be loaded', e),
        })
      );
  }
}
