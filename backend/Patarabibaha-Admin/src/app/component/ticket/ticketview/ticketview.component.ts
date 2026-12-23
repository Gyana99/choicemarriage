import { Component, OnInit, Inject } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { CommonService } from 'src/app/services/common.service';
import Swal from 'sweetalert2';

@Component({
  selector: 'app-ticketview',
  templateUrl: './ticketview.component.html',
  styleUrls: ['./ticketview.component.scss'],
})
export class TicketviewComponent implements OnInit {
  dataoffeedback: any;
  status: any;
  resolutionDetails: any;
  details: boolean = false;
  constructor(
    public dialogRef: MatDialogRef<TicketviewComponent>,
    @Inject(MAT_DIALOG_DATA) public data: any,
    private ApiParameterScript: ApiParameterScript,
    private Router: Router,
    private CommonService: CommonService
  ) {}

  ngOnInit(): void {
    let query = `SELECT * FROM contact_admin Where id = ${this.data?.id};`;
    this.ApiParameterScript.fetchDataFormQuery(query).subscribe((resd: any) => {
      if (resd.success && resd['data'].length > 0) {
        this.dataoffeedback = resd['data'][0];
        this.status = this.dataoffeedback.new;
        this.resolutionDetails = this.dataoffeedback.admin_message;
        if(this.status == 3){
          this.details = true;
        }else{
          this.details = false;
        }
      }
    });
  }
  saveResolution() {
    const status = Number(this.status);
    const details = (this.resolutionDetails || '').trim();
    if (status === Number(this.dataoffeedback?.new) && status !== 3) {
      Swal.fire({ icon: 'info', text: 'Please change the status first.' });
      return;
    }
    if (status === 3 && !details) {
      Swal.fire({ icon: 'error', text: 'Please enter the resolution details.' });
      return;
    }
    const updateData = {
      data: { new: status, ...(status === 3 ? { admin_message: details } : {}) },
      whereConditions: { id: this.data?.id },
    };
    this.ApiParameterScript.updatedata('contact_admin', updateData).subscribe((res: any) => {
      Swal.fire({ icon: res?.success ? 'success' : 'warning', text: res?.message });
      this.ngOnInit();
    });
  }
  onStatusChange(data: any) {
    if (data.target.value == '3') {
      this.details = true;
    }else{
      this.details = false;
    }
  }
  close() {
    this.dialogRef.close();
  }
}
