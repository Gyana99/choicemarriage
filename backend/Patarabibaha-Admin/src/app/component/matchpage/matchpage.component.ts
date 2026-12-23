import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import * as CryptoJS from 'crypto-js';
import { CommonService } from 'src/app/services/common.service';
import { jsPDF } from 'jspdf';
import { BrandingService } from 'src/app/services/branding.service';
import * as _ from 'lodash';
import { AgePipe } from 'src/app/customPipe/age.pipe';
import * as moment from 'moment';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import Swal from 'sweetalert2';
import { environment } from 'src/environments/environment';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { saveAs } from 'file-saver';

@Component({
  selector: 'app-matchpage',
  templateUrl: './matchpage.component.html',
  styleUrls: ['./matchpage.component.scss'],
})
export class MatchpageComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  user_id: any;
  class1: any = 'flex-item activedata';
  class2: any = 'flex-item';
  class3: any = 'flex-item';
  class4: any = 'flex-item';
  filterText: any;
  finaldata: any;
  allId: any[] = [];
  logo: any;
  totalDataCount: number = 0;
  totalFetchrecord: number = 0;
  alldata: any;
  tableData: any = [];
  apiFetchRecordLimit = 10;
  options = [10, 15, 50, 100, 500, 1000];
  page: any = 1;
  collectionSize: any = 10;
  offset = 1;
  pegination_required: boolean = false;
  currentFunction: string = 'getAllData';
  kpiTileConfig: any[] = [
    {
      text: 'All Data',
      iconClass: 'fa-solid fa-users text-primary',
      methodName: 'getAllData',
      selectedStatus: false,
      class: '#AA9711',
    },
    {
      text: 'Recommended Matches Cast',
      iconClass: 'fa-solid fa-users text-primary',
      methodName: 'byCastmatchesforindivisual',
      selectedStatus: false,
      class: '#FF9700',
    },
    {
      text: 'Premium Matches Cast',
      iconClass: 'fa-solid fa-wifi text-success',
      methodName: 'byCastpremimusMatches',
      selectedStatus: false,
      class: '#009788',
    },
    {
      text: 'Free Matches Cast',
      iconClass: 'fa-solid fa-wifi text-success',
      methodName: 'byCastFreeMatches',
      selectedStatus: false,
      class: '#009788',
    },
    {
      text: 'Recommended Matches Other Cast',
      iconClass: 'fa-solid fa-check-circle text-success',
      methodName: 'byOtherCastmatchesforindivisual',
      selectedStatus: false,
      class: '#FF1A0A',
    },
    {
      text: 'Premium Matches Other Cast',
      iconClass: 'fa-solid fa-times-circle text-danger',
      methodName: 'byOtherCastpremimusMatches',
      selectedStatus: false,
      class: '#0E47A1',
    },
    {
      text: 'Free Matches Other Cast',
      iconClass: 'fa-solid fa-times-circle text-danger',
      methodName: 'byOtherCastFreeMatches',
      selectedStatus: false,
      class: '#0E47A1',
    },
  ];
  allIdForpdf: any[] = [];
  gender: any;
  name: any;
  email: any;
  constructor(
    private activatedroute: ActivatedRoute,
    private commonservice: CommonService,
    private AgePipe: AgePipe,
    private router: Router,
    private ApiParameter: ApiParameterScript,
    private branding: BrandingService
  ) {}

  ngOnInit(): void {
    this.allId = [];
    this.activatedroute.params.subscribe((res: any) => {
      let encryptSecretKey = 'Lipun';
      let bytes = CryptoJS.AES.decrypt(res.id, encryptSecretKey);
      let data = JSON.parse(bytes.toString(CryptoJS.enc.Utf8));
      var dataArray = data.split(':');
      // Extract the user ID and gender
      this.user_id = dataArray[0];
      this.gender = dataArray[1];
      let quary = `SELECT user_full_name,user_email FROM user_info WHERE user_id = '${this.user_id}'`;
      this.ApiParameter.fetchDataFormQuery(quary).subscribe((res: any) => {
        if (res.success && res['data'].length > 0) {
          this.name = res['data'][0].user_full_name;
          this.email = res['data'][0].user_email;
        }
      });
      this.loadKpi('getAllData', 0);
    });
    this.icone();
  }
  loadKpi(functionName: string, kpiNum: number) {
    this.kpiTileConfig.forEach((e: any, index: number) => {
      if (kpiNum != index) {
        e.selectedStatus = false;
      }
    });
    this.kpiTileConfig[kpiNum]['selectedStatus'] = true;

    this.currentFunction = functionName;
    this.page = 1;
    this.collectionSize = 10;
    this.pegination_required = true;
    let _this: any = this;
    _this[functionName](0, this.apiFetchRecordLimit);
  }

  getAllData(
    start: number,
    limit: number,
    loadSpecificData: boolean = false,
    search_text?: any
  ) {
    this.pegination_required = true;
    var quary = `SELECT a.*, b.*, COUNT(*) OVER () AS total_count
      FROM user_info AS a
      LEFT JOIN auth_user AS b ON a.user_id = b.auth_ID
      WHERE a.user_gender != '${this.gender}' AND a.user_id != '${this.user_id}'
      AND a.user_status = 'Approved'
      ORDER BY a.user_creation_date_time DESC
      LIMIT ${limit} OFFSET ${start}`;

    if (loadSpecificData) {
      quary = `SELECT a.*, b.*, COUNT(*) OVER () AS total_count
      FROM user_info AS a
      LEFT JOIN auth_user AS b ON a.user_id = b.auth_ID
      WHERE (a.user_id = '${search_text}'
        OR b.auth_ID = '${search_text}'
        OR a.user_fname = '${search_text}'
        OR a.user_lname = '${search_text}')
      AND a.user_gender != '${this.gender}'
      AND a.user_status = 'Approved'
      ORDER BY a.user_creation_date_time DESC`;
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

  userpage(data: any) {
    this.router.navigate(['/user', data]);
  }

  byCastmatchesforindivisual() {
    let data = {
      user_id: this.user_id,
    };
    this.commonservice
      .byCastmatchesforindivisual(data)
      .subscribe((res: any) => {
        if (res.status) {
          this.finaldata = {};
          this.tableData = res['data'];
        } else {
          this.tableData = [];
        }
      });
  }
  byCastpremimusMatches() {
    let data = {
      user_id: this.user_id,
    };
    this.commonservice.byCastpremimusMatches(data).subscribe((res: any) => {
      if (res.status) {
        this.finaldata = {};
        this.tableData = res['data'];
      } else {
        this.tableData = [];
      }
    });
  }
  byOtherCastmatchesforindivisual() {
    let data = {
      user_id: this.user_id,
    };
    this.commonservice
      .byOtherCastmatchesforindivisual(data)
      .subscribe((res: any) => {
        if (res.status) {
          this.finaldata = {};
          this.tableData = res['data'];
        } else {
          this.tableData = [];
        }
      });
  }
  byOtherCastpremimusMatches() {
    let data = {
      user_id: this.user_id,
    };
    this.commonservice
      .byOtherCastpremimusMatches(data)
      .subscribe((res: any) => {
        if (res.status) {
          this.finaldata = {};
          this.tableData = res['data'];

        } else {
          this.tableData = [];
        }
      });
  }
  byCastFreeMatches() {
    let data = {
      user_id: this.user_id,
    };
    this.commonservice.byCastFreeMatches(data).subscribe((res: any) => {
      if (res.status) {
        this.finaldata = {};
        this.tableData = res['data'];

      } else {
        this.tableData = [];
      }
    });
  }

  byOtherCastFreeMatches() {
    let data = {
      user_id: this.user_id,
    };
    this.commonservice.byOtherCastFreeMatches(data).subscribe((res: any) => {
      if (res.status) {
        this.finaldata = {};
        this.tableData = res['data'];

      } else {
        this.tableData = [];
      }
    });
  }

  calculateAge(birthday: Date): number {
    birthday = new Date(birthday);
    const ageDifMs: number = Date.now() - birthday.getTime();
    const ageDate: Date = new Date(ageDifMs);
    return Math.abs(ageDate.getUTCFullYear() - 1970);
  }
  icone() {
    this.ApiParameter.fetchdata('logo_table', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.logo = res['data'][0].image;

      }
    });
  }

  public generatePDF() {
    let count = 0;
    // if (this.allIdForpdf.length > 10) {
    //   Swal.fire({
    //     title: 'Download Limit Reached',
    //     text: 'You can only download 10 PDFs at a time.',
    //     icon: 'warning',
    //     confirmButtonText: 'OK',
    //   });
    // } else {
    // this.allIdForpdf.forEach((id: any) => {
    let param = {
      user_id: this.allIdForpdf,
      filepath: environment.filePath,
    };
    this.commonservice.generatemergepdf(param).subscribe((res: any) => {

      count++;
      saveAs(res, `${(this.branding.snapshot.general.shortName || this.branding.snapshot.general.websiteName || 'profiles').replace(/[^A-Za-z0-9_-]+/g, '-')}-profiles.pdf`);
      if (this.allIdForpdf.length == count) {
        this.ngOnInit();
      }
    });
    // });
    // }
  }
  sendMatches() {
    if (this.allId.length == 0) {
      Swal.fire({
        icon: 'question',
        showCancelButton: true,
        text: 'Select one user',
      });
    } else {
      let param = {
        ids: this.allId,
        sendid: this.user_id,
        filePath: environment.filePath,
      };

      this.commonservice.sendData(param).subscribe((res: any) => {
        if (res.code == 200) {
          Swal.fire({
            icon: 'success',
            text: 'Mail send',
          });
        } else {
          Swal.fire({ icon: 'warning', text: res?.message || 'Something went wrong. Please try again.' });
        }
      });
    }
  }

  checkAll(e: any) {
    let check = document.querySelectorAll('.check');
    this.allId = [];
    this.allIdForpdf = [];
    if (e.target.checked) {
      check.forEach((element: any, key: any) => {
        this.allId.push(parseInt(this.tableData[key].Id));
        this.allIdForpdf.push(this.tableData[key].user_id);
        element.checked = true;
      });
    } else {
      check.forEach((element: any) => {
        this.allId = [];
        this.allIdForpdf = [];
        element.checked = false;
      });
    }


  }
  getId(id: any, e: any, uid: any) {
    if (e.target.checked) {
      this.allId.push(parseInt(id));
      this.allIdForpdf.push(uid);
    } else {
      let index = this.allId.indexOf(parseInt(id));
      let index1 = this.allIdForpdf.indexOf(uid);
      this.allId.splice(index, 1);
      this.allIdForpdf.splice(index1, 1);
      let k = <any>document.getElementById('all');
      k.checked = false;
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
  getSearchText(event: any) {
    this.filterText = event;
  }
  search(search_text: any) {
    let _this: any = this;
    _this[this.currentFunction](0, 10, true, search_text);

    // this.getAllData(0, 10, true, search_text)
  }
  fillter(event: any, start = 0) {
    //this.pegination_required = false;
    //this.currentFunction = 'fillter';

    var query = `SELECT * , COUNT(*) OVER () AS total_count
    FROM user_info
    LEFT JOIN user_religion ON user_info.user_id = user_religion.user_ID
    LEFT JOIN user_locations ON user_info.user_id = user_locations.user_ID
    LEFT JOIN user_family ON user_info.user_id = user_family.user_ID
    LEFT JOIN user_horoscope ON user_info.user_id = user_horoscope.user_id
    LEFT JOIN user_physical_details ON user_info.user_id = user_physical_details.user_ID
    LEFT JOIN user_about ON user_info.user_id = user_about.user_ID
    LEFT JOIN user_diet_hobbies ON user_info.user_id = user_diet_hobbies.user_ID
    LEFT JOIN user_education_occupations ON user_info.user_id = user_education_occupations.user_ID WHERE  ORDER BY user_info.user_creation_date_time DESC`;
    if (event.isqueryGenerated) {
      query = `SELECT *,user_info.user_id AS auth_ID , COUNT(*) OVER () AS total_count
    FROM user_info
    LEFT JOIN user_religion ON user_info.user_id = user_religion.user_ID
    LEFT JOIN user_locations ON user_info.user_id = user_locations.user_ID
    LEFT JOIN user_family ON user_info.user_id = user_family.user_ID
    LEFT JOIN user_horoscope ON user_info.user_id = user_horoscope.user_id
    LEFT JOIN user_physical_details ON user_info.user_id = user_physical_details.user_ID
    LEFT JOIN user_about ON user_info.user_id = user_about.user_ID
    LEFT JOIN user_diet_hobbies ON user_info.user_id = user_diet_hobbies.user_ID
    LEFT JOIN user_education_occupations ON user_info.user_id = user_education_occupations.user_ID
    ${event.whereConditions}  ORDER BY user_info.user_creation_date_time DESC`;
    }



    this.ApiParameter.fetchDataFormQuery(query).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.totalDataCount = res['data'][0].total_count;
        this.totalFetchrecord = start + res['data'].length;
        this.collectionSize =
          Math.ceil(res['data'][0].total_count / this.apiFetchRecordLimit) * 10;

        this.tableData = res['data'];
        this.currentFunction = 'fillter';
      } else {
        this.collectionSize = 1;
        this.tableData = [];
      }
    });
  }
  onpageChnage() {
    let _this: any = this;
    _this[this.currentFunction](
      this.page * this.apiFetchRecordLimit - this.apiFetchRecordLimit,
      this.apiFetchRecordLimit
    );
    this.offset =
      this.page * this.apiFetchRecordLimit - this.apiFetchRecordLimit;
  }
}
