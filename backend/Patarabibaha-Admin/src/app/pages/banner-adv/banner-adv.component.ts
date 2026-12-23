import { Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { CommonService } from 'src/app/services/common.service';
import * as moment from 'moment';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import Swal from 'sweetalert2';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { readImageFile } from 'src/app/script/image-file';
import { environment } from 'src/environments/environment';

/** Positions (advertisement.type) and where the public site shows them. */
export const AD_POSITIONS = [
  { value: 1, label: 'Top on Success story', where: 'Home page – banner slider above “How it works”' },
  { value: 2, label: 'Top on Footer', where: 'Home page – banner slider above the footer' },
  { value: 3, label: 'After Login', where: 'Member area – Find Matches page' },
];

@Component({
  selector: 'app-banner-adv',
  templateUrl: './banner-adv.component.html',
  styleUrls: ['./banner-adv.component.scss'],
})
export class BannerAdvComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;
  @ViewChild('fileUpload') fileUpload?: ElementRef<HTMLInputElement>;
  @ViewChild('formTop') formTop?: ElementRef<HTMLElement>;

  readonly positions = AD_POSITIONS;
  filepath: string = environment.filePath + 'storage/Advertisement/banner/';

  // ---- form ----
  /** id of the advertisement being edited; null = creating a new one */
  editingId: number | null = null;
  editingImage = '';
  type: any = '';
  title = '';
  redirectUrl = '';
  sortOrder: number = 0;
  startDate = '';
  expierDate = '';
  publishNow = true;
  public imageSrc: string = '';
  isGlobal: boolean = false;
  isCityWise: boolean = false;
  global: any = 0;
  country: any = null;
  state: any = null;
  city: any[] = [];
  countrydata: any;
  sataedata: any[] = [];
  citydata: any[] = [];
  minDate: string;
  saving = false;

  // ---- list ----
  filterText: any;
  collectionSize: number = 0;
  page: number = 1;
  totalFetchrecord: number = 0;
  tableData: any = [];
  allId: any[] = [];
  apiFetchRecordLimit = 10;
  options = [10, 15, 50, 100, 500, 1000];
  offset = 1;
  pegination_required: boolean = false;
  currentFunction: string = 'showAdvertisement';
  totalDataCount: number = 0;

  constructor(
    private CommonService: CommonService,
    private ApiParameter: ApiParameterScript
  ) {}

  ngOnInit(): void {
    this.minDate = moment().format('YYYY-MM-DD');
    this.resetForm();
    this.showAdvertisement(0, this.apiFetchRecordLimit);
    this.getCountry();
  }

  // ------------------------------------------------------------------ form

  resetForm(): void {
    this.editingId = null;
    this.editingImage = '';
    this.imageSrc = '';
    this.type = '';
    this.title = '';
    this.redirectUrl = '';
    this.sortOrder = 0;
    this.startDate = '';
    this.expierDate = '';
    this.publishNow = true;
    this.city = [];
    this.state = null;
    this.country = null;
    this.isGlobal = false;
    this.isCityWise = false;
    this.global = 0;
    if (this.fileUpload?.nativeElement) this.fileUpload.nativeElement.value = '';
  }

  onGlobalChange(): void {
    if (this.isGlobal) {
      this.global = 1;
      this.isCityWise = false;
    }
  }
  onCityWiseChange(): void {
    if (this.isCityWise) {
      this.global = 0;
      this.isGlobal = false;
    }
  }
  handleInputChange(e: any) {
    readImageFile(e, (dataUrl) => {
      this.imageSrc = dataUrl;
    });
  }

  /** Same rule as the API: http(s) URL or a path of this site such as /membership. */
  private redirectUrlValid(v: string): boolean {
    const s = (v || '').trim();
    if (!s) return true;
    if (/^\/(?![\/\\])/.test(s)) return !/[\s<>"']/.test(s);
    try {
      const u = new URL(s);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }

  private validate(): string | null {
    if (!this.editingId && !this.imageSrc) return 'Please upload an advertisement image';
    if (!this.type) return 'Please select the position';
    if (!this.expierDate) return 'Please select the expiry date';
    if (this.startDate && this.startDate > this.expierDate) return 'Start date must be on or before the expiry date';
    if (!this.redirectUrlValid(this.redirectUrl)) return 'Redirect URL must start with http://, https:// or / (a page of this site)';
    const order = Number(this.sortOrder);
    if (!Number.isInteger(order) || order < 0 || order > 9999) return 'Display order must be a whole number from 0 to 9999';
    if (!(this.isCityWise || this.isGlobal)) return 'Select Global or City-wise';
    if (this.isCityWise) {
      if (!this.country) return 'Please select the country';
      if (!this.state) return 'Please select the state';
      if (!this.city?.length) return 'Please select at least one city';
    }
    return null;
  }

  submit() {
    const error = this.validate();
    if (error) {
      Swal.fire({ icon: 'warning', text: error });
      return;
    }
    const cityWise = this.isCityWise;
    const payload: any = {
      type: Number(this.type),
      title: this.title.trim(),
      redirect_url: this.redirectUrl.trim(),
      sort_order: Number(this.sortOrder) || 0,
      start_date: this.startDate || '',
      expirydate: this.expierDate,
      global: cityWise ? 0 : 1,
      country: cityWise ? this.country : '',
      state: cityWise ? this.state : '',
      city: cityWise ? this.city.map((c: any) => (typeof c === 'string' ? c : c.city_name)) : [],
      status: this.publishNow ? 1 : 0,
    };
    let request;
    if (this.editingId) {
      payload.id = this.editingId;
      if (this.imageSrc) payload.image = this.imageSrc;
      request = this.CommonService.bannerAdvUpdate(payload);
    } else {
      payload.image = this.imageSrc;
      payload.date = moment().toISOString();
      request = this.CommonService.bannerAdv(payload);
    }
    this.saving = true;
    this.blockUI.start('Saving...');
    request.subscribe({
      next: (res: any) => {
        this.saving = false;
        this.blockUI.stop();
        if (res?.success) {
          Swal.fire({ icon: 'success', text: this.editingId ? 'Advertisement updated' : 'Advertisement added' }).then(() => this.ngOnInit());
        } else {
          Swal.fire({ icon: 'error', text: res?.message || 'Could not save the advertisement' });
        }
      },
      error: (err: any) => {
        this.saving = false;
        this.blockUI.stop();
        Swal.fire({ icon: 'error', text: err?.error?.message || err?.error?.error || 'Could not save the advertisement' });
      },
    });
  }

  edit(ad: any) {
    this.resetForm();
    this.editingId = Number(ad.id);
    this.editingImage = ad.image || '';
    this.type = String(ad.type ?? '');
    this.title = ad.title || '';
    this.redirectUrl = ad.redirect_url || '';
    this.sortOrder = Number(ad.sort_order) || 0;
    this.startDate = ad.start_date ? String(ad.start_date).slice(0, 10) : '';
    this.expierDate = ad.expirydate ? String(ad.expirydate).slice(0, 10) : '';
    this.publishNow = Number(ad.status) === 1;
    if (Number(ad.global) === 1) {
      this.isGlobal = true;
      this.global = 1;
    } else {
      this.isCityWise = true;
      this.global = 0;
      this.country = ad.country || null;
      this.state = ad.state || null;
      if (this.country) this.selectState(this.country, false);
      if (this.state) this.selectCity(this.state, false);
      this.city = this.cityList(ad).map((name) => ({ city_name: name }));
    }
    setTimeout(() => this.formTop?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  view(ad: any) {
    const esc = (s: any) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
    const link = ad.redirect_url ? `<a href="${esc(ad.redirect_url)}" target="_blank" rel="noopener">${esc(ad.redirect_url)}</a>` : '—';
    Swal.fire({
      title: esc(ad.title) || 'Advertisement #' + ad.id,
      imageUrl: this.filepath + ad.image,
      imageAlt: ad.title || 'Advertisement',
      width: 720,
      html: `<table class="table table-sm text-start mb-0">
        <tr><th>Position</th><td>${esc(this.positionLabel(ad.type))}</td></tr>
        <tr><th>Shown on</th><td>${esc(this.positionWhere(ad.type))}</td></tr>
        <tr><th>Redirect URL</th><td style="word-break:break-all">${link}</td></tr>
        <tr><th>Display order</th><td>${esc(ad.sort_order ?? 0)}</td></tr>
        <tr><th>Valid</th><td>${esc(ad.start_date || ad.created_At?.slice(0, 10) || '')} → ${esc(ad.expirydate)}</td></tr>
        <tr><th>Status</th><td>${Number(ad.status) === 1 ? 'Published' : 'Not published'}</td></tr>
        <tr><th>Audience</th><td>${Number(ad.global) === 1 ? 'Global' : esc(this.cityList(ad).join(', '))}</td></tr>
      </table>`,
    });
  }

  toggleStatus(ad: any) {
    const next = Number(ad.status) === 1 ? 0 : 1;
    this.CommonService.bannerAdvUpdate({ id: ad.id, status: next }).subscribe({
      next: (res: any) => {
        if (res?.success) {
          ad.status = next;
        } else {
          Swal.fire({ icon: 'error', text: res?.message || 'Could not change the status' });
        }
      },
      error: (err: any) => Swal.fire({ icon: 'error', text: err?.error?.message || 'Could not change the status' }),
    });
  }

  positionLabel(type: any): string {
    return this.positions.find((p) => p.value == type)?.label || 'Unknown';
  }
  positionWhere(type: any): string {
    return this.positions.find((p) => p.value == type)?.where || '';
  }
  cityList(ad: any): string[] {
    if (!ad?.city) return [];
    try {
      const list = JSON.parse(ad.city);
      return Array.isArray(list) ? list.filter((c: any) => typeof c === 'string' && c) : [];
    } catch {
      return String(ad.city).split(',').map((s) => s.trim()).filter(Boolean);
    }
  }

  // ------------------------------------------------------------------ bulk actions

  private bulkStatus(status: 0 | 1, label: string) {
    if (this.allId.length == 0) {
      Swal.fire('Warning', 'Please select any record', 'warning');
      return;
    }
    Swal.fire({ icon: 'question', text: `Do you want to ${label}`, showCancelButton: true }).then((r: any) => {
      if (!r.isConfirmed) return;
      this.ApiParameter.makeActinForMultipulData('advertisement', {
        data: { status },
        type: label,
        whereConditions: this.allId,
      }).subscribe((res: any) => {
        if (res.success) {
          Swal.fire({ icon: 'success', text: label }).then(() => this.ngOnInit());
        } else {
          Swal.fire({ icon: 'warning', text: res.message });
        }
      });
    });
  }
  publishuser() {
    this.bulkStatus(1, 'Publish');
  }
  unpublishuser() {
    this.bulkStatus(0, 'Unpublish');
  }
  deletedata() {
    if (this.allId.length == 0) {
      Swal.fire('Warning', 'Please select any record', 'warning');
      return;
    }
    Swal.fire({
      icon: 'question',
      text: `Delete ${this.allId.length} advertisement(s)? The banner image files are removed as well.`,
      showCancelButton: true,
    }).then((r: any) => {
      if (!r.isConfirmed) return;
      this.CommonService.bannerAdvDelete({ whereConditions: this.allId }).subscribe({
        next: (res: any) => {
          if (res.success) {
            Swal.fire({ icon: 'success', text: 'Deleted' }).then(() => this.ngOnInit());
          } else {
            Swal.fire({ icon: 'warning', text: res.message });
          }
        },
        error: (err: any) => Swal.fire({ icon: 'error', text: err?.error?.message || 'Could not delete' }),
      });
    });
  }
  checkAll(e: any) {
    const check = document.querySelectorAll<HTMLInputElement>('.check');
    this.allId = [];
    check.forEach((checkbox, key) => {
      checkbox.checked = e.target.checked;
      if (e.target.checked && this.tableData[key]) this.allId.push(parseInt(this.tableData[key].id));
    });
  }
  getId(id: any, e: any) {
    if (e.target.checked) {
      this.allId.push(parseInt(id));
    } else {
      const index = this.allId.indexOf(parseInt(id));
      if (index > -1) this.allId.splice(index, 1);
      const k = <any>document.getElementById('all');
      if (k) k.checked = false;
    }
  }

  // ------------------------------------------------------------------ list

  private sqlText(v: any): string {
    return String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[%_]/g, '\\$&');
  }

  showAdvertisement(start: number, limit: number, loadSpecificData: boolean = false, search_text?: any) {
    this.pegination_required = true;
    this.allId = [];
    let quary = `SELECT *, COUNT(*) OVER () AS total_count
        FROM advertisement
        ORDER BY type ASC, sort_order ASC, id DESC
        LIMIT ${Number(limit) || 10} OFFSET ${Number(start) || 0}`;

    if (loadSpecificData) {
      const s = this.sqlText(search_text);
      quary = `SELECT *, COUNT(*) OVER () AS total_count
       FROM advertisement
          WHERE country LIKE '%${s}%'
             OR state LIKE '%${s}%'
             OR city LIKE '%${s}%'
             OR title LIKE '%${s}%'
             OR redirect_url LIKE '%${s}%'
          ORDER BY type ASC, sort_order ASC, id DESC`;
    }

    this.blockUI.start('Loading...');
    this.ApiParameter.fetchDataFormQuery(quary).subscribe({
      next: (res: any) => {
        this.blockUI.stop();
        if (res.success && res['data'].length > 0) {
          this.totalDataCount = res['data'][0].total_count;
          this.totalFetchrecord = start + res['data'].length;
          this.collectionSize = Math.ceil(res['data'][0].total_count / this.apiFetchRecordLimit) * 10;
          this.tableData = res['data'];
        } else {
          this.collectionSize = 1;
          this.totalDataCount = 0;
          this.totalFetchrecord = 0;
          this.tableData = [];
        }
      },
      error: () => {
        this.blockUI.stop();
        this.tableData = [];
      },
    });
  }
  getSearchText(event: any) {
    this.filterText = event;
  }
  search(search_text: any) {
    let _this: any = this;
    _this[this.currentFunction](0, 10, true, search_text);
  }
  fillter(event: any) {}
  changepaginetdata(event: any) {
    this.page = 1;
    this.offset = 1;
    this.pegination_required = true;
    this.apiFetchRecordLimit = Number(event.target.value);
    let _this: any = this;
    _this[this.currentFunction](0, Number(event.target.value));
  }
  onpageChnage() {
    let _this: any = this;
    _this[this.currentFunction](this.page * this.apiFetchRecordLimit - this.apiFetchRecordLimit, this.apiFetchRecordLimit);
    this.offset = this.page * this.apiFetchRecordLimit - this.apiFetchRecordLimit;
  }

  // ------------------------------------------------------------------ location lookups

  getCountry() {
    this.ApiParameter.fetchDataFormQuery(`SELECT name FROM country`).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) this.countrydata = res['data'];
    });
  }
  selectState(country: any, reset = true) {
    if (reset) {
      this.state = null;
      this.city = [];
      this.citydata = [];
    }
    this.sataedata = [];
    if (!country) return;
    this.ApiParameter.fetchDataFormQuery(`SELECT name FROM state where country_name = '${this.sqlText(country)}'`).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) this.sataedata = res['data'];
    });
  }
  selectCity(state: any, reset = true) {
    if (reset) this.city = [];
    this.citydata = [];
    if (!state) return;
    this.ApiParameter.fetchDataFormQuery(`SELECT city_name FROM city where state_name = '${this.sqlText(state)}'`).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.citydata = res['data'];
        // keep the edited ad's selection pointing at the option objects so p-multiSelect shows it
        if (this.city.length) {
          const names = this.city.map((c: any) => c.city_name);
          this.city = this.citydata.filter((c: any) => names.includes(c.city_name)).concat(
            names.filter((n: string) => !this.citydata.some((c: any) => c.city_name === n)).map((n: string) => ({ city_name: n }))
          );
        }
      }
    });
  }
  getDaysLeft(expirydate: string): number {
    if (!expirydate) return 0;
    const end = moment(String(expirydate).slice(0, 10), 'YYYY-MM-DD').endOf('day');
    return Math.ceil(end.diff(moment(), 'days', true));
  }
}
