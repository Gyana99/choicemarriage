import { Injectable, Injector } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { BehaviorSubject, Observable, firstValueFrom, of } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import Swal from 'sweetalert2';
import { AppService } from './app.service';

/** Package-limited activities (the server decides; unrestricted ones never show a prompt). */
export type MembershipActivity =
  | 'profile_view' | 'photo_view' | 'contact_view' | 'horoscope_view' | 'kundali_request' | 'chat' | 'send_message'
  | 'like' | 'shortlist' | 'search' | 'premium_matches' | 'recommended_matches';

export interface MembershipUsage {
  included: boolean;
  unlimited: boolean;
  allocated: number | null;
  used: number | null;
  remaining: number | null;
  state: 'available' | 'low' | 'exhausted' | 'unlimited' | 'not_included';
}

export interface MembershipInfo {
  status: 'active' | 'expired' | 'none';
  planId?: string;
  name: string | null;
  type: string | null;
  free: boolean;
  amount?: number | null;
  currency?: string | null;
  validityDays?: number | null;
  activatedAt?: string | null;
  expiresAt?: string | null;
  daysLeft?: number;
}

/** Answer of every /membership/* call (and the upgrade fields of /viewMemberContact, /requestKundali). */
export interface MembershipResult {
  status: boolean;
  success: boolean;
  code: string;
  message: string;
  activity?: MembershipActivity;
  usage?: MembershipUsage | null;
  membership?: MembershipInfo | null;
  upgrade?: boolean;
  title?: string;
  [key: string]: any;
}

export interface MembershipActivitySummary extends MembershipUsage {
  key: string;
  label: string;
  description: string;
  icon: string;
  passive: boolean;
}

export interface MembershipSummary {
  status: boolean;
  membership: MembershipInfo;
  activities: MembershipActivitySummary[];
  unrestricted: { key: string; label: string }[];
  history: { id: number; name: string; type: string; activatedAt: string; expiresAt: string; current: boolean }[];
  upgradeUrl: string;
}

const UPGRADE_URL = '/subscription/plan';
const DENIALS = ['NO_ACTIVE_PLAN', 'PLAN_EXPIRED', 'NOT_INCLUDED', 'LIMIT_EXHAUSTED'];

/** Icon of each activity in the prompt (same icons as My Plan). */
const ICONS: Record<string, string> = {
  profile_view: 'fa-regular fa-eye',
  photo_view: 'fa-regular fa-image',
  contact_view: 'fa-solid fa-address-book',
  horoscope_view: 'fa-solid fa-moon',
  kundali_request: 'fa-solid fa-scroll',
  chat: 'fa-regular fa-comments',
  send_message: 'fa-regular fa-paper-plane',
};

const esc = (v: any) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/**
 * One place for membership packages on the site:
 *  - calls the server endpoints that check the plan, deduct once and record the activity;
 *  - shows the upgrade prompt when a limit is reached or the plan expired (never for unrestricted activities);
 *  - keeps the latest My Plan data (`summary$`) and refreshes it after every counted activity.
 */
@Injectable({ providedIn: 'root' })
export class MembershipService {
  readonly summary$ = new BehaviorSubject<MembershipSummary | null>(null);
  private prompting = false;

  // Router is looked up when needed: this service is also used during app start-up (APP_INITIALIZER),
  // where injecting the Router directly would create a dependency cycle.
  constructor(private http: HttpClient, private app: AppService, private injector: Injector) {}

  private get router(): Router {
    return this.injector.get(Router);
  }

  private post<T = MembershipResult>(path: string, body: any = {}): Observable<T> {
    return this.http.post<T>(this.app.getApipath() + path, body);
  }

  // ---------- My Plan ----------

  /** Plan, dates and per-activity allocated / used / remaining (always fresh from the server). */
  status(): Observable<MembershipSummary> {
    return this.post<MembershipSummary>('membership/status').pipe(
      tap((s) => {
        if (s?.status) this.summary$.next(s);
      })
    );
  }

  /** Refresh the cached summary in the background (after an activity, upgrade or renewal). */
  refresh(): void {
    if (!this.app.authStatus?.profile_id) return;
    this.status().pipe(catchError(() => of(null))).subscribe();
  }

  // ---------- activities ----------

  /** Read-only: may I do this (against this member)? Nothing is deducted. */
  check(activity: MembershipActivity, viewid?: string): Observable<MembershipResult> {
    return this.post('membership/check', viewid ? { activity, viewid } : { activity });
  }

  /** Opening a member's profile: profile view (+ photo view) once per member. */
  profileView(viewid: string): Observable<MembershipResult> {
    return this.post('membership/profileView', { viewid }).pipe(tap((r) => this.afterActivity(r)));
  }

  /** Viewing a member's approved Kundali: one horoscope view per member. */
  horoscopeView(viewid: string): Observable<MembershipResult> {
    return this.post('membership/horoscopeView', { viewid }).pipe(tap((r) => this.afterActivity(r)));
  }

