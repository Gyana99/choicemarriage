import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, Optional, ViewChild } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import * as moment from 'moment';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { AuthService } from 'src/app/auth/auth.service';
import { PlanService } from 'src/app/services/plan.service';
import { CommonService } from 'src/app/services/common.service';
import { MembershipService } from 'src/app/services/membership.service';
import { ChatComponent } from '../chat.component';

type SendState = 'pending' | 'sent' | 'failed';

interface ChatMessage {
  message_id?: any;
  message_content: string;
  receiver_id: string;
  sender_id: string;
  chat_room_id: string;
  created_At: string;
  is_read?: any;
  /** client-only */
  _key?: string;
  _state?: SendState;
}

interface Row {
  kind: 'date' | 'msg';
  key: string;
  label?: string;
  msg?: ChatMessage;
  mine?: boolean;
  first?: boolean; // first of a consecutive group from the same sender
  last?: boolean; // last of the group (gets the tail + time)
}

/**
 * One conversation. Same APIs and rules as before:
 *  - chat_connection_details → room members, block_status
 *  - chat_messages (paged, newest first) → history; savedata → send
 *  - predefined messages from the `message` table (members pick, they don't free-type)
 *  - PROFILE_SEND_MESSAGE permission gates the composer; the server checks the plan, counts and saves on send
 * Added on top of the existing backend (no sockets): 10 s refresh while visible,
 * mark-as-read on open, pending/failed send states with retry.
 */
