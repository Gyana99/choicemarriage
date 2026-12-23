import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { ApiService } from 'src/app/services/api.service';
import { PlanService } from 'src/app/services/plan.service';
import {
  MembershipTheme,
  SPEC_DEFS,
  assignThemes,
  inr,
  isFreePlan,
  payableAmount,
  planName,
  planSpecs,
  themeVars,
} from 'src/app/shared/pb-membership/membership-theme';

interface CompareRow {
  label: string;
  icon: string;
  cells: { value: string; state: string }[];
}

/** /subscription/plan — active paid plans from getAllData (same request as before). */
@Component({
  selector: 'app-subscription',
  templateUrl: './subscription.component.html',
  styleUrls: ['./subscription.component.scss'],
})
export class SubscriptionComponent implements OnInit, OnDestroy {
  plan: any[] | null = null;
  state: 'loading' | 'error' | 'empty' | 'ready' = 'loading';
  themes: Record<string, MembershipTheme> = {};
  currentPlanId: string | null = null;
  currentPlanName = '';
  currentDaysLeft: number | null = null;

  // comparison table (built once per load)
  compareHeads: { name: string; vars: Record<string, string>; current: boolean }[] = [];
  compareRows: CompareRow[] = [];

  readonly skeletons = [1, 2, 3];
  private sub?: Subscription;

  constructor(private ApiService: ApiService, private planService: PlanService) {}

  ngOnInit(): void {
    this.readCurrentPlan();
    this.getAllData();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  getAllData() {
    this.state = 'loading';
    this.sub?.unsubscribe();
    this.sub = this.ApiService.getAllData().subscribe({
      next: (res: any) => {
        this.plan = res?.success && Array.isArray(res.message) ? res.message : [];
        this.themes = assignThemes(this.plan || []);
        this.buildComparison();
        this.state = this.plan?.length ? 'ready' : 'empty';
      },
      error: () => {
        this.plan = [];
        this.state = 'error';
      },
    });
  }

  ctaFor(p: any): string {
    if (this.isCurrent(p)) return 'Renew plan';
    return isFreePlan(p) ? 'Get started' : 'Buy now';
  }

  isCurrent(p: any): boolean {
    return !!this.currentPlanId && String(p?.membership_plan_id) === String(this.currentPlanId);
  }

  trackById(_i: number, p: any) {
    return p?.membership_plan_id;
  }

  /** Signed-in members: their active plan from the cached plan info (no extra request). */
  private readCurrentPlan() {
    const info: any = this.planService.getPlanInfo;
    if (!info?.success) return;
    this.currentPlanId = info.currect_active_plan_id ?? info.currect_active_plan_information?.membership_plan_id ?? null;
    const cur = info.currect_active_plan_information;
    this.currentPlanName = cur ? planName(cur) : info.plan_type ? String(info.plan_type) : '';
    const d = Number(info.plan_expire_in_days);
    this.currentDaysLeft = isNaN(d) ? null : Math.max(0, d);
  }

  private buildComparison() {
    const plans = this.plan || [];
    this.compareHeads = plans.map((p) => ({ name: planName(p), vars: themeVars(this.themes[p.membership_plan_id]), current: this.isCurrent(p) }));
    const specs = plans.map((p) => planSpecs(p));
    this.compareRows = [
      {
        label: 'Price',
        icon: 'fa-solid fa-indian-rupee-sign',
        cells: plans.map((p) => ({ value: isFreePlan(p) ? 'Free' : inr(payableAmount(p)), state: 'price' })),
      },
      ...SPEC_DEFS.map((d, i) => ({
        label: d.label,
        icon: d.icon,
        cells: specs.map((s) => ({ value: s[i].value, state: s[i].state })),
      })),
    ];
  }
}
