import {
  Component,
  OnInit,
  AfterViewInit,
  ViewChildren,
  QueryList,
} from '@angular/core';
import { Router } from '@angular/router';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import Swal from 'sweetalert2';
import { MatCheckbox } from '@angular/material/checkbox';
import { CommonService } from 'src/app/services/common.service';
import { environment } from 'src/environments/environment';

@Component({
  selector: 'app-freeuser',
  templateUrl: './freeuser.component.html',
  styleUrls: ['./freeuser.component.scss'],
})
export class FreeuserComponent implements OnInit {
  alldata: any;
  tableData: any = [];
  filterText: string;
  allId: any[] = [];
  apiFetchRecordLimit = 10;
  options = [10, 15, 50, 100, 500, 1000];
  page: any = 1;
  collectionSize: any = 10;
  offset = 1;
  pegination_required: boolean = false;
  currentFunction: string = 'getAllData';

  totalDataCount: number = 0;
  totalFetchrecord: number = 0;
  membersheepdata: any;
  constructor(
    private ApiParameter: ApiParameterScript,
    private router: Router,
    private commonservice: CommonService
  ) {}

  ngOnInit(): void {
    this.allId = [];
    this.page = 1;
    this.collectionSize = 10;
    let Quary = `SELECT * FROM membership_plan WHERE membership_plan_default = 1`;
    this.ApiParameter.fetchDataFormQuery(Quary).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        
        this.membersheepdata = res['data'][0].membership_plan_type;
        this.getAllData(0, this.collectionSize);
      }
    });
    let check = document.querySelectorAll('.check');
    check.forEach((checkbox: any, key: any) => {
      checkbox.checked = false;
    });
  }
  getAllData(
    start: number,
    limit: number,
    loadSpecificData: boolean = false,
    search_text?: any
  ) {
    let Quary = `select * ,COUNT(*) OVER () AS total_count from user_info
      where user_membership_plan_type = '${this.membersheepdata}'
      ORDER BY user_creation_date_time DESC
      LIMIT ${limit} OFFSET ${start}`;
    if (loadSpecificData) {
      Quary = `select * ,COUNT(*) OVER () AS total_count from user_info
      WHERE (user_id = '${search_text}'
        OR user_phone_no = '${search_text}'
        OR user_whatsapp_no = '${search_text}'
        OR user_id  = '${search_text}'
        OR user_gender = '${search_text}')
      AND user_membership_plan_type = '${this.membersheepdata}'`;
    }
    

    this.ApiParameter.fetchDataFormQuery(Quary).subscribe((res: any) => {
      
      if (res.success && res['data'].length > 0) {
        this.totalDataCount = res['data'][0].total_count;
        this.totalFetchrecord = start + res['data'].length;
        this.collectionSize =
          Math.ceil(res['data'][0].total_count / this.apiFetchRecordLimit) * 10;
        this.tableData = res['data'];
        
      } else {
        this.tableData = [];
      }
    });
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
  changepaginetdata(event: any) {
    this.page = 1;
    this.offset = 1;
    this.pegination_required = true;
    this.apiFetchRecordLimit = Number(event.target.value);
    let _this: any = this;
    _this[this.currentFunction](0, Number(event.target.value));
  }
  checkAll(e: any) {
    let check = document.querySelectorAll('.check');
    

    this.allId = [];
    if (e.target.checked) {
      check.forEach((checkbox: any, key: any) => {
        

        this.allId.push(this.tableData[key].user_email);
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
      this.allId.push(id);
    } else {
      let index = this.allId.indexOf(id);
      this.allId.splice(index, 1);
      let k = <any>document.getElementById('all');
      k.checked = false;
    }
    
  }
  sendMail() {
    if (this.allId.length == 0) {
      Swal.fire({
        icon: 'question',
        showCancelButton: true,
        text: 'Select one user',
      });
    } else {
      let param = {
        mailIds: this.allId,
        filepath: environment.filePath,
      };
      

      this.commonservice.freeMail(param).subscribe(() => {
        Swal.fire({
          icon: 'success',
          text: 'Mail sent',
        }).then(() => {
          this.ngOnInit();
        });
      });
    }
  }
}
