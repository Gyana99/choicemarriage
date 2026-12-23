import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { Router } from '@angular/router';
import { StatCard } from '../dashboard.models';
import { DashboardService } from '../dashboard.service';

/** One KPI tile: icon, value, title, note, growth chip and an optional link to its management page. */
@Component({
  selector: 'pb-stat-card',
  templateUrl: './stat-card.component.html',
  styleUrls: ['./stat-card.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatCardComponent {
  @Input() card!: StatCard;
  /** show the Lifetime / In period chip */
  @Input() showScope = false;

  constructor(private router: Router, public ds: DashboardService) {}

  get link(): string | undefined {
    return this.card?.route && this.ds.canOpen(this.card.route) ? this.card.route : undefined;
  }

  get growthClass(): string {
    const g = this.card?.growth;
    if (g === null) return 'up';
    if (g === undefined || g === 0) return 'flat';
    return g > 0 ? 'up' : 'down';
  }

  get growthText(): string {
    const g = this.card?.growth;
    if (g === null) return 'New';
    if (g === undefined) return '';
    return `${g > 0 ? '+' : ''}${g}%`;
  }

  get scopeText(): string {
    return this.card?.scope === 'lifetime' ? 'Lifetime' : this.card?.scope === 'period' ? 'In period' : 'Members in range';
  }

  open(): void {
    if (this.link) this.router.navigateByUrl(this.link);
  }
}
