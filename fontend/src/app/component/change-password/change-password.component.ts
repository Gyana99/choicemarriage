import { Component, OnDestroy, OnInit } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ValidationErrors, Validators } from '@angular/forms';
import { Subscription } from 'rxjs';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';

/** Registration's rule: at least 4 characters. */
const MIN_LENGTH = 4;
/**
 * The change-password endpoint stores md5(htmlspecialchars(password)) while login checks md5(password),
 * so a new password containing any of these characters could never be used to log in.
 * They are refused here to protect the member (backend bug reported separately).
 */
const UNSAFE = /[&<>"']/;

/** Same advisory score as the registration page (0–4). */
export function passwordStrength(p: string): number {
  if (!p) return 0;
  let score = 0;
  if (p.length >= 6) score++;
  if (p.length >= 10) score++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) score++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) score++;
  return Math.max(1, score);
}

/**
 * /v1/change-password — same request as before: ApiService.checkpass({ auth_ID, newPassword, oldPassword }).
 * The backend checks the current password, refuses an unchanged password and counts failed attempts
 * (`change_pass_count`); after more than 5 the page shows the admin contact, as before.
 */
@Component({
  selector: 'app-change-password',
  templateUrl: './change-password.component.html',
  styleUrls: ['./change-password.component.scss'],
})
export class ChangePasswordComponent implements OnInit, OnDestroy {
  form = new FormGroup(
    {
      oldPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      newPassword: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.minLength(MIN_LENGTH), (c: AbstractControl) => (UNSAFE.test(c.value || '') ? { unsafe: true } : null)],
      }),
      confirmPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    },
    {
      validators: (g: AbstractControl): ValidationErrors | null => {
        const o = g.get('oldPassword')?.value, n = g.get('newPassword')?.value, c = g.get('confirmPassword')?.value;
        const errs: ValidationErrors = {};
        if (n && o && n === o) errs['sameAsOld'] = true;
        if (c && n !== c) errs['mismatch'] = true;
        return Object.keys(errs).length ? errs : null;
      },
    }
  );

  readonly minLength = MIN_LENGTH;
  state: 'loading' | 'locked' | 'form' | 'done' = 'loading';
  submitted = false;
  busy = false;
  oldPasswordError = '';
  serverError = '';
  contact: any = null;

  private subs = new Subscription();

  constructor(private AppService: AppService, private ApiParameterScript: ApiParameterScript, private ApiService: ApiService) {}

  get f() {
    return this.form.controls;
  }
  get pw(): string {
    return this.f.newPassword.value || '';
  }
  get strength(): number {
    return passwordStrength(this.pw);
  }
  get strengthLabel(): string {
    return ['', 'Weak', 'Fair', 'Good', 'Strong'][this.strength];
  }

  /** Recomputed on form changes only (stable array for *ngFor). */
  checks: { label: string; ok: boolean; required: boolean }[] = this.buildChecks();

  /** Requirements the server/login actually depend on, then advisory tips (not enforced). */
  private buildChecks(): { label: string; ok: boolean; required: boolean }[] {
    const p = this.pw, o = this.f.oldPassword.value, c = this.f.confirmPassword.value;
    return [
      { label: `At least ${MIN_LENGTH} characters`, ok: p.length >= MIN_LENGTH, required: true },
      { label: 'Different from your current password', ok: !!p && p !== o, required: true },
      { label: 'Does not use  &  <  >  "  \'', ok: !!p && !UNSAFE.test(p), required: true },
      { label: 'Both new password fields match', ok: !!p && p === c, required: true },
      { label: '8 or more characters (recommended)', ok: p.length >= 8, required: false },
      { label: 'Upper- and lower-case letters (recommended)', ok: /[A-Z]/.test(p) && /[a-z]/.test(p), required: false },
      { label: 'A number and a symbol (recommended)', ok: /\d/.test(p) && /[^A-Za-z0-9]/.test(p), required: false },
    ];
  }

  ngOnInit(): void {
    this.loadAttempts();
    this.subs.add(
      this.ApiParameterScript.fetchdata('social_media_links', {
        projection: ['whatsapp_no', 'phone_no', 'gmail_id'],
        whereConditions: { id: 1 },
      }).subscribe((res: any) => {
        if ((res?.status || res?.success) && res.data?.length) this.contact = res.data[0];
      })
    );
    this.subs.add(this.f.oldPassword.valueChanges.subscribe(() => (this.oldPasswordError = '')));
    this.subs.add(this.form.valueChanges.subscribe(() => (this.checks = this.buildChecks())));
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  /** Same check as before: more than 5 failed attempts → contact the admin. */
  private loadAttempts(then?: () => void) {
    this.subs.add(
      this.ApiParameterScript.fetchdata('auth_user', {
        projection: ['change_pass_count'],
        whereConditions: { auth_ID: this.AppService.authStatus?.profile_id },
      }).subscribe({
        next: (res: any) => {
          const n = (res?.status || res?.success) && res.data?.length ? Number(res.data[0].change_pass_count) || 0 : 0;
          if (n > 5) this.state = 'locked';
          else if (this.state === 'loading') this.state = 'form';
          then?.();
        },
        error: () => {
          if (this.state === 'loading') this.state = 'form';
        },
      })
    );
  }

  show(name: 'oldPassword' | 'newPassword' | 'confirmPassword'): boolean {
    const c = this.f[name];
    return c.invalid && (c.touched || this.submitted);
  }
  get showMismatch(): boolean {
    return !!this.form.errors?.['mismatch'] && (this.f.confirmPassword.touched || this.submitted);
  }
  get showSame(): boolean {
    return !!this.form.errors?.['sameAsOld'] && (this.f.newPassword.touched || this.submitted);
  }

  submit() {
    if (this.busy) return;
    this.submitted = true;
    this.serverError = '';
    this.oldPasswordError = '';
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy = true;
    const v = this.form.getRawValue();
    const param = { auth_ID: this.AppService.authStatus?.profile_id, newPassword: v.newPassword, oldPassword: v.oldPassword };
    this.subs.add(
      this.ApiService.checkpass(param).subscribe({
        next: (res: any) => {
          this.busy = false;
          if (res?.success) {
            this.form.reset();
            this.submitted = false;
            this.state = 'done';
            return;
          }
          const msg = String(res?.msg || '');
          if (/wrong password/i.test(msg)) {
            this.oldPasswordError = 'Your current password is not correct.';
            this.loadAttempts(); // may now be over the limit
          } else if (/same/i.test(msg)) {
            this.serverError = 'Your new password must be different from your current password.';
          } else {
            this.serverError = 'We could not change your password. Please try again.';
          }
        },
        error: () => {
          this.busy = false;
          this.serverError = 'We could not reach the server. Please check your connection and try again.';
        },
      })
    );
  }

  reset() {
    this.form.reset();
    this.submitted = false;
    this.serverError = '';
    this.oldPasswordError = '';
  }

  again() {
    this.reset();
    this.state = 'form';
  }
}
