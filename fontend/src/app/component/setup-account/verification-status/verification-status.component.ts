import { BrandingService } from 'src/app/services/branding.service';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnDestroy, Output } from '@angular/core';

export type VerificationState = 'pending' | 'approved' | 'attention';
type StageState = 'done' | 'current' | 'attention' | 'upcoming';

interface Stage { label: string; meta: string; state: StageState; icon: string; }

/**
 * Liquid-glass "profile under verification" screen.
 *
 * Purely presentational: the parent (SetupAccountComponent) passes the real backend
 * status and support numbers and handles the "check status" request, so nothing here
 * is hard-coded or faked (no progress %, no countdowns, no ETA).
 */
@Component({
  selector: 'app-verification-status',
  templateUrl: './verification-status.component.html',
  styleUrls: ['./verification-status.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VerificationStatusComponent implements OnDestroy {
  /** Derived from user_info.user_status ('Pending' | 'Approved' | anything else). */
  @Input() state: VerificationState = 'pending';
  /** Raw backend status, shown for unexpected values (e.g. "Suspended"). */
  @Input() rawStatus = '';
  @Input() profileId: string | number | null = null;
  @Input() phone: string | null = null;
  @Input() whatsapp: string | null = null;
  /** True while the parent is re-fetching the status (button shows a spinner, no double requests). */
  @Input() checking = false;
  @Input() checkMessage = '';
  @Input() checkError = '';

  @Output() checkStatus = new EventEmitter<void>();
  @Output() findMatches = new EventEmitter<void>();
  @Output() viewProfile = new EventEmitter<void>();

  copied = false;
  private copyTimer: any;

  constructor(private cdr: ChangeDetectorRef, private branding: BrandingService) {}

  get title(): string {
    return {
      pending: 'Your Profile Is Under Verification',
      approved: 'Your Profile Is Approved',
      attention: 'Your Profile Needs Attention',
    }[this.state];
  }

  get lead(): string {
    return {
      pending: 'Thank you for completing your profile. Our team is reviewing your information to ensure a safe and trusted matrimony experience.',
      approved: this.branding.format('Welcome to {brand}! Your profile has been verified and you can now explore your matches.'),
      attention: 'Our team could not complete the verification of your profile yet. Please contact support so we can help you finish it.',
    }[this.state];
  }

  get badge(): string {
    return {
      pending: 'Verification in Progress',
      approved: 'Verified Profile',
      attention: this.rawStatus ? `Status: ${this.rawStatus}` : 'Action Needed',
    }[this.state];
  }

  get stages(): Stage[] {
    const second: Stage =
      this.state === 'approved'
        ? { label: 'Verification in Progress', meta: 'Completed', state: 'done', icon: 'fa-check' }
        : this.state === 'attention'
        ? { label: 'Verification in Progress', meta: 'Needs attention', state: 'attention', icon: 'fa-exclamation' }
        : { label: 'Verification in Progress', meta: 'In review', state: 'current', icon: 'fa-magnifying-glass' };
    return [
      { label: 'Profile Submitted', meta: 'Completed', state: 'done', icon: 'fa-check' },
      second,
      this.state === 'approved'
        ? { label: 'Profile Approved', meta: 'Completed', state: 'done', icon: 'fa-check' }
        : { label: 'Profile Approved', meta: 'Waiting', state: 'upcoming', icon: 'fa-user-check' },
    ];
  }

  get whatsappUrl(): string {
    const n = String(this.whatsapp || '').replace(/[^\d]/g, '');
    return `https://wa.me/${n}?text=${encodeURIComponent('Hi, I would like to know the verification status of my profile' + (this.profileId ? ` (ID: ${this.profileId})` : '') + '.')}`;
  }

  get telUrl(): string {
    return `tel:${String(this.phone || '').replace(/[^\d+]/g, '')}`;
  }

  trackByLabel = (_: number, s: Stage) => s.label;

  async copyId(): Promise<void> {
    const text = String(this.profileId ?? '');
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        this.legacyCopy(text);
      }
    } catch {
      this.legacyCopy(text);
    }
    this.copied = true;
    this.cdr.markForCheck();
    clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(() => {
      this.copied = false;
      this.cdr.markForCheck();
    }, 2000);
  }

  /** Fallback for older browsers / non-secure contexts. */
  private legacyCopy(text: string): void {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } finally { document.body.removeChild(ta); }
  }

  ngOnDestroy(): void {
    clearTimeout(this.copyTimer);
  }
}
