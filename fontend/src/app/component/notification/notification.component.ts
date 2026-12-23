import { Component, NgZone, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import * as moment from 'moment';
import { Subscription } from 'rxjs';
import Swal from 'sweetalert2';
import { ToastrService } from 'ngx-toastr';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { CommonService } from 'src/app/services/common.service';
import { notificationTheme, NotificationTheme, safeInternalPath } from './notification-theme';

type ActionKey = 'view' | 'accept' | 'decline' | 'likeBack' | 'openChat' | 'message' | 'contactViews' | 'uploadKundali';

interface NotificationAction {
  key: ActionKey;
  label: string;
  icon: string;
  primary?: boolean;
}

interface NotificationVM {
  raw: any;
  id: number;
  fromId: string;
  image: string;
  text: string;
  date: Date | null;
  read: boolean;
  actionTaken: boolean;
  theme: NotificationTheme;
  actions: NotificationAction[];
}

interface NotificationGroup {
  label: string;
  items: NotificationVM[];
}

/**
 * /notification — same `notification` table and query as before (sender joined from user_info,
 * newest first, 10 per page, more on scroll). Read state = notify_status_view.
 */
@Component({
  selector: 'app-notification',
  templateUrl: './notification.component.html',
  styleUrls: ['./notification.component.scss'],
})
export class NotificationComponent implements OnInit, OnDestroy {
  readonly limit = 10;

  filter: 'all' | 'unread' = 'all';
  items: NotificationVM[] = [];
  groups: NotificationGroup[] = [];
  total = 0;
  unread = 0;
  loading = true;
  loadingMore = false;
  error = false;
  busyId: number | null = null;
  markingAll = false;

  imageURL = '';
  private me = '';
  private subs = new Subscription();
  private pageSub?: Subscription;

  constructor(
    private ApiParameterScript: ApiParameterScript,
    private AppService: AppService,
    private router: Router,
    private commonService: CommonService,
    private alert: ToastrService,
    private zone: NgZone
  ) {}

  get hasMore(): boolean {
    return this.items.length < this.total;
  }

  /** Infinite scroll: checked once per frame outside Angular; change detection runs only to load more. */
  private scrollCleanup?: () => void;
  onScroll(): void {
    if (this.loading || this.loadingMore || !this.hasMore || this.error) return;
    if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 300) this.zone.run(() => this.loadMore());
  }

  ngOnInit(): void {
    this.zone.runOutsideAngular(() => {
      let frame = 0;
      const onScroll = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; this.onScroll(); }); };
      window.addEventListener('scroll', onScroll, { passive: true });
      this.scrollCleanup = () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); };
    });
    this.imageURL = this.AppService.getFilePath();
    this.me = this.AppService.authStatus?.profile_id || '';
    this.reload();
  }

  ngOnDestroy(): void {
    this.scrollCleanup?.();
    this.subs.unsubscribe();
    this.pageSub?.unsubscribe();
  }

  setFilter(f: 'all' | 'unread') {
    if (this.filter === f) return;
    this.filter = f;
    this.reload();
  }

  /** First page again (Refresh / filter change) — replaces the list instead of appending duplicates. */
  reload() {
    this.items = [];
    this.groups = [];
    this.total = 0;
    this.error = false;
    this.loading = true;
    this.fetchPage(0);
    this.refreshUnreadCount();
  }

  loadMore() {
    if (this.loadingMore || !this.hasMore) return;
    this.loadingMore = true;
    this.fetchPage(this.items.length);
  }

  private fetchPage(offset: number) {
    this.pageSub?.unsubscribe();
    const unreadOnly = this.filter === 'unread' ? ' AND notification.notify_status_view = 0' : '';
    const query = `SELECT notification.*, user_info.user_profile_image, user_info.user_gender, COUNT(*) OVER () AS total_count
      FROM notification INNER JOIN user_info ON notification.notify_by_id = user_info.user_id
      AND notification.notify_to_id = '${this.me}'${unreadOnly}
      ORDER BY notification.id DESC LIMIT ${this.limit} OFFSET ${Math.max(0, Math.floor(offset))}`;
    this.pageSub = this.ApiParameterScript.fetchDataFormQuery(query).subscribe({
      next: (res: any) => {
        const rows = res?.success && Array.isArray(res.data) ? res.data : [];
        if (rows.length) this.total = Number(rows[0].total_count) || rows.length;
        else if (offset === 0) this.total = 0;
        const seen = new Set(this.items.map((i) => i.id));
        this.items = [...this.items, ...rows.map((r: any) => this.toVM(r)).filter((n: NotificationVM) => !seen.has(n.id))];
        this.regroup();
        this.loading = false;
        this.loadingMore = false;
      },
      error: () => {
        this.loading = false;
        this.loadingMore = false;
        this.error = true;
      },
    });
  }

  private refreshUnreadCount() {
    const q = `SELECT COUNT(notify_status_view) AS count FROM notification INNER JOIN user_info
      ON notification.notify_by_id = user_info.user_id AND notification.notify_to_id = '${this.me}'
      AND notification.notify_status_view = 0`;
    this.subs.add(
      this.ApiParameterScript.fetchDataFormQuery(q).subscribe((res: any) => {
        if (res?.success && res.data?.length) this.setUnread(Number(res.data[0].count) || 0);
      })
    );
  }

  /** Keeps the header / bottom-nav badge in step (AppService.notificationCount, as the nav bar uses). */
  private setUnread(n: number) {
    this.unread = Math.max(0, n);
    this.AppService.notificationCount.next(this.unread);
  }

  // ------------------------------------------------------------------ view model

  private toVM(r: any): NotificationVM {
    const read = this.isTrue(r.notify_status_view);
    const actionTaken = this.isTrue(r.notify_action_taken);
    const d = r.notify_created_date_time ? new Date(r.notify_created_date_time) : null;
    return {
      raw: r,
      id: Number(r.id),
      fromId: r.notify_by_id,
      image: r.user_profile_image ? this.imageURL + r.user_profile_image : '',
      text: String(r.notify_desc || '').trim(),
      date: d && !isNaN(d.getTime()) ? d : null,
      read,
      actionTaken,
      theme: notificationTheme(r.notify_type),
      actions: this.actionsFor(r.notify_type, actionTaken),
    };
  }

  /** The same actions the page offered before, per type. */
  private actionsFor(type: string, actionTaken: boolean): NotificationAction[] {
    const view: NotificationAction = { key: 'view', label: 'View profile', icon: 'fa-regular fa-user' };
    switch (type) {
      case 'PROFILE_VIEW_FOR_PRIVATE_ACCOUNT_NOTIFICATION_OPERATION':
        return actionTaken
          ? [view]
          : [{ key: 'accept', label: 'Accept', icon: 'fa-solid fa-check', primary: true }, { key: 'decline', label: 'Decline', icon: 'fa-solid fa-xmark' }, view];
      case 'LIKE_NOTIFICATION_OPERATION':
      case 'PROFILE_PRIVATE_ACCOUNT_ACCEPT_NOTIFICATION_OPERATION':
        return [view, { key: 'likeBack', label: 'Like back', icon: 'fa-regular fa-heart' }];
      case 'SEND_MESSAGE_NOTIFICATION_OPERATION':
        return [{ key: 'openChat', label: 'Open chat', icon: 'fa-regular fa-comment-dots', primary: true }, view];
      case 'PROFILE_INTEREST_ACCEPT_NOTIFICATION_OPERATION':
        return [{ key: 'message', label: 'Send message', icon: 'fa-regular fa-paper-plane', primary: true }, view];
      case 'CONTACT_VIEW_NOTIFICATION_OPERATION':
        return [view, { key: 'contactViews', label: 'Who viewed my contact', icon: 'fa-solid fa-address-book' }];
      case 'KUNDALI_REQUEST_NOTIFICATION_OPERATION':
        return [{ key: 'uploadKundali', label: 'Upload Kundali', icon: 'fa-solid fa-upload', primary: true }, view];
      case 'PROFILE_VIEW_NOTIFICATION_OPERATION':
      default:
        return [view];
    }
  }

  private regroup() {
    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const today = startOfDay(new Date());
    const day = 86400000;
    const buckets: Record<string, NotificationVM[]> = { Today: [], Yesterday: [], 'This week': [], Earlier: [] };
    for (const n of this.items) {
      if (!n.date) { buckets['Earlier'].push(n); continue; }
      const diff = Math.round((today - startOfDay(n.date)) / day);
      const key = diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 7 ? 'This week' : 'Earlier';
      buckets[key].push(n);
    }
    this.groups = Object.keys(buckets).filter((k) => buckets[k].length).map((k) => ({ label: k, items: buckets[k] }));
  }

  private isTrue(v: any): boolean {
    return v === true || v === 1 || v === '1' || v === '\u0001' || v === 'true';
  }

  trackGroup(_i: number, g: NotificationGroup) {
    return g.label;
  }
  trackById(_i: number, n: NotificationVM) {
    return n.id;
  }

  // ------------------------------------------------------------------ actions

  markRead(n: NotificationVM, silent = false) {
    if (n.read) return;
    n.read = true; // optimistic; reverted on failure
    this.setUnread(this.unread - 1);
    this.subs.add(
      this.ApiParameterScript.updatedata('notification', {
        data: { notify_status_view: true, notify_update_date_time: moment().toISOString() },
        whereConditions: { id: n.id },
      }).subscribe({
        next: (res: any) => {
          if (!res?.success) this.revertRead(n, silent);
          else if (this.filter === 'unread' && !silent) this.dropFromList(n);
        },
        error: () => this.revertRead(n, silent),
      })
    );
  }

  private revertRead(n: NotificationVM, silent: boolean) {
    n.read = false;
    this.setUnread(this.unread + 1);
    if (!silent) this.alert.error('Could not update this notification. Please try again.', 'Notifications');
  }

  markAllRead() {
    if (this.markingAll || !this.unread) return;
    this.markingAll = true;
    this.subs.add(
      this.ApiParameterScript.updatedata('notification', {
        data: { notify_status_view: true, notify_update_date_time: moment().toISOString() },
        whereConditions: { notify_to_id: this.me, notify_status_view: 0 },
      }).subscribe({
        next: (res: any) => {
          this.markingAll = false;
          if (res?.success) {
            this.items.forEach((i) => (i.read = true));
            this.setUnread(0);
            if (this.filter === 'unread') this.reload();
            this.alert.success('All notifications marked as read.', 'Notifications');
          } else {
            this.alert.error('Could not update notifications. Please try again.', 'Notifications');
          }
        },
        error: () => {
          this.markingAll = false;
          this.alert.error('Could not update notifications. Please try again.', 'Notifications');
        },
      })
    );
  }

  remove(n: NotificationVM) {
    if (this.busyId) return;
    Swal.fire({
      title: 'Remove this notification?',
      text: 'It will be deleted permanently.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Remove',
      cancelButtonText: 'Keep',
      reverseButtons: true,
    }).then((r) => {
      if (!r.isConfirmed) return;
      this.busyId = n.id;
      this.subs.add(
        this.ApiParameterScript.deletedata('notification', { whereConditions: { id: n.id } }).subscribe({
          next: (res: any) => {
            this.busyId = null;
            if (res?.success) {
              if (!n.read) this.setUnread(this.unread - 1);
              this.dropFromList(n);
              this.alert.success('Notification removed.', 'Notifications');
            } else {
              this.alert.error(res?.message || 'Could not remove the notification.', 'Notifications');
            }
          },
          error: () => {
            this.busyId = null;
            this.alert.error('Could not remove the notification.', 'Notifications');
          },
        })
      );
    });
  }

  private dropFromList(n: NotificationVM) {
    this.items = this.items.filter((i) => i.id !== n.id);
    this.total = Math.max(0, this.total - 1);
    this.regroup();
  }

  run(a: NotificationAction, n: NotificationVM) {
    if (this.busyId) return;
    this.markRead(n, true); // as before: acting on a notification marks it read
    switch (a.key) {
      case 'view':
        this.router.navigate(['/v1/member-profile', n.fromId]);
        break;
      case 'contactViews':
        this.router.navigateByUrl('/v1/contact/viewed_my_contact');
        break;
      case 'uploadKundali':
        this.router.navigateByUrl('/v1/upload-horoscope');
        break;
      case 'likeBack':
        this.commonService.likeDislikeProfile({ user_id: n.fromId, isLiked: 1 });
        this.setActionTaken(n);
        break;
      case 'openChat': {
        const path = safeInternalPath(n.raw.notify_url);
        if (path && path.startsWith('/chat')) this.router.navigateByUrl(path);
        else this.commonService.initiateChatConnection({ user_id: n.fromId, viewed_profile_id: n.fromId });
        break;
      }
      case 'message':
        this.commonService.initiateChatConnection({ user_id: n.fromId, viewed_profile_id: n.fromId });
        break;
      case 'accept':
        this.answerRequest(n, 'Allow');
        break;
      case 'decline':
        Swal.fire({
          title: 'Decline this request?',
          text: `${n.fromId} will not be able to view your private profile.`,
          icon: 'question',
          showCancelButton: true,
          confirmButtonText: 'Decline',
          cancelButtonText: 'Cancel',
          reverseButtons: true,
        }).then((r) => r.isConfirmed && this.answerRequest(n, 'Not Allow'));
        break;
    }
  }

  /** Same update and reply notification as before (Accept / Ignore). */
  private answerRequest(n: NotificationVM, status: 'Allow' | 'Not Allow') {
    this.busyId = n.id;
    this.subs.add(
      this.ApiParameterScript.updatedata('user_activities_for_profile_privacy', {
        data: { acceptance_status: status },
        whereConditions: { request_by_profile_id: n.fromId, requested_to_profile_id: this.me },
      }).subscribe({
        next: (res: any) => {
          this.busyId = null;
          if (res?.success) {
            this.commonService.createNotification(
              { user_id: n.fromId },
              'PROFILE_PRIVATE_ACCOUNT_ACCEPT_NOTIFICATION_OPERATION',
              status === 'Allow' ? 'Is accept your request to view profile' : 'Is Deny your request to view profile'
            );
            this.setActionTaken(n);
            this.alert.success(status === 'Allow' ? `${n.fromId} can now view your profile.` : 'Request declined.', 'Requests');
          } else {
            this.alert.error(res?.message || 'Could not update this request.', 'Requests');
          }
        },
        error: () => {
          this.busyId = null;
          this.alert.error('Could not update this request.', 'Requests');
        },
      })
    );
  }

  private setActionTaken(n: NotificationVM) {
    n.actionTaken = true;
    n.actions = this.actionsFor(n.raw.notify_type, true);
    this.subs.add(
      this.ApiParameterScript.updatedata('notification', {
        data: { notify_action_taken: true, notify_update_date_time: moment().toISOString() },
        whereConditions: { id: n.id },
      }).subscribe({ error: () => {} })
    );
  }
}
