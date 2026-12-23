import { Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';

export interface ChatSummary {
  lastId: number;
  lastContent: string;
  lastAt: string;
  lastFromMe: boolean;
  unread: number;
}

/**
 * /chat shell: conversation list (left) + routed conversation (right).
 * Desktop/tablet ≥ 900px: two panels. Phones/small tablets: one panel at a time —
 * the list, or the open conversation with a back button.
 *
 * Data: the original connection query (unchanged apart from also selecting
 * user_info.online_status) + one batched summary query for last message / unread count.
 */
@Component({
  selector: 'app-chat',
  templateUrl: './chat.component.html',
  styleUrls: ['./chat.component.scss'],
})
export class ChatComponent implements OnInit, OnDestroy {
  total_connection: any[] = [];
  filterText = '';
  loading = true;
  loadError = false;
  activeId: string | null = null;
  summaries: Partial<Record<string, ChatSummary>> = {};
  readonly storageUrl = this.appService.getFilePath(); // the site's storage (environment.filePath)

  private subs = new Subscription();
  private pollTimer: any;
  private readonly me = this.appService.authStatus?.profile_id;

  constructor(
    private appService: AppService,
    private apiParameterScript: ApiParameterScript,
    private router: Router,
    private host: ElementRef<HTMLElement>,
    private zone: NgZone
  ) {}

  ngOnInit(): void {
    this.syncActive(this.router.url);
    this.subs.add(
      this.router.events
        .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
        .subscribe((e) => this.syncActive(e.urlAfterRedirects))
    );
    this.loadConnections();
    // Keep previews / unread counts fresh while the page is visible (no sockets in this backend).
    this.zone.runOutsideAngular(() => {
      this.pollTimer = setInterval(() => {
        if (document.visibilityState === 'visible' && this.total_connection.length) {
          this.zone.run(() => this.loadSummaries());
        }
      }, 20000);
    });
    setTimeout(() => this.measureOffset());
  }

  // ---------- data ----------
  loadConnections() {
    this.loading = true;
    this.loadError = false;
    const me = this.esc(this.me);
    const cols = `user_info.user_fname, user_info.user_lname, user_info.user_gender, user_info.user_profile_image,
   user_info.user_dob, user_info.user_age, user_info.online_status, chat_connection_details.*,
   user_religion.user_religion, user_religion.user_caste, user_religion.user_subcaste,
   user_education_occupations.*, user_locations.*, user_physical_details.*`;
    const joins = (on: string) => `FROM user_info
INNER JOIN chat_connection_details ON user_info.user_id = chat_connection_details.${on}
INNER JOIN user_religion ON user_info.user_id = user_religion.user_ID
INNER JOIN user_education_occupations ON user_info.user_id = user_education_occupations.user_ID
INNER JOIN user_locations ON user_info.user_id = user_locations.user_ID
INNER JOIN user_physical_details ON user_info.user_id = user_physical_details.user_ID`;
    const query = `SELECT ${cols} ${joins('requested_by')} WHERE chat_connection_details.requested_to = '${me}'
UNION
SELECT ${cols} ${joins('requested_to')} WHERE chat_connection_details.requested_by = '${me}';`;

    this.apiParameterScript.fetchDataFormQuery(query).subscribe({
      next: (res: any) => {
        this.loading = false;
        if (res?.success === false && !Array.isArray(res?.data)) {
          this.loadError = true;
          return;
        }
        this.total_connection = Array.isArray(res?.data) ? res.data : [];
        this.loadSummaries();
      },
      error: () => {
        this.loading = false;
        this.loadError = true;
      },
    });
  }

  /** Last message + unread count for every conversation, in one round trip. */
  loadSummaries() {
    const rooms = this.total_connection.map((c) => c.connection_id).filter(Boolean);
    if (!rooms.length || !this.me) return;
    const ids = rooms.map((r) => `'${this.esc(r)}'`).join(',');
    const me = this.esc(this.me);
    const query = `SELECT m.chat_room_id, m.message_id, m.message_content, m.created_At, m.sender_id, s.unread
FROM chat_messages m
INNER JOIN (
  SELECT chat_room_id, MAX(message_id) AS last_id,
         SUM(CASE WHEN receiver_id = '${me}' AND (is_read = 0 OR is_read IS NULL) THEN 1 ELSE 0 END) AS unread
  FROM chat_messages WHERE chat_room_id IN (${ids}) GROUP BY chat_room_id
) s ON s.last_id = m.message_id;`;
    this.apiParameterScript.fetchDataFormQuery(query).subscribe({
      next: (res: any) => {
        if (!Array.isArray(res?.data)) return;
        const next: Record<string, ChatSummary> = {};
        res.data.forEach((r: any) => {
          next[r.chat_room_id] = {
            lastId: Number(r.message_id) || 0,
            lastContent: r.message_content || '',
            lastAt: r.created_At || '',
            lastFromMe: r.sender_id === this.me,
            unread: r.chat_room_id === this.activeId ? 0 : Number(r.unread) || 0,
          };
        });
        this.summaries = next;
        this.appService.messageCount.next(this.totalUnread); // bottom-nav badge
      },
      error: () => {},
    });
  }

  /** Called by the open room after sending / marking messages read. */
  roomUpdated(roomId: string, patch?: Partial<ChatSummary>) {
    if (patch) {
      this.summaries = { ...this.summaries, [roomId]: { ...(this.summaries[roomId] || ({} as ChatSummary)), ...patch } };
      this.appService.messageCount.next(this.totalUnread); // e.g. a room was just read
    } else this.loadSummaries();
  }

  // ---------- view helpers ----------
  get conversations(): any[] {
    const q = this.filterText.trim().toLowerCase();
    const list = q
      ? this.total_connection.filter((c) =>
          [c.user_ID, c.user_fname, c.user_lname, c.user_occupation, c.user_city]
            .filter(Boolean)
            .some((v: any) => String(v).toLowerCase().includes(q))
        )
      : this.total_connection;
    return [...list].sort((a, b) => (this.summaries[b.connection_id]?.lastId || 0) - (this.summaries[a.connection_id]?.lastId || 0));
  }

  get totalUnread(): number {
    return Object.values(this.summaries).reduce((n, s) => n + (s?.unread || 0), 0);
  }

  /** "14:05" today, "Yesterday", weekday within a week, else "3 Nov". */
  when(value: string): string {
    if (!value) return '';
    const d = new Date(value);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(now) - day(d)) / 86400000);
    if (diff === 0) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (diff === 1) return 'Yesterday';
    if (diff > 1 && diff < 7) return d.toLocaleDateString([], { weekday: 'short' });
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }

  partnerId(c: any): string {
    return c?.user_ID || (c?.requested_by === this.me ? c?.requested_to : c?.requested_by) || '';
  }

  trackByConnection(_: number, c: any) {
    return c.connection_id;
  }

  // ---------- layout ----------
  private syncActive(url: string) {
    const m = url.split('?')[0].match(/^\/chat\/([^/]+)/);
    this.activeId = m ? decodeURIComponent(m[1]) : null;
    if (this.activeId && this.summaries[this.activeId]) {
      this.summaries = { ...this.summaries, [this.activeId]: { ...(this.summaries[this.activeId] as ChatSummary), unread: 0 } };
    }
    setTimeout(() => this.measureOffset());
  }

  /** Height of everything above the chat (sticky site header), so the chat fills the rest of the screen. */
  @HostListener('window:resize')
  measureOffset() {
    const header = document.querySelector('.pb-header') as HTMLElement | null;
    const top = header ? Math.max(0, Math.round(header.getBoundingClientRect().bottom)) : 0;
    this.host.nativeElement.style.setProperty('--pb-chat-top', `${top}px`);
  }

  private esc(v: any): string {
    return String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "''");
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    clearInterval(this.pollTimer);
  }
}
