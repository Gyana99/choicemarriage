import {
  Component,
  OnInit,
  ChangeDetectorRef,
} from '@angular/core';
import { ApiParameterScript } from 'src/app/script/api-parameter';

@Component({
  selector: 'app-onlineuser',
  templateUrl: './onlineuser.component.html',
  styleUrls: ['./onlineuser.component.scss'],
})
export class OnlineuserComponent implements OnInit {
  tableData: any = [];
  filterText: string;
  apiFetchRecordLimit = 10;
  options = [10, 15, 50, 100, 500, 1000];
  page: any = 1;
  collectionSize: any = 10;
  offset = 1;
  pegination_required: boolean = false;
  currentFunction: string = 'getAllData';
  totalDataCount: number = 0;
  totalFetchrecord: number = 0;
  constructor(
    private ApiParameter: ApiParameterScript,
    private cdr: ChangeDetectorRef // ChangeDetectorRef added
  ) {}

  ngOnInit(): void {
    this.page = 1;
    this.getAllData(0, this.apiFetchRecordLimit);
  }
  getAllData(
    start: number,
    limit: number,
    loadSpecificData: boolean = false,
    search_text?: any
  ) {
    this.pegination_required = true;
    let quary = `SELECT a.*, b.*, COUNT(*) OVER () AS total_count
      FROM user_info AS a
      LEFT JOIN auth_user AS b ON a.user_id = b.auth_ID
      WHERE a.online_status = 1
      ORDER BY a.user_creation_date_time DESC
      LIMIT ${limit} OFFSET ${start}`;
    if (loadSpecificData) {
      quary = `SELECT a.*, b.*, COUNT(*) OVER () AS total_count
               FROM user_info AS a
                LEFT JOIN auth_user AS b ON a.user_id = b.auth_ID
               WHERE (a.user_id = '${search_text}'
                 OR b.auth_ID = '${search_text}'
                 OR a.user_fname = '${search_text}'
                 OR a.user_lname = '${search_text}'
                 OR a.user_gender = '${search_text}')
               AND a.online_status = 1`;
    }


    this.ApiParameter.fetchDataFormQuery(quary).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.totalDataCount = res['data'][0].total_count;
        this.totalFetchrecord = start + res['data'].length;
        this.collectionSize =
          Math.ceil(res['data'][0].total_count / this.apiFetchRecordLimit) * 10;
        this.tableData = res['data'];

        this.cdr.detectChanges(); // Manually trigger change detection
      } else {
        this.collectionSize = 1;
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
}
