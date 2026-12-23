import { Component, Inject, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import { ApiService } from 'src/app/services/api.service';

/**
 * "Update Phone / Email" on the member profile page. The server checks the format and that no
 * other member uses the value, then changes the login and the profile together.
 * Closes with `true` when something changed, so the profile page reloads.
 */
@Component({
  selector: 'app-emailphonecheck',
  templateUrl: './emailphonecheck.component.html',
  styleUrls: ['./emailphonecheck.component.scss'],
})
export class EmailphonecheckComponent implements OnInit {
  form: FormGroup;
  countrycode: any[] = [];
  changed = false;
  current: { phone: string; email: string; c_code: string };

  constructor(
    public dialogRef: MatDialogRef<EmailphonecheckComponent>,
    @Inject(MAT_DIALOG_DATA) public data: any,
    private ApiParameterScript: ApiParameterScript,
    private api: ApiService,
    private alert: AdminAlertService,
    private fb: FormBuilder
  ) {
    this.current = { phone: data?.phone || '', email: data?.email || '', c_code: data?.c_code || '91' };
    this.form = this.fb.group({
      phone: [false],
      phoneNumber: ['', [Validators.required, Validators.pattern(/^[0-9]{6,15}$/)]],
      email: [false],
      emailText: ['', [Validators.required, Validators.pattern(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/)]],
      countryCode: [String(data?.c_code || '91')],
    });
  }

  ngOnInit(): void {
    this.ApiParameterScript.fetchdata('country', { projection: ['*'], whereConditions: {} }, 0, 250).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.countrycode = [...res['data']].sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
      }
    });
  }

  close() {
    this.dialogRef.close(this.changed);
  }

  phoneNo() {
    const ctl = this.form.get('phoneNumber')!;
    ctl.markAsTouched();
    if (ctl.invalid) return;
    const value = String(ctl.value).trim();
    const code = String(this.form.get('countryCode')?.value || '').replace(/^\+/, '');
    this.save('phone', value, code, `Change the phone number of ${this.data.id} from +${this.current.c_code} ${this.current.phone || '—'} to +${code} ${value}?`);
  }

  emailId() {
    const ctl = this.form.get('emailText')!;
    ctl.markAsTouched();
    if (ctl.invalid) return;
    const value = String(ctl.value).trim();
    this.save('email', value, '', `Change the email address of ${this.data.id} from ${this.current.email || '—'} to ${value}?`);
  }

  private async save(kind: 'email' | 'phone', value: string, code: string, question: string) {
    const res = await this.alert.confirmAction({
      title: kind === 'email' ? 'Change email address?' : 'Change phone number?',
      text: question + ' The member signs in with the new value.',
      confirmText: 'Yes, change it',
      action: () => this.api.updateMemberContact(this.data.id, kind, value, code),
      successTitle: 'Updated',
    });
    if (!res) return;
    this.changed = true;
    if (kind === 'email') {
      this.current.email = value;
      this.form.patchValue({ emailText: '', email: false });
    } else {
      this.current.phone = value;
      this.current.c_code = code;
      this.form.patchValue({ phoneNumber: '', phone: false });
    }
    this.form.markAsUntouched();
  }
}
