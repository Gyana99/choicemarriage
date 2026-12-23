import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { Router } from '@angular/router';
import { RecentRow } from '../dashboard.models';
import { DashboardService } from '../dashboard.service';

/** Member rows with photo (or the default avatar), id, details, date and a status badge. */
@Component({
  selector: 'pb-recent-list',
  templateUrl: './recent-list.component.html',
  styleUrls: ['./recent-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecentListComponent implements OnChanges {
  @Input() rows: RecentRow[] | null = [];
  /** 'grid' fills the width with columns; 'stack' is one column */
  @Input() layout: 'grid' | 'stack' = 'grid';
  @Input() emptyText = 'Nothing here yet';
  /** dates that hold only a day (marriage date, plan end) show no time */
  @Input() showTime = false;

  items: (RecentRow & { src: string })[] = [];
  canOpenMember = false;

  constructor(private router: Router, public ds: DashboardService) {}

  ngOnChanges(): void {
    this.canOpenMember = this.ds.canOpen('/user');
    this.items = this.ds.isoDates(this.rows || []).map((r: RecentRow) => ({ ...r, src: this.ds.photo(r.photo) }));
  }

  open(r: RecentRow): void {
    if (r.id && this.canOpenMember && /^[A-Za-z0-9@_-]+$/.test(r.id)) this.router.navigate(['/user', r.id]);
  }

  fallback(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (img && !img.src.endsWith(this.ds.defaultAvatar)) img.src = this.ds.defaultAvatar;
  }

  statusClass(status: string | undefined): string {
    const s = (status || '').toLowerCase();
    if (s === 'approved' || s === 'online' || s === 'published') return 'ok';
    if (s === 'pending') return 'warn';
    if (s === 'rejected' || s === 'expiring') return 'bad';
    return 'muted';
  }

  trackBy = (i: number) => i;
}
