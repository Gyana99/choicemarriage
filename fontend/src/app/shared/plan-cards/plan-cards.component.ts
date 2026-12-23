import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/**
 * Raised membership pricing cards. Pure presentational component:
 * receives plans exactly as returned by ApiService.getAllData().
 */
@Component({
  selector: 'app-plan-cards',
  templateUrl: './plan-cards.component.html',
  styleUrls: ['./plan-cards.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanCardsComponent {
  @Input() plans: any[] = [];
  /** Max cards to show (0 = all). */
  @Input() limit = 0;

  get visiblePlans(): any[] {
    const list = Array.isArray(this.plans) ? this.plans : [];
    return this.limit > 0 ? list.slice(0, this.limit) : list;
  }

  /** Highlight the most expensive paid plan as "recommended". */
  get featuredId(): any {
    const paid = this.visiblePlans.filter((p) => Number(p?.membership_plan_amount) > 0);
    if (!paid.length) return null;
    return paid.reduce((a, b) => (Number(b.membership_plan_amount) > Number(a.membership_plan_amount) ? b : a))
      .membership_plan_id;
  }

  isFree(plan: any): boolean {
    return Number(plan?.membership_plan_amount) === 0;
  }

  trackById(_: number, plan: any) {
    return plan?.membership_plan_id;
  }
}
