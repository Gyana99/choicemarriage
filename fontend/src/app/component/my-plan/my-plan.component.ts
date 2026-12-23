import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { skip } from 'rxjs/operators';
import { AppService } from 'src/app/services/app.service';
import { MembershipActivitySummary, MembershipService, MembershipSummary } from 'src/app/services/membership.service';
import { MembershipTheme, planName, themeForSingle, themeVars } from 'src/app/shared/pb-membership/membership-theme';

/** One usage card: server numbers plus what the page shows. */
interface UsageCard extends MembershipActivitySummary {
  /** 0–100: share used (full bar for unlimited / not included, so the colour reads at a glance) */
  percent: number;
  /** short status under the numbers */
  note: string;
}

const NOTES: Record<string, string> = {
  available: 'Available',
  low: 'Almost used up',
  exhausted: 'Used up — upgrade to get more',
  unlimited: 'Unlimited',
  not_included: 'Not included in your plan',
};

/**
 * My Plan: the member's current package, validity and usage of every package-limited activity.
 * All numbers come from /membership/status (plan_details = allocated, edited_plan_details = left);
 * the page refreshes itself after counted activities, when the tab is shown again and on demand.
 */
@Component({
  selector: 'app-my-plan',
  templateUrl: './my-plan.component.html',
  styleUrls: ['./my-plan.component.scss'],
})
export class MyPlanComponent implements OnInit, OnDestroy {
  state: 'loading' | 'error' | 'none' | 'ready' = 'loading';
  refreshing = false;

  data: MembershipSummary | null = null;
  theme: MembershipTheme | null = null;
  vars: Record<string, string> = {};
  name = '';
  status: 'active' | 'expired' | 'none' = 'none';
  free = false;
  startDate: Date | null = null;
  endDate: Date | null = null;
  totalDays: number | null = null;
  daysLeft = 0;
  progress: number | null = null;
  /** Renewal is the main action when the plan expired or ends within a week. */
  renewFirst = false;

  usage: UsageCard[] = [];
  received: UsageCard[] = [];
  history: MembershipSummary['history'] = [];

  private subs = new Subscription();

  constructor(private appService: AppService, private membership: MembershipService) {}

  ngOnInit(): void {
    this.load();
    // counted activities elsewhere (contact view, chat...) refresh the shared summary: follow it
    this.subs.add(this.membership.summary$.pipe(skip(1)).subscribe((s) => s && this.apply(s)));
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  /** Back on this tab (e.g. after paying in another tab): show the latest numbers. */
  @HostListener('document:visibilitychange')
  onVisible() {
    if (document.visibilityState === 'visible' && this.state === 'ready') this.load(true);
  }

  load(quiet = false) {
    if (!this.appService.authStatus?.profile_id) {
      this.state = 'none';
      return;
    }
    if (quiet) this.refreshing = true;
    else this.state = 'loading';
    this.membership.status().subscribe({
      next: (s) => {
        this.refreshing = false;
        if (!s?.status) {
          if (!quiet) this.state = 'error';
          return;
        }
        this.apply(s);
      },
      error: () => {
        this.refreshing = false;
        if (!quiet) this.state = 'error';
      },
    });
  }

  trackByKey(_i: number, u: UsageCard) {
    return u.key;
  }

  private apply(s: MembershipSummary) {
    this.data = s;
    const m = s.membership;
    this.status = m.status;
    this.history = (s.history || []).filter((h) => !h.current);
    if (m.status === 'none') {
      this.state = 'none';
      return;
    }
    const planRow = { membership_plan_id: m.planId, membership_plan_type: m.type, membership_plan_name: m.name };
    this.theme = themeForSingle(planRow);
    this.vars = themeVars(this.theme);
    this.name = m.type ? planName(planRow) : m.name || 'Membership';
    this.free = m.free;
    this.computeValidity(m);
    const cards = (s.activities || []).map((a) => this.card(a));
    this.usage = cards.filter((c) => !c.passive);
    this.received = cards.filter((c) => c.passive);
    this.state = 'ready';
  }

  private card(a: MembershipActivitySummary): UsageCard {
    let percent = 100;
    if (!a.unlimited && a.included && a.allocated) percent = Math.min(100, Math.round(((a.used || 0) / a.allocated) * 100));
    // an expired plan keeps its numbers, but nothing can be used until it is renewed
    const state = this.status === 'expired' && a.included ? (a.state === 'not_included' ? a.state : 'exhausted') : a.state;
    const note = this.status === 'expired' && a.included ? 'Plan expired — renew to use' : NOTES[a.state] || '';
    return { ...a, state, percent, note };
  }

  private computeValidity(m: MembershipSummary['membership']) {
    const valid = (v: any) => {
      const d = v ? new Date(String(v).replace(' ', 'T')) : null;
      return d && !isNaN(d.getTime()) ? d : null;
    };
    this.startDate = valid(m.activatedAt);
    this.endDate = valid(m.expiresAt);
    const dayMs = 86400000;
    if (this.startDate && this.endDate && this.endDate > this.startDate) {
      this.totalDays = Math.round((this.endDate.getTime() - this.startDate.getTime()) / dayMs);
    } else {
      this.totalDays = m.validityDays && m.validityDays > 0 ? m.validityDays : null;
    }
    this.daysLeft = m.status === 'active' ? Math.max(0, m.daysLeft || 0) : 0;
    this.progress = this.totalDays ? Math.min(100, Math.max(0, ((this.totalDays - this.daysLeft) / this.totalDays) * 100)) : null;
    this.renewFirst = m.status === 'expired' || (!m.free && this.daysLeft <= 7);
  }
}
