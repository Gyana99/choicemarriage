import { HttpClient, HttpContext, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import Dexie from 'dexie';
import { asapScheduler, catchError, defer, finalize, from, map, Observable, scheduled, shareReplay, switchMap, tap, throwError } from 'rxjs';
import { AppService } from 'src/app/services/app.service';
/** Cache options for read-only lookups. Never pass these for writes or per-user sensitive data. */
export interface ApiCacheConfig {
  cache_id?: string;
  cacheEnable?: boolean;
  /** How long an entry counts as fresh (served without a request). */
  cacheTTL?: number;
  /**
   * Stale-while-revalidate window (ms) after cacheTTL. Within it the cached copy is served at once
   * and refreshed in the background for the next call. 0 (default) = expired entries wait for the network.
   */
  staleWhileRevalidate?: number;
}

interface CacheEntry { id: string; data: any; timestamp: number }

@Injectable({
  providedIn: 'root'
})
export class ApiService {
  private db: Dexie;
  /** In-memory tier in front of IndexedDB: repeat lookups in the same session skip the IndexedDB read. */
  private memCache = new Map<string, CacheEntry>();
  /** Identical requests already on the wire share one HTTP call. */
  private inflight = new Map<string, Observable<any>>();
  httpHeaders: any;
  constructor(private http: HttpClient, private appservices: AppService) {
    this.db = new Dexie('MyCacheDatabase');
    this.db.version(1).stores({
      postCache: 'id,timestamp',
      getCache:'id,timestamp'  // IndexedDB store with id and timestamp
    })
    var headers = new HttpHeaders()
      // .set("Access-Control-Allow-Origin", "*")
      .set("Content-Type", "application/json")
    this.httpHeaders = headers;

  }


  /**
   * Cache-aware request: memory -> IndexedDB -> network.
   * - fresh (age < ttl): cached copy, no request
   * - stale but inside the staleWhileRevalidate window: cached copy now, background refresh for next time
   * - otherwise: network (deduplicated while in flight), then stored
   * Cached copies are emitted on the microtask queue (same timing class as the old IndexedDB read) and
   * deep-copied, so callers that mutate results cannot corrupt the cache.
   */
  private cachedRequest(store: 'postCache' | 'getCache', key: string, cfg: ApiCacheConfig | undefined, request: () => Observable<any>): Observable<any> {
    const ttl = cfg?.cacheTTL ?? 10 * 60 * 1000;
    const swr = cfg?.staleWhileRevalidate ?? 0;
    const network = (): Observable<any> => {
      let req = this.inflight.get(key);
      if (!req) {
        req = request().pipe(
          tap((response) => {
            const entry: CacheEntry = { id: key, data: response, timestamp: Date.now() };
            this.memCache.set(key, entry);
            this.db.table(store).put(entry).catch(() => {});
          }),
          finalize(() => this.inflight.delete(key)),
          shareReplay({ bufferSize: 1, refCount: false })
        );
        this.inflight.set(key, req);
      }
      // each caller gets its own copy: the response object is shared with the cache and other callers
      return req.pipe(map((r) => ApiService.clone(r)));
    };
    const serve = (entry: CacheEntry | undefined): Observable<any> => {
      if (!entry) return network();
      const age = Date.now() - entry.timestamp;
      if (age < ttl) return this.fromCache(entry.data);
      if (age < ttl + swr) {
        network().subscribe({ error: () => {} });
        return this.fromCache(entry.data);
      }
      return network();
    };
    return defer(() => {
      const hit = this.memCache.get(key);
      if (hit) return serve(hit);
      return from(this.db.table(store).get(key).catch(() => undefined)).pipe(
        switchMap((entry: CacheEntry | undefined) => {
          if (entry && !this.memCache.has(key)) this.memCache.set(key, entry);
          return serve(this.memCache.get(key) ?? entry);
        })
      );
    }).pipe(catchError(this.handleError));
  }

  private fromCache(data: any): Observable<any> {
    return scheduled([ApiService.clone(data)], asapScheduler);
  }

  private static clone<T>(data: T): T {
    return data !== null && typeof data === 'object' ? JSON.parse(JSON.stringify(data)) : data;
  }

  /** Drop every cached lookup (memory + IndexedDB). */
  public clearCache(): void {
    this.memCache.clear();
    this.db.table('postCache').clear().catch(() => {});
    this.db.table('getCache').clear().catch(() => {});
  }

  /** `context`: optional request context, e.g. essentialRequest() so the page preloader waits for it. */
  public dynamicGetApi(apiPath: any, cacheConfig?: ApiCacheConfig, context?: HttpContext): Observable<any> {
    if (cacheConfig?.cacheEnable) {
      const cacheKey = `${this.appservices.getApipath()}${apiPath}`;
      return this.cachedRequest('getCache', cacheKey, cacheConfig, () =>
        this.http.get(this.appservices.getApipath() + apiPath, { context }).pipe(catchError(this.handleError))
      );
    }
    // Directly make HTTP request if caching is not enabled
    return this.http.get(this.appservices.getApipath() + apiPath, { context });
  }

  public getdata(apiData: any, cacheConfig?: ApiCacheConfig): Observable<any> {
    const send = () => this.http.post<any>(this.appservices.getApipath() + 'fetch', apiData, { headers: this.httpHeaders }).pipe(
      catchError(this.handleError)
    );
    if (cacheConfig?.cacheEnable) {
      return this.cachedRequest('postCache', `post-cache-${cacheConfig.cache_id}`, cacheConfig, send);
    }
    return send();
  }

  private handleError(error: any) {
    let errorMessage = 'An unknown error occurred!';
    if (error.error instanceof ErrorEvent) {
      // Client-side or network error
      errorMessage = `Error: ${error.error.message}`;
    } else {
      // Backend error
      errorMessage = `Error Code: ${error.status}\nMessage: ${error.message}`;
    }
    return throwError(() => new Error(errorMessage));
  }
  public unsecuredFatchquary(apiData: any, cacheConfig?: ApiCacheConfig) {
    const send = () => this.http.post<any>(this.appservices.getApipath() + 'unsecuredFatchquary', apiData, { headers: this.httpHeaders }).pipe(
      catchError(this.handleError)
    );
    if (cacheConfig?.cacheEnable) {
      return this.cachedRequest('postCache', `post-cache-${cacheConfig.cache_id}`, cacheConfig, send);
    }
    return send();
  }

  public update(apiData: any) {
    return this.http.post(this.appservices.getApipath() + 'update', apiData, { headers: this.httpHeaders })

  }

  public save(apiData: any) {
    return this.http.post(this.appservices.getApipath() + 'save', apiData, { headers: this.httpHeaders })
  }

  public delete(apiData: any) {
    const options = {
      body: apiData  // Data to be sent in the body of the request
    };
    return this.http.delete(this.appservices.getApipath() + 'delete', options)
  }






  public fetchDataQueryApi(query: any, cacheConfig?: ApiCacheConfig): Observable<any> {
    const send = () => this.http.post<any>(this.appservices.getApipath() + 'getDataFormQuery', query, { headers: this.httpHeaders }).pipe(
      catchError(this.handleError)
    );
    if (cacheConfig?.cacheEnable) {
      return this.cachedRequest('postCache', `post-cache-${cacheConfig.cache_id}`, cacheConfig, send);
    }
    return send();
  }

  public deleteImage(apiData: any) {
    return this.http.post(this.appservices.getApipath() + `shop/delete_image.php`, apiData)
  }
  public socialMediaLink(apiData: any) {
    return this.http.post(this.appservices.getApipath() + `socialMediaLink`, apiData)
  }

  public getSocialMediaLink() {
    return this.http.get(this.appservices.getApipath() + `getsocialMediaLink`)
  }

  public insertCountry(param: any) {
    return this.http.post(this.appservices.getApipath() + `country`, param)
  }
  public state(param: any) {
    return this.http.post(this.appservices.getApipath() + `state`, param)
  }


  public getprofile(param: any) {
    return this.http.post(this.appservices.getApipath() + `getprofile`, JSON.stringify(param), { headers: this.httpHeaders })
  }

  public getmatches(param: any, apiname: any = 'matches') {
    return this.http.post(this.appservices.getApipath() + apiname, JSON.stringify(param), { headers: this.httpHeaders }).pipe(
      map((response: any) => {
        // Check if the "data" property exists and is an array
        if (response && response.data && Array.isArray(response.data)) {
          // Modify each user object by adding a timestamp property
          const modifiedData = response.data.map((user: any) => {
            return {
              ...user,
              profileImageUrl: this.appservices.getFilePath() + user.user_profile_image,
              profile_full_name: user.user_fname + ' ' + user.user_lname
            };
          });

          // Return the modified response object
          return { ...response, data: modifiedData };
        }

        // Return the original response if the structure is not as expected
        return response;
      })
    );
  }
  public successStory(param: any) {
    return this.http.post(this.appservices.getApipath() + 'successStory', param, { headers: this.httpHeaders })
  }
  public getAllData() {
    return this.http.post(this.appservices.getApipath() + 'getAllData', { headers: this.httpHeaders })
  }
  public aboutus(param: any) {
    return this.http.post(this.appservices.getApipath() + 'aboutus', param, { headers: this.httpHeaders })
  }
  public getAllCount(param: any) {
    return this.http.post(this.appservices.getApipath() + 'getAllCount', param, { headers: this.httpHeaders })
  }
  public feedback(param: any) {
    return this.http.post(this.appservices.getApipath() + 'feedback', param, { headers: this.httpHeaders })
  }
  public checkpass(param: any) {
    return this.http.post(this.appservices.getApipath() + 'checkpass', param, { headers: this.httpHeaders })
  }
  public idProofUplode(param: any) {
    return this.http.post(this.appservices.getApipath() + 'idProofUplode', param, { headers: this.httpHeaders })
  }
  public horoscopeUplode(param: any) {
    return this.http.post(this.appservices.getApipath() + 'horoscopeUplode', param, { headers: this.httpHeaders })
  }
  public paymentSlipUplode(param: any) {
    return this.http.post(this.appservices.getApipath() + 'paymentSlipUplode', param, { headers: this.httpHeaders })
  }
  /** Same endpoints and body as the three methods above, but emits HttpEvents so the page can show real progress. */
  public documentUploadWithProgress(endpoint: 'idProofUplode' | 'horoscopeUplode' | 'paymentSlipUplode', param: any) {
    return this.http.post(this.appservices.getApipath() + endpoint, param, {
      headers: this.httpHeaders,
      reportProgress: true,
      observe: 'events',
    })
  }
  public perfactMatch(param: any) {
    return this.http.post(this.appservices.getApipath() + 'Perfect_Match', param, { headers: this.httpHeaders })
  }
  public spotlight(param: any) {
    return this.http.post(this.appservices.getApipath() + 'spotlight', param, { headers: this.httpHeaders })
  }
  public getOnlinedata(param: any) {
    return this.http.post(this.appservices.getApipath() + 'getOnlinedata', param, { headers: this.httpHeaders })
  }
  public RecentlyJoinedMatches(param: any) {
    return this.http.post(this.appservices.getApipath() + 'RecentlyJoinedMatches', param, { headers: this.httpHeaders })
  }

  public byCastpremimusMatches(param: any) {
    return this.http.post(this.appservices.getApipath() + 'byCastpremimusMatches', param, { headers: this.httpHeaders })
  }
  public byCastgetOnlinedata(param: any) {
    return this.http.post(this.appservices.getApipath() + 'byCastgetOnlinedata', param, { headers: this.httpHeaders })
  }
  public byCastgetSpotlightdata(param: any) {
    return this.http.post(this.appservices.getApipath() + 'byCastgetSpotlightdata', param, { headers: this.httpHeaders })
  }
  public byCastRecentlyJoinedMatches(param: any) {
    return this.http.post(this.appservices.getApipath() + 'byCastRecentlyJoinedMatches', param, { headers: this.httpHeaders })
  }
  public byCastmatchesforindivisual(param: any) {
    return this.http.post(this.appservices.getApipath() + 'byCastmatchesforindivisual', param, { headers: this.httpHeaders })
  }

  public byOtherCastpremimusMatches(param: any) {
    return this.http.post(this.appservices.getApipath() + 'byOtherCastpremimusMatches', param, { headers: this.httpHeaders })
  }
  public byOtherCastgetOnlinedata(param: any) {
    return this.http.post(this.appservices.getApipath() + 'byOtherCastgetOnlinedata', param, { headers: this.httpHeaders })
  }
  public byOtherCastgetSpotlightdata(param: any) {
    return this.http.post(this.appservices.getApipath() + 'byOtherCastgetSpotlightdata', param, { headers: this.httpHeaders })
  }
  public byOtherCastRecentlyJoinedMatches(param: any) {
    return this.http.post(this.appservices.getApipath() + 'byOtherCastRecentlyJoinedMatches', param, { headers: this.httpHeaders })
  }
  public byOtherCastmatchesforindivisual(param: any) {
    return this.http.post(this.appservices.getApipath() + 'byOtherCastmatchesforindivisual', param, { headers: this.httpHeaders })
  }
  public suspended(param: any) {
    return this.http.post(this.appservices.getApipath() + 'suspended', param, { headers: this.httpHeaders })
  }
  public getcitynamefromlogitudeandlatitude(param: any) {
    return this.http.post(this.appservices.getApipath() + 'getcitynamefromlogitudeandlatitude', param, { headers: this.httpHeaders })
  }
  public dynaquayunsequary(param: any) {
    return this.http.post(this.appservices.getApipath() + 'dynaquayunsequary', param, { headers: this.httpHeaders })
  }
  public contactViewOveralCalculation(param: any) {
    return this.http.post(this.appservices.getApipath() + 'contactViewOveralCalculation', param, { headers: this.httpHeaders })
  }

}
