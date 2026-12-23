import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import { ApiService } from 'src/app/services/api.service';

type Tab = 'sites' | 'members' | 'history';

export interface ChildSite {
  siteId: string;
  name: string;
  domain: string | null;
  active: boolean;
  allowCreate: boolean;
  keyHint: string | null;
  lastUsedAt: string | null;
  members: number;
  failed: number;
  lastEventAt: string | null;
}

/**
 * Settings → Child Websites: the websites that send their members to ChoiceMarriage (integration
 * API), the members they sent and the sync history. Approving members, photos and documents stays on
 * the existing Approve pages. Data: POST /admin/integration/*; credentials are for SUPER_ADMIN only
 * and an API key is shown once, right after it was created.
 */
@Component({
  selector: 'app-child-websites',
  templateUrl: './child-websites.component.html',
  styleUrls: ['./child-websites.component.scss'],
})
export class ChildWebsitesComponent implements OnInit, OnDestroy {
  tab: Tab = 'sites';
  readonly tabs: { key: Tab; label: string }[] = [
    { key: 'sites', label: 'Websites' },
    { key: 'members', label: 'Synchronized members' },
    { key: 'history', label: 'Sync history' },
  ];
  readonly pageSize = 25;

  sites: ChildSite[] = [];
  activities: { key: string; label: string }[] = [];
  installed = true;
  enabled = true;
  canManage = false;

  rows: any[] = [];
  total = 0;
  page = 1;
  site = '';
  status = '';
  caste = '';
  castes: string[] = [];
  search = '';
  result = '';
  activity = '';

  loading = true;
  loadError = '';

  form: { isNew: boolean; siteId: string; name: string; domain: string; allowCreate: boolean } | null = null;
  saving = false;
  newKey: { site: string; key: string } | null = null;

  private readonly search$ = new Subject<string>();
  private listSub?: Subscription;
  private readonly subs = new Subscription();

  constructor(private api: ApiService, private alert: AdminAlertService, private router: Router) {}

  ngOnInit(): void {
    this.subs.add(this.search$.pipe(debounceTime(350), distinctUntilChanged()).subscribe(() => this.reload()));
    this.load();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.listSub?.unsubscribe();
  }

  setTab(t: Tab): void {
    if (this.tab === t) return;
    this.tab = t;
    this.rows = [];
    this.total = 0;
    this.search = '';
    this.result = '';
    this.activity = '';
    this.status = '';
    this.caste = '';
    this.form = null;
    this.reload();
  }

  /** Opens the list of one website from its card. */
  show(tab: Tab, site: ChildSite, result = ''): void {
    this.site = site.siteId;
    this.setTab(tab);
    if (result) {
      this.result = result;
      this.reload();
    }
  }

  reload(): void {
    this.page = 1;
    this.load();
  }

  onSearch(v: string): void {
    this.search = v;
    this.search$.next(v.trim());
  }

