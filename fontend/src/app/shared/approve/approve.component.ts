import { Component, OnDestroy, OnInit } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { Subscription } from 'rxjs';
import Swal from 'sweetalert2';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { ChangeKind, MemberRequestsService, RequestItem } from 'src/app/services/member-requests.service';

/**
 * "Request change" popup of My Profile → Verified details (gender, mobile, WhatsApp, e-mail).
 * Opened with the same `user_Data` as before ({ id, value, gender, mobile, whatsap, gamil }).
 * The request goes to POST /member/changeRequest, which checks the value (format, already used by
 * another profile, same as now), allows one open request per detail and records it for the admin;
 * the profile changes only when the admin approves it. Closes with 'sent' after a request.
 */
@Component({
  selector: 'app-approve',
  templateUrl: './approve.component.html',
  styleUrls: ['./approve.component.scss'],
})
export class ApproveComponent implements OnInit, OnDestroy {
  user_Data: any;
  kind: ChangeKind = 'email';
  value = '';
  newValue = '';
  code = '91';
  countries: { name: string; phonecode: string }[] = [];

  status: RequestItem | null = null;
  loadingStatus = true;
  busy = false;
  error = '';
  errorField: 'value' | 'code' | null = null;

  private subs = new Subscription();

  constructor(
    public modal: NgbActiveModal,
    private ApiParameterScript: ApiParameterScript,
    private requestsApi: MemberRequestsService
  ) {}

  ngOnInit(): void {
    const d = this.user_Data || {};
    this.kind = d.gender ? 'gender' : d.mobile ? 'mobile' : d.whatsap ? 'whatsapp' : 'email';
    this.value = d.value === null || d.value === undefined ? '' : String(d.value);
    if (this.isNumber) {
      this.subs.add(
        this.ApiParameterScript.fetchdata('country', { projection: ['name', 'phonecode'] }, 0, 260).subscribe((res: any) => {
          if (res?.success) {
            this.countries = (res.data || [])
              .filter((c: any) => c?.phonecode)
              .map((c: any) => ({ name: c.name, phonecode: String(c.phonecode).replace(/^\+/, '') }));
          }
        })
      );
    }
    this.subs.add(
      this.requestsApi.requests().subscribe({
        next: (res) => {
          this.loadingStatus = false;
          this.status = res?.success ? res.changes?.[this.kind] || null : null;
          if (this.status?.current) this.value = this.status.current;
        },
        error: () => (this.loadingStatus = false),
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  get isNumber(): boolean {
    return this.kind === 'mobile' || this.kind === 'whatsapp';
  }

  get title(): string {
    return { email: 'Email ID change request', mobile: 'Mobile number change request', whatsapp: 'WhatsApp number change request', gender: 'Gender change request' }[this.kind];
  }

  get label(): string {
    return { email: 'email ID', mobile: 'mobile number', whatsapp: 'WhatsApp number', gender: 'gender' }[this.kind];
  }

  get newGender(): string {
    return this.value === 'Female' ? 'Male' : this.value === 'Male' ? 'Female' : '';
  }

  get pending(): boolean {
    return this.status?.state === 'pending';
  }

  closeModal() {
    if (!this.busy) this.modal.close();
  }

  /** Checks in the browser first (the server checks again), then asks for confirmation. */
  async submit() {
    if (this.busy || this.pending) return;
    this.error = '';
    this.errorField = null;
    const v = this.newValue.trim();
    if (this.kind === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return this.invalid('Please enter a valid email address.', 'value');
      if (v.toLowerCase() === this.value.toLowerCase()) return this.invalid('This is already your email address.', 'value');
    } else if (this.isNumber) {
      const digits = v.replace(/[\s-]/g, '');
      if (!this.code) return this.invalid('Please choose the country code.', 'code');
      if (this.code === '91' ? !/^[6-9]\d{9}$/.test(digits) : !/^\d{6,15}$/.test(digits)) {
        return this.invalid(this.code === '91' ? 'Please enter a valid 10-digit mobile number.' : 'Please enter a valid number (6 to 15 digits).', 'value');
      }
      if (digits === this.value) return this.invalid(`This is already your ${this.label}.`, 'value');
    }
    const shown = this.kind === 'gender' ? this.newGender : this.isNumber ? `+${this.code} ${v}` : v;
    const ok = await Swal.fire({
      icon: 'question',
      title: 'Send this change request?',
      html: `Your ${this.label} will change to <b>${this.escape(shown)}</b> after our team approves it. Until then your current ${this.label} stays.`,
      showCancelButton: true,
      confirmButtonText: 'Send request',
      cancelButtonText: 'Cancel',
      reverseButtons: true,
    });
    if (!ok.isConfirmed) return;

    this.busy = true;
    this.subs.add(
      this.requestsApi.changeRequest(this.kind, this.kind === 'gender' ? this.newGender : v, this.isNumber ? this.code : undefined).subscribe({
        next: (res: any) => {
          this.busy = false;
          if (res?.success) {
            this.modal.close('sent');
            Swal.fire({ icon: 'success', title: 'Request sent', text: res.message });
          } else if (res?.pending) {
            Swal.fire({ icon: 'info', title: 'Request already pending', text: res.message });
            this.status = { ...(this.status || { state: 'pending' }), state: 'pending' };
          } else {
            this.invalid(res?.message || 'The request could not be sent. Please try again.', res?.field || null);
          }
        },
        error: (err) => {
          this.busy = false;
          this.invalid(
            err?.status === 0 ? 'We could not reach the server. Please check your connection and try again.' : 'The request could not be sent. Please try again.',
            null
          );
        },
      })
    );
  }

  private invalid(message: string, field: 'value' | 'code' | null) {
    this.error = message;
    this.errorField = field;
  }

  private escape(s: string): string {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
  }
}
