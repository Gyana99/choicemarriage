import { Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ValidationErrors, Validators } from '@angular/forms';
import { Subscription } from 'rxjs';
import { AuthService } from 'src/app/auth/auth.service';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';
import { PbFileDropComponent } from 'src/app/shared/pb-upload/pb-file-drop.component';
import { environment } from 'src/environments/environment';

const today = () => new Date().toISOString().slice(0, 10);
const notBlank = (c: AbstractControl): ValidationErrors | null => (String(c.value ?? '').trim() ? null : { required: true });
const notFuture = (c: AbstractControl): ValidationErrors | null => (c.value && c.value > today() ? { future: true } : null);

/**
 * /add_success_story — same request as before (`ApiService.successStory`, same keys incl. the
 * backend's `our_edding_day` spelling). The story is saved with status 0 and only appears on
 * /success_story after the team publishes it.
 *
 * Changes vs. the old page: validators actually apply (ngOnInit used to recreate the form
 * without them), the partner is looked up by profile ID (instead of downloading every
 * opposite-gender member's full record), and success is shown only when the server says so.
 */
@Component({
  selector: 'app-addsucessstory',
  templateUrl: './addsucessstory.component.html',
  styleUrls: ['./addsucessstory.component.scss'],
})
export class AddsucessstoryComponent implements OnInit, OnDestroy {
  @ViewChild(PbFileDropComponent) drop?: PbFileDropComponent;

  successstorybyuser = this.buildForm();

  url: any = environment.filePath;
  myId = '';
  myName = '';
  myGender = '';
  myImage = '';

  partner: { id: string; name: string; image: string; gender: string } | null = null;
  partnerLookup: 'idle' | 'busy' | 'notfound' | 'self' | 'same-gender' | 'error' = 'idle';

  submitted = false;
  busy = false;
  serverError = '';
  done = false;
  readonly maxDate = today();

  private subs = new Subscription();

  constructor(
    private auth: AuthService,
    private ApiParameter: ApiParameterScript,
    private AppService: AppService,
    private apiservice: ApiService
  ) {}

  get f() {
    return this.successstorybyuser.controls;
  }