@Component({
  selector: 'app-chat-room',
  templateUrl: './chat-room.component.html',
  styleUrls: ['./chat-room.component.scss'],
})
export class ChatRoomComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('scroller') scroller?: ElementRef<HTMLElement>;

  readonly pageSize = 15;
  messages: ChatMessage[] = [];
  rows: Row[] = [];
  staticMessageData: any[] = [];
  chat_rome_id = '';
  me = '';

  partner = { id: '', name: '', img: '', online: null as boolean | null, gender: '' };
  blocked = false;

  loadingRoom = true;
  roomError = '';
  loadingOlder = false;
  hasOlder = false;
  newBelow = 0; // new messages that arrived while reading older ones

  messageCreationForm = new FormGroup({
    message_content: new FormControl<string | null>('', [Validators.required]),
    receiver_id: new FormControl('', [Validators.required]),
    sender_id: new FormControl('', [Validators.required]),
    chat_room_id: new FormControl('', [Validators.required]),
    created_At: new FormControl(moment().toISOString(), [Validators.required]),
  });

  private serverCount = 0; // messages received from the server (drives paging offsets)
  private total = 0;
  private pollTimer: any;
  private subs = new Subscription();
  private keySeq = 0;

  constructor(
    private route: ActivatedRoute,
    private appServices: AppService,
    private apiParameterScript: ApiParameterScript,
    private AUTH: AuthService,
    private plan: PlanService,
    private membership: MembershipService,
    private commonService: CommonService,
    private zone: NgZone,
    @Optional() private shell: ChatComponent | null
  ) {}

  ngOnInit(): void {
    this.me = this.appServices.authStatus?.profile_id;
    this.AUTH.setupPermissionForViewProfile().subscribe();
    this.loadPredefinedMessages();
    this.subs.add(
      this.route.params.subscribe((p: any) => {
        this.reset();
        this.chat_rome_id = p.chat_rome_id;
        this.initiateConnection(this.chat_rome_id);
      })
    );
    this.zone.runOutsideAngular(() => {
      this.pollTimer = setInterval(() => {
        if (document.visibilityState === 'visible' && !this.loadingRoom && !this.roomError) {
          this.zone.run(() => this.pollNew());
        }
      }, 10000);
    });
  }

  ngAfterViewInit(): void {}

  private reset() {
    this.messages = [];
    this.rows = [];
    this.serverCount = 0;
    this.total = 0;
    this.hasOlder = false;
    this.newBelow = 0;
    this.blocked = false;
    this.roomError = '';
    this.loadingRoom = true;
    this.partner = { id: '', name: '', img: '', online: null, gender: '' };
  }

  // ---------- room ----------
  private initiateConnection(connectionId: string) {
    this.apiParameterScript
      .fetchdata('chat_connection_details', { projection: ['*'], whereConditions: { connection_id: connectionId } })
      .subscribe((res: any) => {
        const conn = res?.success && res['data']?.length ? res['data'][0] : null;
        if (!conn) {
          this.loadingRoom = false;
          this.roomError = 'This conversation could not be opened.';
          return;
        }
        const partnerId = this.me == conn.requested_by ? conn.requested_to : conn.requested_by;
        this.blocked = Number(conn.block_status) === 1;
        this.partner.id = partnerId;
        this.messageCreationForm.setValue({
          message_content: null,
          receiver_id: partnerId,
          sender_id: this.me,
          chat_room_id: connectionId,
          created_At: moment().toISOString(),
        });
        this.loadPage(true);
        this.loadPartner(partnerId);
      });
  }

  private loadPartner(partnerId: string) {
    this.apiParameterScript
      .fetchdata('user_info', {
        projection: ['user_id', 'user_fname', 'user_lname', 'user_profile_image', 'user_gender', 'online_status'],
        whereConditions: { user_id: partnerId },
      })
      .subscribe((res: any) => {
        const p = res?.success && res['data']?.length ? res['data'][0] : null;
        if (!p) return;
        this.partner.name = [p.user_fname, p.user_lname].filter(Boolean).join(' ');
        this.partner.img = p.user_profile_image ? this.appServices.getFilePath() + p.user_profile_image : '';
        this.partner.gender = p.user_gender || '';
        this.partner.online = p.online_status == null ? null : Number(p.online_status) === 1;
      });
  }

  private loadPredefinedMessages() {
    this.apiParameterScript
      .fetchdata('message', { projection: ['*'], whereConditions: { status: 1 } })
      .subscribe((res: any) => {
        if (res?.success && res['data']?.length) this.staticMessageData = res['data'];
      });
  }

  // ---------- history ----------
  /** Newest page first (offset 0), older pages when scrolling up. */
  private loadPage(initial: boolean) {
    const offset = initial ? 0 : this.serverCount;
    if (!initial) this.loadingOlder = true;
    const el = this.scroller?.nativeElement;
    const prevHeight = el ? el.scrollHeight : 0;
    const prevTop = el ? el.scrollTop : 0;

    this.apiParameterScript
      .fetchdata('chat_messages', { projection: ['*'], whereConditions: { chat_room_id: this.chat_rome_id } }, offset, this.pageSize, 'message_id')
      .subscribe((res: any) => {
        this.loadingRoom = false;
        this.loadingOlder = false;
        if (res?.success === false && !Array.isArray(res?.data)) {
          if (initial) this.roomError = "Messages couldn't be loaded. Please try again.";
          return;
        }
        const page: ChatMessage[] = Array.isArray(res?.data) ? [...res.data].reverse() : [];
        this.total = Number(res?.totalCount) || this.total;
        this.serverCount += page.length;
        const known = new Set(this.messages.map((m) => String(m.message_id)));
        const fresh = page.filter((m) => !known.has(String(m.message_id)));
        this.messages = initial ? [...fresh, ...this.messages] : [...fresh, ...this.messages];
        this.hasOlder = this.total > this.serverCount && page.length > 0;
        this.buildRows();

        setTimeout(() => {
          const s = this.scroller?.nativeElement;
          if (!s) return;
          if (initial) s.scrollTop = s.scrollHeight;
          else s.scrollTop = s.scrollHeight - prevHeight + prevTop; // keep the reader's place
        });
        if (initial) this.markRead();
      });
  }

  loadOlder() {
    if (this.hasOlder && !this.loadingOlder) this.loadPage(false);
  }

  onScroll() {
    const s = this.scroller?.nativeElement;
    if (!s) return;
    if (s.scrollTop < 60) this.loadOlder();
    if (this.nearBottom()) this.newBelow = 0;
  }

  /** Fetch the newest page and merge anything new (server ids, or our own sent messages). */
  private pollNew() {
    this.apiParameterScript
      .fetchdata('chat_messages', { projection: ['*'], whereConditions: { chat_room_id: this.chat_rome_id } }, 0, this.pageSize, 'message_id')
      .subscribe((res: any) => {
        if (!Array.isArray(res?.data) || !res.data.length) return;
        const latest: ChatMessage[] = [...res.data].reverse();
        const known = new Set(this.messages.filter((m) => m.message_id != null).map((m) => String(m.message_id)));
        let added = 0;
        let incoming = 0;
        latest.forEach((m) => {
          if (known.has(String(m.message_id))) return;
          // our own optimistic message → adopt the server copy instead of duplicating it
          const local = this.messages.find(
            (x) => x.message_id == null && x.sender_id === m.sender_id && x.message_content === m.message_content && x.created_At === m.created_At
          );
          if (local) {
            local.message_id = m.message_id;
            local.is_read = m.is_read;
            local._state = 'sent';
          } else {
            this.messages.push(m);
            added++;
            if (m.sender_id !== this.me) incoming++;
          }
        });
        // read receipts for our messages already on screen
        latest.forEach((m) => {
          const mine = this.messages.find((x) => x.message_id != null && String(x.message_id) === String(m.message_id));
          if (mine) mine.is_read = m.is_read;
        });
        this.total = Math.max(this.total, Number(res?.totalCount) || 0);
        if (added) {
          this.serverCount += added;
          const stick = this.nearBottom();
          this.buildRows();
          if (stick) this.scrollToBottom();
          else this.newBelow += added;
          if (incoming) this.markRead();
        } else {
          this.buildRows();
        }
      });
  }

  /** Incoming messages in this room are now read (the unread counter in the list uses this). */
  private markRead() {
    const hasUnread = this.messages.some((m) => m.receiver_id === this.me && Number(m.is_read) !== 1);
    if (!hasUnread) return;
    this.apiParameterScript
      .updatedata('chat_messages', {
        data: { is_read: 1 },
        whereConditions: { chat_room_id: this.chat_rome_id, receiver_id: this.me, is_read: 0 },
      })
      .subscribe(() => {
        this.messages.forEach((m) => { if (m.receiver_id === this.me) m.is_read = 1; });
        this.shell?.roomUpdated(this.chat_rome_id, { unread: 0 });
      });
  }

  // ---------- send ----------
  get canSend(): boolean {
    return !!(this.messageCreationForm.value.message_content || '').trim() && !this.blocked;
  }

  send() {
    if (!this.canSend) return;
    const value = { ...this.messageCreationForm.value, created_At: moment().toISOString() } as ChatMessage;
    const msg: ChatMessage = { ...value, _key: 'local-' + ++this.keySeq, _state: 'pending' };
    this.messages.push(msg);
    this.buildRows();
    this.scrollToBottom();
    this.messageCreationForm.controls.message_content.reset();
    this.deliver(msg);
  }

  retry(msg: ChatMessage) {
    msg._state = 'pending';
    this.deliver(msg);
  }

  /**
   * Send through the server: it checks the plan, takes one message from the balance and saves the
   * message in one step. A plan problem removes the bubble and shows the upgrade prompt.
   */
  private deliver(msg: ChatMessage) {
    const { _key, _state, ...data } = msg;
    this.membership.sendMessage(this.chat_rome_id, data.message_content).subscribe(
      (res: any) => {
        if (this.membership.isBlocked(res)) {
          this.messages = this.messages.filter((m) => m !== msg);
          this.buildRows();
          this.AUTH.setupPermissionForViewProfile().subscribe(); // hide the composer when nothing is left
          this.membership.showUpgradePrompt(res);
          return;
        }
        if (res?.success) {
          msg._state = 'sent';
          if (res.data?.message_id) (msg as any).message_id = res.data.message_id;
          this.commonService.createNotification(data, 'SEND_MESSAGE_NOTIFICATION_OPERATION', data.message_content);
          this.shell?.roomUpdated(this.chat_rome_id, {
            lastContent: data.message_content, lastAt: data.created_At, lastFromMe: true, unread: 0,
            lastId: Number.MAX_SAFE_INTEGER,
          });
        } else {
          msg._state = 'failed';
        }
      },
      () => (msg._state = 'failed')
    );
  }

  // ---------- rendering ----------
  private buildRows() {
    const rows: Row[] = [];
    let lastDay = '';
    const list = this.messages;
    list.forEach((m, i) => {
      const day = this.dayKey(m.created_At);
      if (day !== lastDay) {
        rows.push({ kind: 'date', key: 'd-' + day, label: this.dayLabel(m.created_At) });
        lastDay = day;
      }
      const prev = list[i - 1];
      const next = list[i + 1];
      const sameAsPrev = !!prev && prev.sender_id === m.sender_id && this.dayKey(prev.created_At) === day && this.minutes(prev, m) < 5;
      const sameAsNext = !!next && next.sender_id === m.sender_id && this.dayKey(next.created_At) === day && this.minutes(m, next) < 5;
      rows.push({
        kind: 'msg',
        key: m.message_id != null ? 'm-' + m.message_id : m._key || 'x-' + i,
        msg: m,
        mine: m.sender_id === this.me,
        first: !sameAsPrev,
        last: !sameAsNext,
      });
    });
    this.rows = rows;
  }

  trackByRow(_: number, r: Row) {
    return r.key;
  }

  time(v: string): string {
    const d = new Date(v);
    return isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  private dayKey(v: string): string {
    const d = new Date(v);
    return isNaN(d.getTime()) ? 'unknown' : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  }

  private dayLabel(v: string): string {
    const d = new Date(v);
    if (isNaN(d.getTime())) return 'Earlier';
    const today = new Date();
    const strip = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((strip(today) - strip(d)) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    return d.toLocaleDateString([], { weekday: diff < 7 ? 'long' : undefined, day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
  }

  private minutes(a: ChatMessage, b: ChatMessage): number {
    return Math.abs(new Date(b.created_At).getTime() - new Date(a.created_At).getTime()) / 60000;
  }

  private nearBottom(): boolean {
    const s = this.scroller?.nativeElement;
    return !s || s.scrollHeight - s.scrollTop - s.clientHeight < 120;
  }

  scrollToBottom(smooth = true) {
    this.newBelow = 0;
    setTimeout(() => {
      const s = this.scroller?.nativeElement;
      if (s) s.scrollTo({ top: s.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    });
  }

  reload() {
    const id = this.chat_rome_id;
    this.reset();
    this.chat_rome_id = id;
    this.initiateConnection(id);
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    clearInterval(this.pollTimer);
  }
}