  /** Open (or reopen) the chat room with a member; returns connection_id. */
  startChat(viewid: string): Observable<MembershipResult> {
    return this.post('membership/startChat', { viewid }).pipe(tap((r) => this.afterActivity(r)));
  }

  /** Send one chat message (one message from the balance). */
  sendMessage(chat_room_id: string, message_content: string): Observable<MembershipResult> {
    return this.post('membership/sendMessage', { chat_room_id, message_content }).pipe(tap((r) => this.afterActivity(r)));
  }

  /**
   * Check first and show the upgrade prompt when blocked. Resolves true when the action may go on.
   * Unrestricted activities resolve true at once; a failed check (network) resolves true so the
   * server-side check still decides.
   */
  async ensure(activity: MembershipActivity, viewid?: string): Promise<boolean> {
    const r = await firstValueFrom(this.check(activity, viewid).pipe(catchError(() => of(null))), { defaultValue: null });
    if (!r) return true;
    if (this.isBlocked(r)) {
      this.showUpgradePrompt(r);
      return false;
    }
    return true;
  }

  /** True when the answer is a plan denial (limit reached, not included, expired, no plan). */
  isBlocked(r: any): boolean {
    return !!r && (r.upgrade === true || DENIALS.includes(r.code)) && r.code !== 'UNRESTRICTED' && r.status !== true;
  }

  /**
   * The upgrade prompt: names the activity, shows the current package and usage.
   * "Upgrade" opens the plans page; "Maybe Later" closes it and leaves the page as it is.
   * Resolves true when the member chose Upgrade.
   */
  async showUpgradePrompt(r: Partial<MembershipResult>): Promise<boolean> {
    if (!r || r.code === 'UNRESTRICTED' || this.prompting) return false;
    this.prompting = true;
    try {
      const plan = r.membership;
      const u = r.usage;
      const expired = r.code === 'PLAN_EXPIRED';
      const title = r.title || r['prompt']?.title || (expired ? 'Membership Expired' : 'Upgrade Your Plan');
      const icon = expired ? 'fa-solid fa-hourglass-end' : ICONS[r.activity || ''] || 'fa-solid fa-crown';
      const rows: string[] = [];
      if (plan?.name) {
        const state = plan.status === 'expired' ? '<span class="pb-upg__tag pb-upg__tag--red">Expired</span>'
          : plan.status === 'active' ? '<span class="pb-upg__tag">Active</span>' : '';
        rows.push(`<div class="pb-upg__row"><span>Current plan</span><strong>${esc(plan.name)} ${state}</strong></div>`);
      }
      if (plan?.expiresAt && plan.status !== 'none') {
        const d = new Date(String(plan.expiresAt).replace(' ', 'T'));
        if (!isNaN(d.getTime())) {
          rows.push(`<div class="pb-upg__row"><span>${expired ? 'Expired on' : 'Valid till'}</span><strong>${esc(d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))}</strong></div>`);
        }
      }
      if (u && u.included && !u.unlimited && u.allocated !== null) {
        const pct = u.allocated ? Math.min(100, Math.round(((u.used || 0) / u.allocated) * 100)) : 100;
        rows.push(
          `<div class="pb-upg__row"><span>Used</span><strong>${esc(u.used)} of ${esc(u.allocated)} · ${esc(u.remaining)} left</strong></div>` +
          `<div class="pb-upg__bar" aria-hidden="true"><span style="width:${pct}%"></span></div>`
        );
      } else if (u && !u.included) {
        rows.push('<div class="pb-upg__row"><span>In your plan</span><strong>Not included</strong></div>');
      }
      const html =
        `<div class="pb-upg"><span class="pb-upg__icon" aria-hidden="true"><i class="${icon}"></i></span>` +
        `<p class="pb-upg__msg">${esc(r.message || 'Upgrade your plan to continue.')}</p>` +
        (rows.length ? `<div class="pb-upg__box">${rows.join('')}</div>` : '') +
        '</div>';
      const res = await Swal.fire({
        title: esc(title),
        html,
        showCancelButton: true,
        confirmButtonText: expired ? '<i class="fa-solid fa-rotate-right"></i> Renew / Upgrade' : '<i class="fa-solid fa-crown"></i> Upgrade',
        cancelButtonText: 'Maybe Later',
        reverseButtons: false,
        focusConfirm: true,
        customClass: { popup: 'pb-upg-popup' },
      });
      if (res.isConfirmed) {
        this.router.navigateByUrl(UPGRADE_URL);
        return true;
      }
      return false;
    } finally {
      this.prompting = false;
    }
  }

  /** After a counted activity: refresh My Plan numbers; on a denial show the prompt. */
  private afterActivity(r: MembershipResult) {
    if (r?.status && (r as any).code === 'OK') this.refresh();
  }
}