  ngOnInit(): void {
    const info = this.AppService.authProfile?.user_info || {};
    this.myId = info.user_id || '';
    this.myGender = info.user_gender || '';
    this.myImage = info.user_profile_image || '';
    const status = this.auth.getAuthStatus();
    this.myName = status?.profile_name || info.user_full_name || '';
    this.successstorybyuser.patchValue({ login_name: this.myName });
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  private buildForm() {
    return new FormGroup(
      {
        id: new FormControl(''),
        login_name: new FormControl(''),
        partner_name: new FormControl('', [notBlank, Validators.maxLength(100)]),
        ring_exchange_date: new FormControl('', [Validators.required, notFuture]),
        how_we_met: new FormControl(''),
        marriage_date: new FormControl('', [Validators.required, notFuture]),
        the_proposal: new FormControl(''),
        our_edding_day: new FormControl(''),
        life_after_marriage: new FormControl('', [notBlank]),
        wedding_photo: new FormControl('', [Validators.required]),
        dta: new FormControl('', [notBlank]), // partner profile ID (as before)
      },
      {
        validators: (g: AbstractControl) => {
          const r = g.get('ring_exchange_date')?.value;
          const m = g.get('marriage_date')?.value;
          return r && m && r > m ? { ringAfterWedding: true } : null;
        },
      }
    );
  }

  showError(name: string): boolean {
    const c = this.successstorybyuser.get(name);
    return !!c && c.invalid && (c.touched || this.submitted);
  }

  /** Look the partner up by profile ID — only the columns this page shows. */
  findPartner() {
    const id = String(this.f['dta'].value || '').trim();
    this.f['dta'].setValue(id);
    this.f['dta'].markAsTouched();
    this.partner = null;
    if (!id) {
      this.partnerLookup = 'idle';
      return;
    }
    if (this.myId && id.toUpperCase() === String(this.myId).toUpperCase()) {
      this.partnerLookup = 'self';
      return;
    }
    this.partnerLookup = 'busy';
    this.subs.add(
      this.ApiParameter.fetchdata('user_info', {
        projection: ['user_id', 'user_full_name', 'user_profile_image', 'user_gender'],
        whereConditions: { user_id: id },
      }).subscribe({
        next: (res: any) => {
          const p = res?.success && res.data?.length ? res.data[0] : null;
          if (!p) {
            this.partnerLookup = 'notfound';
            return;
          }
          // the old picker only listed members of the opposite gender
          if (this.myGender && p.user_gender && p.user_gender === this.myGender) {
            this.partnerLookup = 'same-gender';
            return;
          }
          this.partner = { id: p.user_id, name: p.user_full_name || '', image: p.user_profile_image || '', gender: p.user_gender || '' };
          this.partnerLookup = 'idle';
          if (!String(this.f['partner_name'].value || '').trim()) this.f['partner_name'].setValue(this.partner.name);
        },
        error: () => (this.partnerLookup = 'error'),
      })
    );
  }

  onPartnerIdInput() {
    if (this.partner || this.partnerLookup !== 'idle') {
      this.partner = null;
      this.partnerLookup = 'idle';
    }
  }

  /** Photo picked in the shared drop zone: keep it as a data URL, exactly as the old page sent it. */
  onPhoto(file: File | null) {
    this.f['wedding_photo'].markAsTouched();
    if (!file) {
      this.f['wedding_photo'].setValue('');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => this.f['wedding_photo'].setValue(String(reader.result || ''));
    reader.onerror = () => this.f['wedding_photo'].setValue('');
    reader.readAsDataURL(file);
  }

  submit() {
    if (this.busy) return;
    this.submitted = true;
    this.serverError = '';
    const partnerOk = !!this.partner && this.partner.id.toUpperCase() === String(this.f['dta'].value).toUpperCase();
    if (this.successstorybyuser.invalid || !partnerOk) {
      this.successstorybyuser.markAllAsTouched();
      if (!partnerOk && String(this.f['dta'].value || '').trim() && this.partnerLookup === 'idle') this.findPartner();
      setTimeout(() => document.querySelector<HTMLElement>('.pb-as .is-invalid input, .pb-as .is-invalid textarea, .pb-as .is-invalid')?.focus?.());
      return;
    }
    this.busy = true;
    const v = this.successstorybyuser.getRawValue();
    const payload = {
      ...v,
      login_name: this.myName,
      partner_name: String(v.partner_name).trim(),
      life_after_marriage: String(v.life_after_marriage).trim(),
    };
    this.subs.add(
      this.apiservice.successStory(payload).subscribe({
        next: (res: any) => {
          this.busy = false;
          if (res?.success) {
            this.done = true;
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else {
            // the server explains what to fix (photo type / size, dates, a story already waiting for review)
            const msg = typeof res?.message === 'string' && res.message && !/^Data not/i.test(res.message) ? res.message : '';
            this.serverError = msg || 'We could not submit your story. Please check the details and try again.';
          }
        },
        error: (err: any) => {
          this.busy = false;
          this.serverError =
            err?.status === 401
              ? 'Your session has ended. Please sign in again to share your story.'
              : 'We could not submit your story. Please check your connection and try again — your details are kept.';
        },
      })
    );
  }

  reset() {
    this.successstorybyuser = this.buildForm();
    this.successstorybyuser.patchValue({ login_name: this.myName });
    this.partner = null;
    this.partnerLookup = 'idle';
    this.submitted = false;
    this.serverError = '';
    this.drop?.clear(false);
  }

  shareAnother() {
    this.done = false;
    this.reset();
  }

  get storyLength(): number {
    return String(this.f['life_after_marriage'].value || '').length;
  }
}
