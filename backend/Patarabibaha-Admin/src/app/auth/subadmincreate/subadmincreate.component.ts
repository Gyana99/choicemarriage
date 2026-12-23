import { Component, OnInit } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import * as moment from 'moment';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import Swal from 'sweetalert2';

/** Creates a sub-admin, or edits one when the address has an id. */
@Component({
  selector: 'app-subadmincreate',
  templateUrl: './subadmincreate.component.html',
  styleUrls: ['./subadmincreate.component.scss'],
})
export class SubadmincreateComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  admin = new FormGroup({
    name: new FormControl('', [Validators.required]),
    email_id: new FormControl('', [Validators.required, Validators.email]),
    phone_number: new FormControl('', [Validators.required, Validators.pattern('[0-9]{10}')]),
    UserId: new FormControl('', [Validators.required]),
    Password: new FormControl('', [Validators.required, Validators.minLength(6), Validators.maxLength(45)]),
    conformpass: new FormControl('', [Validators.required]),
  });
  id: any = '';

  private readonly messages: any = {
    name: 'Please enter the name',
    email_id: 'Please enter a valid email',
    phone_number: 'Please enter a 10 digit phone number',
    UserId: 'Please enter the User Id',
    Password: 'The password needs 6 to 45 characters',
    conformpass: 'Please confirm the password',
  };

  constructor(
    private apiparameterscript: ApiParameterScript,
    private activatedroute: ActivatedRoute,
    private router: Router,
    private app: AppService
  ) {}

  ngOnInit(): void {
    this.activatedroute.params.subscribe((params: any) => {
      this.id = params.id || '';
      if (this.id) this.getAllData(this.id);
    });
  }

  createAdmin() {
    const invalid = Object.entries(this.admin.controls).find(([, control]) => control.invalid);
    if (invalid) {
      this.admin.markAllAsTouched();
      Swal.fire({ icon: 'error', text: this.messages[invalid[0]] });
      return;
    }
    const { conformpass, ...account } = this.admin.value;
    if (account.Password !== conformpass) {
      Swal.fire({ icon: 'error', text: 'Password and Confirm Password do not match' });
      return;
    }

    this.blockUI.start('Saving...');
    this.apiparameterscript
      .fetchdata('admin', { projection: ['Id'], whereConditions: { UserId: account.UserId } })
      .subscribe((res: any) => {
        if ((res?.data || []).some((other: any) => String(other.Id) !== String(this.id))) {
          this.blockUI.stop();
          Swal.fire({ icon: 'error', text: 'This User Id already exists' });
          return;
        }
        this.save(account);
      });
  }

  private save(account: any) {
    const request = this.id
      ? this.apiparameterscript.updatedata('admin', {
          data: { ...account, updated_At: moment().format('LLL') },
          whereConditions: { Id: this.id },
        })
      : this.apiparameterscript.savedata('admin', {
          data: {
            ...account,
            role: 'SUBADMIN',
            permission: '[]',
            created_At: moment().format('LLL'),
            creater_name: this.app.authStatus?.name,
          },
        });
    request.subscribe((res: any) => {
      this.blockUI.stop();
      if (!res?.success) {
        Swal.fire({ icon: 'error', text: res?.message });
        return;
      }
      Swal.fire({
        icon: 'success',
        text: this.id
          ? 'Sub-admin updated'
          : 'Sub-admin created. Choose its permissions and publish it in Role Management.',
      }).then(() => this.router.navigate(['/role_management']));
    });
  }

  private getAllData(id: any) {
    this.apiparameterscript
      .fetchdata('admin', { projection: ['*'], whereConditions: { Id: id } })
      .subscribe((res: any) => {
        if (res.success && res['data'].length > 0) {
          this.admin.patchValue(res['data'][0]);
        } else {
          Swal.fire({ icon: 'error', text: 'Sub-admin not found' });
        }
      });
  }
}
