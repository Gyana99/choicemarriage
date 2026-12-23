import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { PlanSpec } from './membership-theme';

/** Specification rows (same order on every page). Colour comes from the parent's --plan variables. */
@Component({
  selector: 'pb-plan-specs',
  template: `
    <ul class="pb-specs">
      <li *ngFor="let s of specs; trackBy: trackByKey" class="pb-specs__row" [ngClass]="'is-' + s.state">
        <span class="pb-specs__icon" aria-hidden="true"><i [class]="s.icon"></i></span>
        <span class="pb-specs__label">{{ s.label }}</span>
        <span class="pb-specs__value">
          <i *ngIf="s.state === 'available'" class="fa-solid fa-circle-check" aria-hidden="true"></i>
          <i *ngIf="s.state === 'unavailable'" class="fa-solid fa-minus" aria-hidden="true"></i>
          <span>{{ s.value }}</span>
        </span>
      </li>
    </ul>
  `,
  styles: [`
    :host { display: block; }
    .pb-specs { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
    .pb-specs__row {
      display: grid; grid-template-columns: 30px minmax(0, 1fr) auto; align-items: center; gap: 10px;
      min-height: 40px; padding: 4px 6px; border-radius: 10px;
    }
    .pb-specs__row:nth-child(odd) { background: rgba(255, 255, 255, 0.55); }
    .pb-specs__icon {
      display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%;
      background: var(--plan-soft, #f1f1f1); color: var(--plan-ink, #424747); font-size: 0.8rem;
    }
    .pb-specs__label { min-width: 0; font-size: 0.86rem; color: var(--text-secondary); line-height: 1.25; }
    .pb-specs__value {
      display: inline-flex; align-items: center; gap: 6px; font-size: 0.88rem; font-weight: 700;
      color: var(--plan-ink, #424747); text-align: right; white-space: nowrap;
    }
    .pb-specs__value .fa-circle-check { color: var(--success); font-size: 0.8rem; }
    .is-unavailable .pb-specs__value { color: #8a8f8f; font-weight: 600; }
    .is-unavailable .pb-specs__icon { filter: grayscale(1); opacity: 0.6; }
    .is-unknown .pb-specs__value { color: #8a8f8f; font-weight: 500; font-style: italic; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbPlanSpecsComponent {
  @Input() specs: PlanSpec[] = [];
  trackByKey(_i: number, s: PlanSpec) {
    return s.key;
  }
}
