import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { Subject, of } from 'rxjs';
import { catchError, switchMap, takeUntil } from 'rxjs/operators';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { axisOptions, barDataset, hasData, horizontalOptions, lineDataset, PB_COLORS as C } from 'src/app/shared/dashboard-kit/chart-options';
import { DateRange, RingItem, StatCard } from 'src/app/shared/dashboard-kit/dashboard.models';
import { DashboardService } from 'src/app/shared/dashboard-kit/dashboard.service';

type Grain = 'day' | 'week' | 'month' | 'year';
type MemberType = 'All' | 'Approved' | 'Paid' | 'Inactive';

/** Fields the member browser shows: no contact details are fetched. */
const MEMBER_FIELDS = ['user_id', 'user_fname', 'user_lname', 'user_full_name', 'user_profile_image', 'user_gender', 'user_age', 'user_status', 'user_membership_plan_type', 'user_creation_date_time'];

/**
 * Analytics dashboard: KPIs and charts for a date range, then the member browser that was on
 * this page before (recent / approved / paid / all members, search and paging).
 */
@Component({
  selector: 'app-dashboard',
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardComponent implements OnInit, OnDestroy {
  readonly grains: { id: Grain; label: string }[] = [
    { id: 'day', label: 'Daily' },
    { id: 'week', label: 'Weekly' },
    { id: 'month', label: 'Monthly' },
    { id: 'year', label: 'Yearly' },
  ];
  readonly engagementLines = [
    { key: 'profileViews', label: 'Profile Views', icon: 'fa-eye', tone: 'blue', color: C.male },
    { key: 'profileLikes', label: 'Profile Likes', icon: 'fa-heart', tone: 'pink', color: C.female },
    { key: 'shortlisted', label: 'Shortlisted', icon: 'fa-bookmark', tone: 'violet', color: C.violet },
    { key: 'contactViews', label: 'Contact Views', icon: 'fa-address-book', tone: 'teal', color: C.teal },
    { key: 'kundaliRequests', label: 'Kundali Requests', icon: 'fa-scroll', tone: 'amber', color: C.amber },
    { key: 'messages', label: 'Messages', icon: 'fa-comments', tone: 'brand', color: C.brand },
  ];

  // ---------------------------------------------------------------- analytics state
  range: DateRange | null = null;
  loading = true;
  error = '';
  data: any = null;
  cards: StatCard[] = [];
  engagementTiles: { label: string; icon: string; tone: string; value: number; growth: number | null }[] = [];
  periodLabel = '';
  trendGrain: Grain = 'month';
  engagementGrain: Grain = 'month';
  revenueView: 'monthly' | 'yearly' | 'plan' = 'monthly';
  locationView: 'states' | 'cities' = 'states';

  trendData: any;
  engagementData: any;
  revenueData: any;
  ageData: any;
  locationData: any;
  packageTrendData: any;
  storiesData: any;
  genderItems: RingItem[] = [];
  membershipItems: RingItem[] = [];
  approvalItems: RingItem[] = [];
  activeItems: RingItem[] = [];

  readonly lineOptions = axisOptions({ legend: true });
  readonly currencyOptions = axisOptions({ format: (v: any) => this.ds.money(v) });
  readonly ageOptions = axisOptions({ autoSkip: false });
  readonly groupedOptions = axisOptions({ legend: true });
  readonly stackedOptions = axisOptions({ legend: true, stacked: true });
  readonly hBarOptions = horizontalOptions();

  // ---------------------------------------------------------------- member browser (unchanged behaviour)
  allUserClick = false;
  allApprovedUserClick = false;
  allInactiveUserClick = true;
  allPaidUsrClick = false;
  user_data_message: any = 'All Recent Register Members';
  userInfoDATA: any[] = [];
  allUserCount: any = 0;
  allInactiveUser: any = 0;
  allApprovedUser: any = 0;
  allPaidUser: any = 0;
  membersLoading = false;
  filterText: any = '';
  collectionSize = 10;
  page = 1;

  private readonly load$ = new Subject<boolean>();
  private readonly members$ = new Subject<any>();
  private readonly destroy$ = new Subject<void>();

  constructor(private apiparameter: ApiParameterScript, public ds: DashboardService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.load$
      .pipe(
        switchMap((refresh) => {
          this.loading = true;
          this.error = '';
          this.cdr.markForCheck();
          return this.ds.load('analytics', this.range, refresh).pipe(catchError(() => of(null)));
        }),
        takeUntil(this.destroy$)
      )
      .subscribe((res: any) => {
        this.loading = false;
        if (res && res.success) {
          this.data = res;
          this.build(res);
        } else {
          this.error = 'The dashboard statistics could not be loaded.';
        }
        this.cdr.markForCheck();
      });

    // member pages: a newer page / tab / search cancels the older request
    this.members$
      .pipe(
        switchMap(({ apiData, offset }) => {
          this.membersLoading = true;
          this.cdr.markForCheck();
          return this.apiparameter.fetchdata('user_info', apiData, offset, 10).pipe(catchError(() => of({ success: false })));
        }),
        takeUntil(this.destroy$)
      )
      .subscribe((res: any) => {
        this.membersLoading = false;
        if (res && res.success && res['data'].length > 0) {
          this.collectionSize = res['totalCount'];
          this.userInfoDATA = res['data'];
        } else {
          this.userInfoDATA = [];
          this.collectionSize = 10;
        }
        this.cdr.markForCheck();
      });

    this.load$.next(false);
    this.laodMemberInfo('Inactive');
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ---------------------------------------------------------------- filters and toggles

  onRange(r: DateRange): void {
    this.range = r.from ? r : null;
    const days = r.from && r.to ? (new Date(r.to).getTime() - new Date(r.from).getTime()) / 86400000 : Infinity;
    const grain: Grain = days <= 62 ? 'day' : 'month';
    this.trendGrain = grain;
    this.engagementGrain = grain;
    this.load$.next(false);
  }

  reload(): void {
    this.load$.next(true);
  }

  setTrendGrain(g: Grain): void {
    this.trendGrain = g;
    this.buildTrend();
  }

  setEngagementGrain(g: Grain): void {
    this.engagementGrain = g;
    this.buildEngagement();
  }

  setRevenueView(v: 'monthly' | 'yearly' | 'plan'): void {
    this.revenueView = v;
    this.buildRevenue();
  }

  setLocationView(v: 'states' | 'cities'): void {
    this.locationView = v;
    this.buildLocation();
  }

  // ---------------------------------------------------------------- building

  private build(res: any): void {
    const s = res.summary;
    const ds = this.ds;
    const filtered = !!res.range.filtered;
    const p = res.range.period;
    this.periodLabel = filtered ? ds.rangeText(p.from, p.to) : 'the last 30 days';
    const vs = filtered ? 'in range' : 'in last 30 days';
    const scoped = (scope: any) => (filtered ? scope : 'lifetime');

    this.cards = [
      { key: 'total', title: filtered ? 'Members Registered' : 'Total Members', icon: 'fa-users', tone: 'brand', value: s.totalMembers.value, growth: s.totalMembers.growth, note: filtered ? 'Registered in the selected range' : `+${ds.n(s.totalMembers.period)} ${vs}`, route: '/alluserdata', scope: scoped('cohort') },
      { key: 'male', title: 'Male Members', icon: 'fa-mars', tone: 'blue', value: s.maleMembers.value, growth: s.maleMembers.growth, note: `${ds.pct(s.maleMembers.value, s.totalMembers.value)} of members`, route: '/alluserdata', scope: scoped('cohort') },
      { key: 'female', title: 'Female Members', icon: 'fa-venus', tone: 'pink', value: s.femaleMembers.value, growth: s.femaleMembers.growth, note: `${ds.pct(s.femaleMembers.value, s.totalMembers.value)} of members`, route: '/alluserdata', scope: scoped('cohort') },
      { key: 'active', title: 'Active Members', icon: 'fa-user-check', tone: 'green', value: s.activeMembers.value, note: `${ds.n(s.activeMembers.online)} online now`, route: '/onlineuser', scope: scoped('cohort') },
      { key: 'inactive', title: 'Inactive Members', icon: 'fa-user-slash', tone: 'slate', value: s.inactiveMembers.value, note: 'Suspended or deactivated', route: '/suspenduser', scope: scoped('cohort') },
      { key: 'free', title: 'Free Members', icon: 'fa-user', tone: 'sky', value: s.freeMembers.value, note: `${ds.pct(s.freeMembers.value, s.totalMembers.value)} of members`, route: '/freeuser', scope: scoped('cohort') },
      { key: 'premium', title: 'Premium Members', icon: 'fa-crown', tone: 'gold', value: s.premiumMembers.value, note: `${ds.n(s.premiumMembers.period)} purchases ${vs}`, route: '/primeuser', scope: scoped('cohort') },
      { key: 'approved', title: 'Approved Profiles', icon: 'fa-circle-check', tone: 'teal', value: s.approvedProfiles.value, growth: s.approvedProfiles.growth, note: `${ds.pct(s.approvedProfiles.value, s.totalMembers.value)} approval rate`, route: '/alluserdata', scope: scoped('cohort') },
      { key: 'pending', title: 'Pending Profiles', icon: 'fa-hourglass-half', tone: 'amber', value: s.pendingApprovals.value, note: 'Waiting for review', route: '/approve/userapprove-page', scope: scoped('cohort') },
      ...(s.rejectedProfiles.value > 0
        ? [{ key: 'rejected', title: 'Rejected Profiles', icon: 'fa-circle-xmark', tone: 'red', value: s.rejectedProfiles.value, route: '/alluserdata', scope: scoped('cohort') } as StatCard]
        : []),
      { key: 'expired', title: 'Expired Memberships', icon: 'fa-calendar-xmark', tone: 'orange', value: s.expiredMemberships.value, note: `${ds.n(s.expiringMemberships.value)} more expire within 7 days`, route: '/expire-member', scope: 'lifetime' },
      { key: 'revenue', title: filtered ? 'Revenue in Range' : 'Total Revenue', icon: 'fa-indian-rupee-sign', tone: 'emerald', value: s.totalRevenue.value, currency: true, growth: s.totalRevenue.growth, note: filtered ? `${ds.money(s.totalRevenue.allTime)} lifetime` : `${ds.money(s.totalRevenue.period)} in last 30 days`, route: '/sales-report', scope: filtered ? 'period' : 'lifetime' },
      { key: 'marriages', title: 'Successful Marriages', icon: 'fa-ring', tone: 'rose', value: s.successfulMarriages.value, growth: filtered ? s.successfulMarriages.growth : undefined, note: 'From approved success stories', route: '/approve/successstotyapprovel-page', scope: filtered ? 'period' : 'lifetime' },
    ];

    const e = res.engagement;
    this.engagementTiles = [
      ...this.engagementLines.map((l) => ({ label: l.label, icon: l.icon, tone: l.tone, value: filtered ? e[l.key].current : e[l.key].total, growth: e[l.key].growth })),
    ];

    const ch = res.charts;
    this.genderItems = [
      { label: 'Male', value: ch.gender.male, color: C.male },
      { label: 'Female', value: ch.gender.female, color: C.female },
    ];
    this.membershipItems = [
      { label: 'Free', value: ch.membership.free, color: C.sky },
      { label: 'Premium', value: ch.membership.paid, color: C.amber },
      { label: 'Expired', value: ch.membership.expired, color: C.red },
      { label: 'No plan yet', value: ch.membership.noPlan, color: C.slate },
    ];
    this.approvalItems = [
      { label: 'Approved', value: ch.approval.approved, color: C.green },
      { label: 'Pending', value: ch.approval.pending, color: C.amber },
      ...(ch.approval.rejected > 0 ? [{ label: 'Rejected', value: ch.approval.rejected, color: C.red }] : []),
    ];
    this.activeItems = [
      { label: 'Active', value: ch.activeStatus.active, color: C.green },
      { label: 'Inactive', value: ch.activeStatus.inactive, color: C.slate },
    ];

    this.ageData = {
      labels: ch.age.labels.map((l: string) => (l === 'Unknown' ? 'Not given' : l)),
      datasets: [barDataset('Members', ch.age.values, ch.age.labels.map((l: string) => (l === 'Unknown' ? C.slate : C.brand)), 38)],
    };

    const months = ch.packages.monthly.labels.map((l: string) => ds.bucketLabel(l));
    this.packageTrendData = hasData([{ data: ch.packages.monthly.renewals }, { data: ch.packages.monthly.expirations }])
      ? { labels: months, datasets: [barDataset('Renewals', ch.packages.monthly.renewals, C.green, 26), barDataset('Expirations', ch.packages.monthly.expirations, C.red, 26)] }
      : null;

    this.storiesData = ch.stories.labels.length
      ? {
          labels: ch.stories.labels.map((l: string) => ds.bucketLabel(l)),
          datasets: [barDataset('Published', ch.stories.published, C.female, 34), barDataset('Awaiting approval', ch.stories.pending, C.slate, 34)],
        }
      : null;

    // the member browser counts every member, whatever the range
    if (res.memberBrowser) {
      this.allUserCount = res.memberBrowser.all;
      this.allApprovedUser = res.memberBrowser.approved;
      this.allInactiveUser = res.memberBrowser.inactive;
      this.allPaidUser = res.memberBrowser.paid;
    }

    this.buildTrend();
    this.buildEngagement();
    this.buildRevenue();
    this.buildLocation();
  }

  private buildTrend(): void {
    const t = this.data?.charts?.registrationTrend?.[this.trendGrain];
    if (!t) return;
    this.trendData = {
      labels: t.labels.map((l: string) => this.ds.bucketLabel(l)),
      datasets: [lineDataset('Male', t.male, C.male, C.maleSoft), lineDataset('Female', t.female, C.female, C.femaleSoft)],
    };
    this.cdr.markForCheck();
  }

  private buildEngagement(): void {
    const t = this.data?.charts?.engagement?.[this.engagementGrain];
    if (!t) return;
    this.engagementData = {
      labels: t.labels.map((l: string) => this.ds.bucketLabel(l)),
      datasets: this.engagementLines.map((l) => lineDataset(l.label, t[l.key], l.color)),
    };
    this.cdr.markForCheck();
  }

  private buildRevenue(): void {
    const r = this.data?.charts?.revenue;
    if (!r) return;
    let labels: string[];
    let values: number[];
    if (this.revenueView === 'yearly') {
      labels = r.yearly.labels;
      values = r.yearly.values;
    } else if (this.revenueView === 'plan') {
      labels = r.byPlan.map((p: any) => p.plan);
      values = r.byPlan.map((p: any) => p.amount);
    } else {
      labels = r.monthly.labels.map((l: string) => this.ds.bucketLabel(l));
      values = r.monthly.values;
    }
    this.revenueData = { labels, datasets: [barDataset('Revenue', values, C.brand, 42)] };
    this.cdr.markForCheck();
  }

  private buildLocation(): void {
    const rows = this.data?.charts?.[this.locationView];
    if (!rows) return;
    this.locationData = rows.length
      ? { labels: rows.map((r: any) => r.name), datasets: [barDataset('Members', rows.map((r: any) => r.count), C.violet, 22)] }
      : null;
    this.cdr.markForCheck();
  }

  has(chart: any): boolean {
    return !!chart && hasData(chart.datasets);
  }

  growthClass(g: number | null): string {
    if (g === null) return 'up';
    if (!g) return 'flat';
    return g > 0 ? 'up' : 'down';
  }

  growthText(g: number | null): string {
    if (g === null) return 'New';
    return `${g > 0 ? '+' : ''}${g}%`;
  }

  trackByKey = (_: number, x: any) => x.key || x.label || x.plan || x.user_id;

  // ---------------------------------------------------------------- member browser

  getSearchText(event: any): void {
    this.filterText = event;
  }

  search(_search_text: any): void {
    this.laodMemberInfo(this.currentType(), true);
  }

  onpageChnage(): void {
    this.collectionSize = 0;
    this.laodMemberInfo(this.currentType());
  }

  private currentType(): MemberType {
    if (this.allPaidUsrClick) return 'Paid';
    if (this.allUserClick) return 'All';
    if (this.allInactiveUserClick) return 'Inactive';
    return 'Approved';
  }

  laodMemberInfo(typeOfUser: MemberType, searchbtnClick: boolean = false, clickThroughBox: boolean = false): void {
    if (clickThroughBox) this.page = 1;
    this.allApprovedUserClick = typeOfUser === 'Approved';
    this.allPaidUsrClick = typeOfUser === 'Paid';
    this.allInactiveUserClick = typeOfUser === 'Inactive';
    this.allUserClick = typeOfUser === 'All';

    const apiData: any = { projection: MEMBER_FIELDS, whereConditions: {} };
    switch (typeOfUser) {
      case 'Approved':
        this.user_data_message = 'All Approved Members';
        apiData.whereConditions = { user_membership_plan_active: 1 };
        break;
      case 'Paid':
        this.user_data_message = 'All Paid Members';
        apiData.whereConditions = { user_membership_plan_active: 1 };
        apiData.whereNotConditions = { user_membership_plan_type: 'Free' };
        break;
      case 'Inactive':
        this.user_data_message = 'All Recent Register Members';
        apiData.whereConditions = { user_membership_plan_active: 0 };
        break;
      default:
        this.user_data_message = 'Total Members';
    }
    if (searchbtnClick) apiData.whereConditions['user_id'] = this.filterText;

    this.members$.next({ apiData, offset: this.page * 10 - 10 });
  }

  memberPhoto(file: string): string {
    return this.ds.photo(file);
  }

  avatarFallback(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (img && !img.src.endsWith(this.ds.defaultAvatar)) img.src = this.ds.defaultAvatar;
  }
}
