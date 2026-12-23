import { Component, OnInit } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { offset } from '@popperjs/core';
import * as moment from 'moment';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { ApiService } from 'src/app/services/api.service';
import Swal from 'sweetalert2';
import { CommonService } from 'src/app/services/common.service';


@Component({
  selector: 'app-contry',
  templateUrl: './contry.component.html',
  styleUrls: ['./contry.component.scss'],
})
export class ContryComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  countrygroup = new FormGroup({
    id: new FormControl('', []),
    name: new FormControl('', [Validators.required]),
  });
  filterText: any;
  collectionSize: number = 0;
  country: any;
  countryalldata: any;
  page: number = 1;
  count: number = 0;
  tableSize: number = 10;
  options = [10, 15, 50, 100, 500, 1000];
  button: any = 'ADD';
  totalCount: number = 0;
  totalFetchrecord: number = 0;
  offset = 1;
  allId: any[] = [];
  pegination_required: any;
  apiFetchRecordLimit: any = 10;
  currentFunction: string = 'showCountry';
  totalDataCount: any;
  tableData: any;
  editedcast: any;
  constructor(
    private api: ApiService,
    private ApiParameter: ApiParameterScript,
    private CommonService : CommonService
  ) {}

  ngOnInit(): void {
    this.allId = [];
    this.showCountry(0, this.apiFetchRecordLimit);
    this.button = 'ADD';
  }
  onTableSizeChange(event: any): void {
    this.tableSize = event.target.value;
    this.page = 1;
  }

  getSearchText(event: any) {
    this.filterText = event;
  }

  onpageChnage() {
    let _this: any = this;
    _this[this.currentFunction](
      this.page * this.apiFetchRecordLimit - this.apiFetchRecordLimit,
      this.apiFetchRecordLimit
    );
    this.offset =
      this.page * this.apiFetchRecordLimit - this.apiFetchRecordLimit;
    // this.showCountry(0, this.apiFetchRecordLimit);
  }

  addCountry() {
    if (this.button == 'ADD') {
      if (this.countrygroup.valid) {
        let updateData = {
          data: {
            name: this.countrygroup.value.name,
            created_At: moment().format("YYYY-MM-DD HH:mm:ss"),
          },
        };

        this.ApiParameter.saveUnique('country', updateData, ['name']).subscribe(
          (res: any) => {

            if (res.success) {
              Swal.fire({
                icon: 'success',
                text: res.message,
              }).then((ress: any) => {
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
      } else {
        Swal.fire({
          icon: 'error',
          text: 'Please Enter All Your Data',
        });
      }
    } else if (this.button == 'Update') {
      if (this.countrygroup.valid) {
        let updateData = {
          data: {
            name: this.countrygroup.value.name,
            created_At: moment().format("YYYY-MM-DD HH:mm:ss"),
          },
          whereConditions: { id: this.countrygroup.value.id },
        };
        this.ApiParameter.updateUnique('country', updateData, ['name']).subscribe(
          (res: any) => {

            if (res.success) {
              Swal.fire({
                icon: 'success',
                text: res.message,
              }).then((ress: any) => {
                let update = {
                  "oldcast": this.editedcast,
                  "newdata" : this.countrygroup.value.name,
                  "tablename" : "user_locations",
                  "coulemnname" : "user_country"
                }
                this.CommonService.coloumUpdated(update).subscribe((res:any)=>{});
                // states and cities are looked up by the country's name, so they follow a rename
                ['state', 'city'].forEach((table) =>
                  this.ApiParameter.updatedata(table, {
                    data: { country_name: updateData.data.name },
                    whereConditions: { country_id: updateData.whereConditions.id },
                  }).subscribe(() => {})
                );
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
      } else {
        Swal.fire({
          icon: 'error',
          text: 'Please Enter All Your Data',
        });
      }
    }
  }

  showCountry(
    start: number,
    limit: number,
    loadSpecificData: boolean = false,
    search_text?: any
  ) {
    this.pegination_required = true;
    var quary = `SELECT *, COUNT(*) OVER () AS total_count
      FROM country
      WHERE deleted = 0
      ORDER BY name ASC
      LIMIT ${limit} OFFSET ${start}`;


    if (loadSpecificData) {
      quary = `SELECT *, COUNT(*) OVER () AS total_count
      FROM country
      WHERE (name = '${search_text}'
         OR phonecode = '${search_text}')
         AND deleted = 0
         ORDER BY name ASC
       `;
    }



    this.blockUI.start('Loading...');

    this.ApiParameter.fetchDataFormQuery(quary).subscribe((res: any) => {


      this.blockUI.stop();

      if (res.success && res['data'].length > 0) {
        this.totalDataCount = res['data'][0].total_count;
        this.totalFetchrecord = start + res['data'].length;
        this.collectionSize =
          Math.ceil(res['data'][0].total_count / this.apiFetchRecordLimit) * 10;

        this.tableData = res['data'];
      } else {
        this.collectionSize = 1;
        this.tableData = [];
      }
    });
  }
  update(id: any) {
    window.scrollTo({
      top: 0,
      behavior: 'smooth',
    });
    this.ApiParameter.fetchdata('country', {
      projection: ['*'],
      whereConditions: { id: id },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.countrygroup.patchValue(res['data'][0]);
        this.button = 'Update';
        this.editedcast = this.countrygroup.value.name;

      }
    });
  }

  delete(id: any, name: any) {
    Swal.fire({
      icon: 'question',
      text: 'Do you want to delete this country? Its states and cities are deleted too.',
      showCancelButton: true,
    }).then((r: any) => {
      if (!r.isConfirmed) return;


    this.blockUI.start('Deleting...');
    this.ApiParameter.deletedata('country', {
      whereConditions: { id: id },
    }).subscribe((res: any) => {
      this.blockUI.stop();
      if (res.success) {
        this.ApiParameter.deletedata('state', {
          whereConditions: { country_id: id },
        }).subscribe(() => {
          // "nothing deleted" only means that the country had no states or cities
          this.ApiParameter.deletedata('city', {
            whereConditions: { country_id: id },
          }).subscribe(() => {
            Swal.fire('Success', 'Delete Successfully!', 'success').then(() => {
              this.ngOnInit();
            });
          });
        });
      } else {
        Swal.fire('Error', res.message, 'error');
      }
    });
    });
  }

  checkAll(e: any) {
    let check = document.querySelectorAll('.check');


    this.allId = [];
    if (e.target.checked) {
      check.forEach((checkbox: any, key: any) => {


        this.allId.push(parseInt(this.tableData[key].id));
        checkbox.checked = true;
      });
    } else {
      check.forEach((checkbox: any, key: any) => {
        this.allId = [];
        checkbox.checked = false;
      });
    }

  }
  getId(id: any, e: any) {


    if (e.target.checked) {
      this.allId.push(parseInt(id));
    } else {
      let index = this.allId.indexOf(parseInt(id));
      this.allId.splice(index, 1);
      let k = <any>document.getElementById('all');
      k.checked = false;
    }

  }

  publishuser() {
    if (this.allId.length == 0) {
      Swal.fire('Warning', 'Please select any record', 'warning');
    } else {
      Swal.fire({
        icon: 'question',
        text: 'Do you want to publish',
        showCancelButton: true,
      }).then((r: any) => {

        if (r.isConfirmed) {
          let updateData = {
            data: {
              status: 1,
            },
            type: 'Publish',
            whereConditions: this.allId,
          };
          this.ApiParameter.makeActinForMultipulData(
            'country',
            updateData
          ).subscribe((res: any) => {
            if (res.success) {
              Swal.fire({
                icon: 'success',
                text: 'publish',
              }).then((s: any) => {
                this.ngOnInit();
              });
            } else {
              Swal.fire({
                icon: 'warning',
                text: res.message,
              });
            }
          });
        }
      });
    }
  }
  unpublishuser() {
    // alert(data);
    if (this.allId.length == 0) {
      Swal.fire('Warning', 'Please select any record', 'warning');
    } else {
      Swal.fire({
        icon: 'question',
        text: 'Do you want to  Unpublish',
        showCancelButton: true,
      }).then((r: any) => {

        if (r.isConfirmed) {
          let updateData = {
            data: {
              status: 0,
            },
            type: 'UnPublish',
            whereConditions: this.allId,
          };
          this.ApiParameter.makeActinForMultipulData(
            'country',
            updateData
          ).subscribe((res: any) => {
            if (res.success) {
              Swal.fire({
                icon: 'success',
                text: 'Unpublish',
              }).then(() => {
                this.ngOnInit();
              });
            } else {
              Swal.fire({
                icon: 'warning',
                text: res.message,
              });
            }
          });
        }
      });
    }
  }
  changepaginetdata(event: any) {
    this.page = 1;
    this.offset = 1;
    this.pegination_required = true;
    this.apiFetchRecordLimit = Number(event.target.value);
    let _this: any = this;
    _this[this.currentFunction](0, Number(event.target.value));
  }
  deletedata() {
    if (this.allId.length == 0) {
      Swal.fire('Warning', 'Please select any record', 'warning');
    } else {
      Swal.fire({
        icon: 'question',
        text: 'Do you want to Delete',
        showCancelButton: true,
      }).then((r: any) => {

        if (r.isConfirmed) {
          let updateData = {
            data: {
              deleted: 1,
              status: 0,
            },
            type: 'Delete',
            whereConditions: this.allId,
          };
          this.ApiParameter.makeActinForMultipulData(
            'country',
            updateData
          ).subscribe((res: any) => {
            if (res.success) {
              Swal.fire({
                icon: 'success',
                text: 'deleted',
              }).then(() => {
                this.ngOnInit();
              });
            } else {
              Swal.fire({
                icon: 'warning',
                text: res.message,
              });
            }
          });
        }
      });
    }
  }
  search(search_text: any) {
    let _this: any = this;
    _this[this.currentFunction](0, 10, true, search_text);
  }
  fillter(event: any) {
    var query = `SELECT * , COUNT(*) OVER () AS total_count
    FROM user_info
    LEFT JOIN user_religion ON user_info.user_id = user_religion.user_ID
    LEFT JOIN user_locations ON user_info.user_id = user_locations.user_ID
    LEFT JOIN user_family ON user_info.user_id = user_family.user_ID
    LEFT JOIN user_horoscope ON user_info.user_id = user_horoscope.user_id
    LEFT JOIN user_physical_details ON user_info.user_id = user_physical_details.user_ID
    LEFT JOIN user_about ON user_info.user_id = user_about.user_ID
    LEFT JOIN user_diet_hobbies ON user_info.user_id = user_diet_hobbies.user_ID
    LEFT JOIN user_education_occupations ON user_info.user_id = user_education_occupations.user_ID`;
    if (event.isqueryGenerated) {
      query = `SELECT * , COUNT(*) OVER () AS total_count
    FROM user_info
    LEFT JOIN user_religion ON user_info.user_id = user_religion.user_ID
    LEFT JOIN user_locations ON user_info.user_id = user_locations.user_ID
    LEFT JOIN user_family ON user_info.user_id = user_family.user_ID
    LEFT JOIN user_horoscope ON user_info.user_id = user_horoscope.user_id
    LEFT JOIN user_physical_details ON user_info.user_id = user_physical_details.user_ID
    LEFT JOIN user_about ON user_info.user_id = user_about.user_ID
    LEFT JOIN user_diet_hobbies ON user_info.user_id = user_diet_hobbies.user_ID
    LEFT JOIN user_education_occupations ON user_info.user_id = user_education_occupations.user_ID
    ${event.whereConditions}`;
    }



    this.ApiParameter.fetchDataFormQuery(query).subscribe((res: any) => {

      if (res.success && res['data'].length > 0) {
        this.collectionSize = res['data'].length;
        this.offset = 1;
        this.totalFetchrecord = this.collectionSize;
        this.tableData = res['data'];

      } else {
        this.offset = 0;
        this.totalFetchrecord = 0;
        this.collectionSize = 0;
        this.tableData = [];
      }
    });
  }
}
