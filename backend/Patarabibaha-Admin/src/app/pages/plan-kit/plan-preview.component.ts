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
 * The membership card as the website shows it (Patarabibaha pb-plan-card): same theme, name,
 * price after discount and benefit list, from the plan values given (the saved plan or the form).
 */
@Component({
  selector: 'pb-plan-preview',
  templateUrl: './plan-preview.component.html',
  styleUrls: ['./plan-preview.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanPreviewComponent implements OnChanges {
  @Input() plan: any;
  @Input() theme: MembershipTheme | null = null;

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
    this.specs = planSpecs(this.plan).filter((s) => s.key !== 'validity');
  }

  trackKey(_: number, s: PlanSpec): string {
    return s.key;
  }
}
