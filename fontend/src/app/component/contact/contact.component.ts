import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import Swal from 'sweetalert2';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { CommonService } from 'src/app/services/common.service';
import { activityLabel, byNewest } from 'src/app/shared/pb-activity/activity-date';
import { MemberSummaryService, PbMemberSummary } from 'src/app/shared/pb-activity/member-summary.service';
import { PbListState } from 'src/app/shared/pb-activity/pb-activity-page.component';

interface ContactRow {
  id: string;
  image: string;
  date: string;
  activity: string;
  /** 1 = the number was shared with the viewer; 0 = they were sent to the admin instead. */
  viewedContact: number;
  /** Only filled by the database for contacts the logged-in member actually unlocked. */
  phone: string | null;
}

/** /v1/contact/i_viewed and /v1/contact/viewed_my_contact */
@Component({
  selector: 'app-contact',
  templateUrl: './contact.component.html',
  styleUrls: ['./contact.component.scss'],
})
export class ContactComponent implements OnInit, OnDestroy {
  mode: 'i_viewed' | 'viewed_my_contact' = 'i_viewed';
  state: PbListState = 'loading';
  rows: ContactRow[] = [];
  summaries: Record<string, PbMemberSummary> = {};
  adminBusy = false;

  private paramSub?: Subscription;
  private loadSub?: Subscription;

  constructor(
    private app: AppService,
    private api: ApiParameterScript,
    private ActivatedRoute: ActivatedRoute,
    private Router: Router,
    private commonService: CommonService,
    private summaryService: MemberSummaryService
  ) {}

  get iViewed(): boolean {
    return this.mode === 'i_viewed';
  }

  ngOnInit(): void {
    this.paramSub = this.ActivatedRoute.params.subscribe((p: any) => {
      if (p.ide === 'i_viewed' || p.ide === 'viewed_my_contact') {
        this.mode = p.ide;
        this.load();
      }
    });
  }

  ngOnDestroy(): void {
    this.paramSub?.unsubscribe();
    this.loadSub?.unsubscribe();
  }

  load() {
    this.loadSub?.unsubscribe();
    this.state = 'loading';
    this.rows = [];
    const me = this.app.authStatus.profile_id;
    // Read-only history. Contacts I viewed: the other member is viewed_profile_id and the
    // phone comes back only when it was actually shared with me (viewed_contact = 1).
    // Who viewed my contact: the other member is the viewer; no phone numbers at all
    // (the old query joined on my own ID and showed my own photo and number).
    const query = this.iViewed
      ? `SELECT c.viewed_profile_id AS member_id, c.created_At, CAST(c.viewed_contact AS UNSIGNED) AS viewed_contact,
           CASE WHEN c.viewed_contact = 1 THEN a.auth_phone_no ELSE NULL END AS phone
         FROM user_activities_for_contact_details c
         LEFT JOIN auth_user a ON a.auth_ID = c.viewed_profile_id
         WHERE c.profile_view_by_profile_id = '${me}'`
      : `SELECT c.profile_view_by_profile_id AS member_id, c.profile_view_by_profile_picture AS image, c.created_At,
           CAST(c.viewed_contact AS UNSIGNED) AS viewed_contact
         FROM user_activities_for_contact_details c
         WHERE c.viewed_profile_id = '${me}'`;

    let rows: ContactRow[] = [];
    this.loadSub = this.api
      .fetchDataFormQuery(query)
      .pipe(
        switchMap((res: any) => {
          const seen = new Set<string>();
          rows = (res?.status || res?.success ? res.data || [] : [])
            .map((c: any) => ({
              id: c.member_id,
              image: c.image || '',
              date: c.created_At,
              activity: activityLabel(this.iViewed ? 'Contact viewed' : 'Viewed your contact', c.created_At),
              viewedContact: Number(c.viewed_contact) === 1 ? 1 : 0,
              phone: this.iViewed && Number(c.viewed_contact) === 1 && c.phone ? String(c.phone) : null,
            }))
            .filter((r: ContactRow) => r.id && r.id !== me)
            .sort(byNewest((r: ContactRow) => r.date))
            .filter((r: ContactRow) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
          return this.summaryService.fetch(rows.map((r) => r.id));
        })
      )
      .subscribe({
        next: (summaries) => {
          this.summaries = summaries;
          this.rows = rows;
          this.state = rows.length ? 'ready' : 'empty';
        },
        error: () => (this.state = 'error'),
      });
  }

  message(id: string) {
    this.commonService.initiateChatConnection({ user_id: id, viewed_profile_id: id });
  }

  /** Existing behaviour for contacts that were not shared: show the admin's contact details. */
  contactAdmin(id: string) {
    if (this.adminBusy) return;
    this.adminBusy = true;
    this.api.fetchDataFormQuery(`SELECT phone_no, whatsapp_no, gmail_id FROM social_media_links WHERE id = 1`).subscribe({
      next: (res: any) => {
        this.adminBusy = false;
        const s = (res?.status || res?.success) && res.data?.[0];
        if (!s) {
          Swal.fire('Contact admin', 'Admin contact details are not available right now.', 'info');
          return;
        }
        const line = (label: string, v: any) => (v ? `<p style="margin:4px 0"><strong>${label}:</strong> ${this.escape(v)}</p>` : '');
        Swal.fire({
          title: 'Contact our team',
          html:
            `<p style="margin:0 0 10px">Ask our team for the contact details of <strong>${this.escape(id)}</strong>.</p>` +
            line('Phone', s.phone_no) + line('WhatsApp', s.whatsapp_no) + line('Email', s.gmail_id),
          icon: 'info',
          confirmButtonText: 'OK',
        });
      },
      error: () => {
        this.adminBusy = false;
        Swal.fire('Contact admin', 'Admin contact details are not available right now.', 'info');
      },
    });
  }

  trackById(_i: number, r: ContactRow) {
    return r.id;
  }

  private escape(v: any): string {
    return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
  }
}
