import { Component, OnInit } from '@angular/core';
import { CommonService } from 'src/app/services/common.service';
import * as moment from 'moment';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import Swal from 'sweetalert2';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { readImageFile } from 'src/app/script/image-file';
import { environment } from 'src/environments/environment';

@Component({
  selector: 'app-barcode',
  templateUrl: './barcode.component.html',
  styleUrls: ['./barcode.component.scss'],
})
export class BarcodeComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  img: any;
  image: any[] = [];
  filterText: any;
  accountholdername: any;
  upiid: any;
  phonenumber: any;
  url: any = environment.filePath + 'storage/barcode/';
  public imageSrc: string = '';
  constructor(
    private CommonService: CommonService,
    private ApiParameter: ApiParameterScript
  ) {}

  ngOnInit(): void {
    this.fatchdata();
  }
  handleInputChange(e: any) {
    readImageFile(e, (dataUrl) => {
      this.imageSrc = dataUrl;
    });
  }

  submit() {
    if (!this.imageSrc || !this.upiid || !this.phonenumber || !this.accountholdername) {
      Swal.fire({ icon: 'error', text: 'Please choose an image and fill in all fields.' });
      return;
    }
    let param = {
      image: this.imageSrc,
      upi: this.upiid,
      phoneno: this.phonenumber,
      name: this.accountholdername,
      date: moment().toISOString(),
    };

    this.CommonService.barCode(param).subscribe((res: any) => {
      if (res.success) {
        Swal.fire({
          icon: 'success',
          text: res.message,
        }).then(() => {
          this.ngOnInit();
        });
      } else {
        Swal.fire({
          icon: 'error',
          text: res.message,
        });
      }
    });
  }

  fatchdata() {
    this.ApiParameter.fetchdata('barcode', { projection: ['*'] }).subscribe(
      (res: any) => {
        if (res.success && res['data'].length > 0) {
          this.image = res['data'];
        } else {
          this.image = [];
        }
      }
    );
  }

  delete(id: any) {
    Swal.fire({
      icon: 'question',
      showCancelButton: true,
      text: 'Do You Want to Delete',
    }).then((r: any) => {
      if (r.isConfirmed) {
        this.blockUI.start('Deleting...');
        this.ApiParameter.deletedata('barcode', {
          whereConditions: { id: id },
        }).subscribe((res: any) => {
          this.blockUI.stop();
          if (res.success) {
            Swal.fire('Success', res.message, 'success').then(() => {
              this.ngOnInit();
            });
          } else {
            Swal.fire('Error', res.message, 'error');
          }
        });
      }
    });
  }
  publish(id: any, status: any) {
    if (status == 1) {
      Swal.fire({
        icon: 'question',
        showCancelButton: true,
        text: 'Do You Want to Unpublish',
      }).then((r: any) => {
        if (r.isConfirmed) {
          let updateData = {
            data: {
              status: 0,
            },
            whereConditions: { id: id },
          };
          this.ApiParameter.updatedata('barcode', updateData).subscribe(
            (res: any) => {
              if (res.success) {
                Swal.fire({
                  icon: 'success',
                  text: 'Unpublished',
                }).then(() => {
                  this.ngOnInit();
                });
              } else {
                Swal.fire({
                  icon: 'warning',
                  text: res.message,
                });
              }
            }
          );
        }
      });
    } else if (status == 0) {
      Swal.fire({
        icon: 'question',
        showCancelButton: true,
        text: 'Do You Want to Publish',
      }).then((r: any) => {
        if (r.isConfirmed) {
          let updateData = {
            data: {
              status: 1,
            },
            whereConditions: { id: id },
          };
          this.ApiParameter.updatedata('barcode', updateData).subscribe(
            (res: any) => {
              if (res.success) {
                Swal.fire({
                  icon: 'success',
                  text: 'Published',
                }).then(() => {
                  this.ngOnInit();
                });
              } else {
                Swal.fire({
                  icon: 'warning',
                  text: res.message,
                });
              }
            }
          );
        }
      });
    }
  }
}
