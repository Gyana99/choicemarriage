import { environment } from 'src/environments/environment';

/**
 * Central logging. Use instead of console.* so nothing sensitive reaches the console:
 * - development: the message plus the full error, for debugging;
 * - production: the message plus only a short summary (HTTP status / error message),
 *   never request or response bodies, headers, tokens or user data.
 * `warn` is for development diagnostics only and is silent in production.
 */
export const pbLogger = {
  error(message: string, err?: unknown): void {
    if (environment.production) console.error(`[site] ${message}`, summarize(err));
    else console.error(`[site] ${message}`, err ?? '');
  },
  warn(message: string, detail?: unknown): void {
    if (!environment.production) console.warn(`[site] ${message}`, detail ?? '');
  },
};

/** "HTTP 500" / "TypeError: x is undefined" — no payloads. */
export function summarize(err: unknown): string {
  if (err === null || err === undefined) return '';
  const e: any = err;
  if (typeof e.status === 'number') return `HTTP ${e.status}${e.statusText ? ' ' + e.statusText : ''}`;
  if (e instanceof Error) return `${e.name}: ${e.message}`.slice(0, 300);
  if (typeof e === 'string') return e.slice(0, 300);
  return typeof e;
}
