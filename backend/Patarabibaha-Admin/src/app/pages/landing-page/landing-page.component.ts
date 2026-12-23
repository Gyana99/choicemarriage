import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { Subject, of } from 'rxjs';
import { catchError, switchMap, takeUntil } from 'rxjs/operators';
import { DashboardAlert, RecentRow, StatCard } from 'src/app/shared/dashboard-kit/dashboard.models';
import { DashboardService } from 'src/app/shared/dashboard-kit/dashboard.service';
import { BrandingService } from 'src/app/services/branding.service';

interface Shortcut {
  label: string;
  hint: string;
  icon: string;
  tone: string;
  route: string;
}

/**
 * Landing page: welcome, business summary, alerts, shortcuts and recent activity.
 * Every figure is lifetime (or "last 30 days" where it says so); the date-filtered analytics live on /dashboard.
 */
@Component({
  selector: 'app-landing-page',
  templateUrl: './landing-page.component.html',
  styleUrls: ['./landing-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LandingPageComponent implements OnInit, OnDestroy {
  /** Existing management pages; each shows only when the admin's role can open it. */
  private readonly allShortcuts: Shortcut[] = [
    { label: 'Members', hint: 'Member management', icon: 'fa-users', tone: 'brand', route: '/alluserdata' },
    { label: 'Profile Approval', hint: 'Review new profiles', icon: 'fa-user-check', tone: 'amber', route: '/approve/userapprove-page' },
    { label: 'Memberships', hint: 'Plans and pricing', icon: 'fa-crown', tone: 'gold', route: '/viweplan-page' },
    { label: 'Payments', hint: 'Approve payment slips', icon: 'fa-receipt', tone: 'emerald', route: '/approve/salapprovel-page' },
    { label: 'Documents', hint: 'Verify ID proofs', icon: 'fa-file-shield', tone: 'blue', route: '/approve/idapprovel-page' },
    { label: 'Advertisements', hint: 'Banners and ads', icon: 'fa-bullhorn', tone: 'violet', route: '/banner-adv' },
    { label: 'Success Stories', hint: 'Publish stories', icon: 'fa-ring', tone: 'rose', route: '/approve/successstotyapprovel-page' },
    { label: 'Reports', hint: 'Sales report', icon: 'fa-chart-column', tone: 'teal', route: '/sales-report' },
    { label: 'Analytics', hint: 'Charts and trends', icon: 'fa-chart-line', tone: 'sky', route: '/dashboard' },
    { label: 'Roles', hint: 'Admin access', icon: 'fa-users-gear', tone: 'slate', route: '/role_management' },
    { label: 'Branding', hint: 'Name, logos, watermark', icon: 'fa-palette', tone: 'pink', route: '/website-branding' },
  ];

  readonly recentTabs = [
    { id: 'purchases', label: 'Payments', icon: 'fa-indian-rupee-sign', route: '/sales-report', empty: 'No paid plan purchases yet' },
    { id: 'paymentRequests', label: 'Payment Slips', icon: 'fa-receipt', route: '/approve/salapprovel-page', empty: 'No payment slips uploaded' },
    { id: 'pendingApprovals', label: 'Pending Approval', icon: 'fa-hourglass-half', route: '/approve/userapprove-page', empty: 'No profiles waiting' },
    { id: 'documents', label: 'Documents', icon: 'fa-file-shield', route: '/approve/idapprovel-page', empty: 'No documents uploaded' },
    { id: 'expiring', label: 'Expiring Soon', icon: 'fa-calendar-xmark', route: '/expire-member', empty: 'No memberships expiring soon' },
    { id: 'successStories', label: 'Success Stories', icon: 'fa-ring', route: '/approve/successstotyapprovel-page', empty: 'No success stories yet' },
    { id: 'memberActivity', label: 'Member Activity', icon: 'fa-bolt', route: '', empty: 'No recent member activity' },
  ];

  loading = true;
  error = '';
  data: any = null;
  cards: StatCard[] = [];
  shortcuts: Shortcut[] = [];
  alerts: DashboardAlert[] = [];
  facts: { label: string; value: string }[] = [];
  recentTab = 'purchases';
  adminName = '';
  readonly today = new Date();

  private readonly load$ = new Subject<boolean>();
  private readonly destroy$ = new Subject<void>();

  constructor(public ds: DashboardService, private cdr: ChangeDetectorRef, public branding: BrandingService) {}

  ngOnInit(): void {
    this.adminName = this.ds.adminName;
    this.shortcuts = this.allShortcuts.filter((s) => this.ds.canOpen(s.route));

    this.load$
      .pipe(
        switchMap((refresh) => {
          this.loading = true;
          this.error = '';
          this.cdr.markForCheck();
          return this.ds.load('overview', null, refresh).pipe(catchError(() => of(null)));
        }),
        takeUntil(this.destroy$)
      )
      .subscribe((res: any) => {
        this.loading = false;
        if (res && res.success) {
          this.data = res;
          this.build(res);
        } else {
          this.error = 'The business summary could not be loaded.';
        }
        this.cdr.markForCheck();
      });
    this.load$.next(false);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  reload(): void {
    this.load$.next(true);
  }

  get tab() {
    return this.recentTabs.find((t) => t.id === this.recentTab) || this.recentTabs[0];
  }

  get tabRoute(): string | undefined {
    return this.tab.route && this.ds.canOpen(this.tab.route) ? this.tab.route : undefined;
  }

  recentRows(id: string): RecentRow[] {
    return this.data?.recent?.[id] || [];
  }

  alertLink(a: DashboardAlert): string | null {
    return this.ds.canOpen(a.route) ? a.route : null;
  }

  trackByKey = (_: number, x: { key?: string; label?: string; route?: string }) => x.key || x.route || x.label;

  private build(res: any): void {
    const s = res.summary;
    const ds = this.ds;
    this.cards = [
      { key: 'total', title: 'Total Registered Members', icon: 'fa-users', tone: 'brand', value: s.totalMembers.value, growth: s.totalMembers.growth, note: `+${ds.n(s.totalMembers.period)} in last 30 days`, route: '/alluserdata' },
      { key: 'today', title: "Today's Registrations", icon: 'fa-user-plus', tone: 'violet', value: s.todayRegistrations.value, growth: s.todayRegistrations.growth, note: 'vs yesterday', route: '/approve/userapprove-page' },
      { key: 'active', title: 'Active Members', icon: 'fa-user-check', tone: 'green', value: s.activeMembers.value, note: `${ds.n(s.activeMembers.online)} online now`, route: '/onlineuser' },
      { key: 'premium', title: 'Premium Members', icon: 'fa-crown', tone: 'gold', value: s.premiumMembers.value, note: `${ds.n(s.premiumMembers.period)} purchases in last 30 days`, route: '/primeuser' },
      { key: 'pending', title: 'Pending Profile Approvals', icon: 'fa-hourglass-half', tone: 'amber', value: s.pendingApprovals.value, note: 'Waiting for review', route: '/approve/userapprove-page' },
      { key: 'payments', title: 'Pending Payment Approvals', icon: 'fa-receipt', tone: 'orange', value: s.pendingPayments.value, note: 'Payment slips to verify', route: '/approve/salapprovel-page' },
      { key: 'revenue', title: 'Total Revenue', icon: 'fa-indian-rupee-sign', tone: 'emerald', value: s.totalRevenue.value, currency: true, growth: s.totalRevenue.growth, note: `${ds.money(s.totalRevenue.period)} in last 30 days`, route: '/sales-report' },
      { key: 'marriages', title: 'Successful Marriages', icon: 'fa-ring', tone: 'rose', value: s.successfulMarriages.value, note: 'From approved success stories', route: '/approve/successstotyapprovel-page' },
    ];
    this.alerts = res.alerts || [];
    this.facts = [
      { label: 'members', value: ds.n(s.totalMembers.value) },
      { label: 'joined in 30 days', value: ds.n(s.totalMembers.period) },
      { label: 'lifetime revenue', value: ds.money(s.totalRevenue.value) },
      { label: 'items need attention', value: ds.n(this.alerts.reduce((n, a) => n + a.count, 0)) },
    ];
  }
}
