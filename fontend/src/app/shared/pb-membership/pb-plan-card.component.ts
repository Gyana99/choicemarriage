import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import {
  MembershipTheme,
  PlanSpec,
  discountPercent,
  inr,
  isFreePlan,
  payableAmount,
  planDescription,
  planName,
  planSpecs,
  themeForSingle,
  themeVars,
} from './membership-theme';

/**
 * One membership plan, in its own colour theme. Used on /subscription/plan (with a call to action)
 * and as the selected-plan summary on the payment page (`summary` mode: no button).
 */
@Component({
  selector: 'pb-plan-card',
  templateUrl: './pb-plan-card.component.html',
  styleUrls: ['./pb-plan-card.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbPlanCardComponent implements OnChanges {
  @Input() plan: any;
  @Input() theme: MembershipTheme | null = null;
  /** The member's active plan. */
  @Input() current = false;
  /** Route for the call to action (omit in summary mode). */
  @Input() link: string | null = null;
  @Input() ctaLabel = 'Buy now';
  @Input() summary = false;

  vars: Record<string, string> = {};
  name = '';
  description = '';
  icon = '';
  free = false;
  discount = 0;
  payable = '';
  original = '';
  validity = '';
  specs: PlanSpec[] = [];

  ngOnChanges(): void {
    const t = this.theme || themeForSingle(this.plan);
    this.vars = themeVars(t);
    this.icon = t.icon;
    this.name = planName(this.plan);
    this.description = planDescription(this.plan);
    this.free = isFreePlan(this.plan);
    this.discount = discountPercent(this.plan);
    this.payable = inr(payableAmount(this.plan));
    this.original = inr(Number(this.plan?.membership_plan_amount) || 0);
    const days = Number(this.plan?.membership_plan_validity_date);
    this.validity = days > 0 ? `${days} ${days === 1 ? 'day' : 'days'}` : '';
    // validity is shown under the price, so it is not repeated in the list
    this.specs = planSpecs(this.plan).filter((s) => s.key !== 'validity');
  }
}
