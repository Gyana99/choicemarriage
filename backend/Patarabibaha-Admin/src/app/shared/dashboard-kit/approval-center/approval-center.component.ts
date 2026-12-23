import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { Subject, of } from 'rxjs';
import { catchError, switchMap, takeUntil } from 'rxjs/operators';
import { ApiService } from 'src/app/services/api.service';
import { APPROVAL_KINDS } from 'src/app/approve/approval-queue/approval-kinds';
import { RingItem } from '../dashboard.models';
import { DashboardService } from '../dashboard.service';

interface QueueCard {
  key: string;
  title: string;
  icon: string;
  tone: string;
  route: string;
  section: 'member' | 'content' | 'change';
  hasReject: boolean;
  pending: number;
  approved: number;
  rejected: number;
}

const COLORS: Record<string, string> = {
  brand: '#ff4742', violet: '#8b5cf6', blue: '#3b82f6', amber: '#f59e0b', teal: '#14b8a6',
  pink: '#ec4899', green: '#10b981', rose: '#e11d48', red: '#ef4444', slate: '#64748b',
};

/**
 * Admin home: every approval queue with its pending / approved / rejected counts (from
 * POST /admin/approvals/summary, no sample figures), grouped as on the menu, a chart of what is
 * waiting and the latest approval actions. Each card opens its queue if the admin's role can.
 */
@Component({
  selector: 'pb-approval-center',
  templateUrl: './approval-center.component.html',
  styleUrls: ['./approval-center.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApprovalCenterComponent implements OnInit, OnDestroy {
  readonly sections = [
    { key: 'member', title: 'Member Approvals', hint: 'Profiles, photos and verification documents' },
    { key: 'content', title: 'Content & Other Approvals', hint: 'Stories, SAL documents and delete requests' },
    { key: 'change', title: 'Profile Change Requests', hint: 'Gender, email, mobile and WhatsApp corrections' },
  ];

  loading = true;
  error = '';
  cards: QueueCard[] = [];
  recent: any[] = [];
  pendingItems: RingItem[] = [];
  totalPending = 0;

  private readonly load$ = new Subject<void>();
  private readonly destroy$ = new Subject<void>();

  constructor(private api: ApiService, public ds: DashboardService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.load$
      .pipe(
        switchMap(() => {
          this.loading = true;
          this.error = '';
          this.cdr.markForCheck();
          return this.api.approvalSummary().pipe(catchError(() => of(null)));
        }),
        takeUntil(this.destroy$)
      )
      .subscribe((res: any) => {
        this.loading = false;
        if (res?.success) this.build(res);
        else this.error = 'The approval counts could not be loaded.';
        this.cdr.markForCheck();
      });
    this.reload();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  reload(): void {
    this.load$.next();
  }

  cardsOf(section: string): QueueCard[] {
    return this.cards.filter((c) => c.section === section);
  }

  pendingOf(section: string): number {
    return this.cardsOf(section).reduce((n, c) => n + c.pending, 0);
  }

  link(c: QueueCard): string | null {
    return this.ds.canOpen(c.route) ? c.route : null;
  }

  trackKey = (_: number, c: { key: string }) => c.key;

  /** "Approved email change" from the audit row. */
  actionText(a: any): string {
    const t = String(a.action_type || a.action || '').trim();
    return t || 'Review';
  }

  private build(res: any): void {
    const k = res.kinds || {};
    const zero = { pending: 0, approved: 0, rejected: 0 };
    const of = (key: string) => ({ ...zero, ...(k[key] || {}) });
    const order: string[] = ['user', 'photo', 'idProof', 'horoscope', 'story', 'sal', 'deleteRequest', 'gender', 'email', 'mobile', 'whatsapp'];
    const extra: Record<string, Omit<QueueCard, 'pending' | 'approved' | 'rejected'>> = {
      story: { key: 'story', title: 'Success Story', icon: 'fa-solid fa-ring', tone: 'rose', route: '/approve/successstotyapprovel-page', section: 'content', hasReject: true },
      deleteRequest: { key: 'deleteRequest', title: 'Delete Request', icon: 'fa-solid fa-user-xmark', tone: 'red', route: '/approve/deleterequest-page', section: 'content', hasReject: true },
    };
    this.cards = order
      .filter((key) => k[key] || (APPROVAL_KINDS as any)[key])
      .map((key) => {
        const cfg = (APPROVAL_KINDS as any)[key];
        const base = cfg
          ? { key, title: cfg.title.replace(/ Approval$/, ''), icon: cfg.icon, tone: cfg.tone, route: cfg.route, section: cfg.section, hasReject: cfg.group !== 'user' }
          : extra[key];
        const c = of(key);
        return { ...base, pending: Number(c.pending) || 0, approved: Number(c.approved) || 0, rejected: Number(c.rejected) || 0 };
      });
    this.totalPending = this.cards.reduce((n, c) => n + c.pending, 0);
    this.pendingItems = this.cards.filter((c) => c.pending > 0).map((c) => ({ label: c.title, value: c.pending, color: COLORS[c.tone] || '#64748b' }));
    // same time handling as the Admin Activity panel of this page
    this.recent = this.ds.isoDates((res.recent || []).map((r: any) => ({ ...r, date: r.created_at })));
  }
}