  onPage(p: number): void {
    this.page = p;
    this.load();
  }

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.listSub?.unsubscribe();
    const list = { site: this.site, page: this.page, pageSize: this.pageSize };
    const request =
      this.tab === 'sites'
        ? this.api.integration('sites')
        : this.tab === 'members'
        ? this.api.integration('members', { ...list, search: this.search.trim(), status: this.status, caste: this.caste })
        : this.api.integration('history', { ...list, member: this.search.trim(), result: this.result, activity: this.activity });
    this.listSub = request.subscribe({
      next: (res: any) => {
        this.loading = false;
        if (!res?.success) {
          this.loadError = this.alert.messageOf(res, 'The data could not be loaded.');
          return;
        }
        if (this.tab === 'sites') {
          this.sites = res.sites || [];
          this.activities = res.activities || [];
          this.castes = res.castes || [];
          this.installed = res.installed;
          this.enabled = res.enabled;
          this.canManage = !!res.canManage;
        } else {
          this.rows = res.rows || [];
          this.total = Number(res.total) || 0;
        }
      },
      error: (err) => {
        this.loading = false;
        this.loadError = this.alert.messageOf(err);
      },
    });
  }

  // ------------------------------------------------------------------ websites

  add(): void {
    this.newKey = null;
    this.form = { isNew: true, siteId: '', name: '', domain: '', allowCreate: true };
  }

  edit(s: ChildSite): void {
    this.newKey = null;
    this.form = { isNew: false, siteId: s.siteId, name: s.name, domain: s.domain || '', allowCreate: s.allowCreate };
  }

  save(): void {
    if (!this.form || this.saving) return;
    this.saving = true;
    const { name } = this.form;
    this.api.integration('sites/save', this.form).subscribe({
      next: (res: any) => {
        this.saving = false;
        if (!res?.success) {
          this.alert.error('Not saved', res);
          return;
        }
        this.form = null;
        if (res.apiKey) this.newKey = { site: name, key: res.apiKey };
        else this.alert.toast('success', res.message);
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.alert.error('Not saved', err);
      },
    });
  }

  async rotate(s: ChildSite): Promise<void> {
    const res = await this.alert.confirmAction({
      title: `Create a new API key for ${s.name}?`,
      text: 'The current key stops working at once. The website cannot send anything until the new key is entered there.',
      danger: true,
      confirmText: 'Create new key',
      successTitle: false,
      action: () => this.api.integration('sites/key', { siteId: s.siteId }),
    });
    if (!res) return;
    this.newKey = { site: s.name, key: (res as any).apiKey };
    this.load();
  }

  async toggle(s: ChildSite): Promise<void> {
    const res = await this.alert.confirmAction({
      title: s.active ? `Disable ${s.name}?` : `Enable ${s.name}?`,
      text: s.active ? 'Its requests are refused until you enable it again. Members that are already here stay.' : 'The website can send its members again.',
      danger: s.active,
      confirmText: s.active ? 'Disable' : 'Enable',
      successTitle: false,
      action: () => this.api.integration('sites/status', { siteId: s.siteId, active: !s.active }),
    });
    if (res) this.load();
  }

  copyKey(): void {
    if (!this.newKey) return;
    navigator.clipboard
      .writeText(this.newKey.key)
      .then(() => this.alert.toast('success', 'API key copied'))
      .catch(() => this.alert.toast('warning', 'Select the key and copy it by hand'));
  }

  // ------------------------------------------------------------------ lists

  /** Everything this website sent for one member. */
  memberHistory(r: any): void {
    this.site = r.siteId;
    this.tab = 'history';
    this.rows = [];
    this.total = 0;
    this.result = '';
    this.activity = '';
    this.search = r.originalUserId;
    this.reload();
  }

  openMember(id: string): void {
    this.router.navigate(['/user', id]);
  }

  /** Colour of an approval state (ap-badge). */
  badge(state: string | null): string {
    return state === 'approved' ? 'is-approved' : state === 'rejected' ? 'is-rejected' : 'is-pending';
  }

  label(state: string | null): string {
    return state ? state.charAt(0).toUpperCase() + state.slice(1) : 'None';
  }

  photoSummary(p: { approved: number; pending: number; rejected: number }): string {
    const parts = [p.approved && `${p.approved} approved`, p.pending && `${p.pending} pending`, p.rejected && `${p.rejected} rejected`].filter(Boolean);
    return parts.join(', ') || 'None';
  }

  resultLabel(r: string): string {
    const labels: Record<string, string> = { applied: 'Applied', unchanged: 'No change needed', stale: 'Older data, ignored', refused: 'Refused', conflict: 'Conflict', failed: 'Failed' };
    return labels[r] || r;
  }

  resultBadge(r: string): string {
    return r === 'applied' || r === 'unchanged' ? 'is-approved' : r === 'stale' ? 'is-pending' : 'is-rejected';
  }

  get firstShown(): number {
    return (this.page - 1) * this.pageSize + 1;
  }

  get lastShown(): number {
    return Math.min(this.page * this.pageSize, this.total);
  }
}
