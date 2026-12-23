import { EMPTY, Observable, Subject, Subscription } from 'rxjs';
import { catchError, finalize, map, switchMap, timeout } from 'rxjs/operators';

export interface ListOption { name: string }

/** How long a list may take before it counts as failed (and Retry is offered). */
const LIST_TIMEOUT = 30 * 1000;

/**
 * Options that depend on a parent value (states of a country, cities of a state).
 *  - switchMap: picking another parent drops the older request, so a slow reply can't overwrite newer options;
 *  - asking again for the parent already shown or loading sends no request;
 *  - `loading` belongs to this list alone (no shared page overlay) and is always reset on success, failure or cancel.
 */
export class DependentList {
  options: ListOption[] = [];
  failed = false;
  loading = false;
  private parent = '';
  private readonly requests = new Subject<{ parent: string; fresh: boolean }>();
  private readonly sub: Subscription;

  constructor(
    fetch: (parent: string, fresh: boolean) => Observable<any>,
    column: string
  ) {
    this.sub = this.requests
      .pipe(
        switchMap(({ parent, fresh }) => {
          if (!parent) return EMPTY;
          this.loading = true;
          return fetch(parent, fresh).pipe(
            timeout(LIST_TIMEOUT),
            map((res: any) => {
              // ApiParameterScript hands errors over as values; `erroe` is the API's "query failed" marker.
              if (!res?.success || res.erroe || !Array.isArray(res.data)) throw new Error('List not loaded');
              return res.data
                .map((row: any) => ({ name: row[column] }))
                .filter((o: ListOption) => !!o.name)
                .sort((a: ListOption, b: ListOption) => a.name.localeCompare(b.name));
            }),
            catchError(() => {
              this.failed = true;
              return EMPTY;
            }),
            finalize(() => (this.loading = false))
          );
        })
      )
      .subscribe((options: ListOption[]) => (this.options = options));
  }

  load(parent: string | null | undefined): void {
    const next = parent || '';
    if (next === this.parent && !this.failed) return;
    this.request(next, false);
  }

  retry(): void {
    if (this.parent) this.request(this.parent, true);
  }

  clear(): void {
    this.load('');
  }

  destroy(): void {
    this.sub.unsubscribe();
  }

  private request(parent: string, fresh: boolean): void {
    this.parent = parent;
    this.options = [];
    this.failed = false;
    this.requests.next({ parent, fresh });
  }
}
