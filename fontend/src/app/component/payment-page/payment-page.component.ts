import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { forkJoin, of, Subscription } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';
import {
  MembershipTheme,
  assignThemes,
  discountPercent,
  inr,
  payableAmount,
  planDescription,
  planName,
  themeForSingle,
  themeVars,
} from 'src/app/shared/pb-membership/membership-theme';

/**
 * /subscription/payment/:plan_id — `plan_id` is membership_plan.membership_plan_id.
 *
 * Payment is MANUAL (unchanged): the member pays the UPI QR from the `barcode` table, then sends
 * the screenshot to the team (phone / WhatsApp / e-mail from the site config) or uploads it on
 * /v1/upload_payment_slip. The team activates the plan; nothing here activates anything.
 */
@Component({
  selector: 'app-payment-page',
  templateUrl: './payment-page.component.html',
  styleUrls: ['./payment-page.component.scss'],
})
export class PaymentPageComponent implements OnInit, OnDestroy {
  state: 'loading' | 'error' | 'notfound' | 'ready' = 'loading';
  planInformation: any;
  theme: MembershipTheme | null = null;
  vars: Record<string, string> = {};

  // pricing (same formula the page always used; no server-side total exists)
  name = '';
  amount = '';
  discount = 0;
  discountAmount = '';
  payable = '';

  // UPI / QR (from the `barcode` table)
  qrcode = '';
  qrFailed = false;
  upiName: any;
  upiid: any;
  copied = false;

  phone_no: any;
  gmail_id: any;
  whatsapp_no: any;

  private planId = '';
  private paramSub?: Subscription;
  private loadSub?: Subscription;
  private copyTimer: any;

  constructor(
    private AppService: AppService,
    private ApiParameterScript: ApiParameterScript,
    private api: ApiService,
    private router: ActivatedRoute
  ) {}

  ngOnInit(): void {
    const social = this.AppService.appConfig?.socialMediaList || {};
    this.phone_no = social.phone_no;
    this.gmail_id = social.gmail_id;
    this.whatsapp_no = social.whatsapp_no;
    this.paramSub = this.router.params.subscribe((p: any) => {
      this.planId = String(p.plan_id || '');
      this.load();
    });
  }

  ngOnDestroy(): void {
    this.paramSub?.unsubscribe();
    this.loadSub?.unsubscribe();
    clearTimeout(this.copyTimer);
  }

  get whatsappLink(): string {
    const n = String(this.whatsapp_no || '').replace(/[^\d]/g, '');
    const text = `Hi, I have paid ${this.payable} for the ${this.name} membership plan. Sharing the payment screenshot.`;
    return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : '';
  }

  load() {
    this.loadSub?.unsubscribe();
    this.state = 'loading';
    this.qrFailed = false;
    // same plan lookup as before (active plans only)
    const plan$ = this.ApiParameterScript.fetchdata('membership_plan', {
      projection: ['*'],
      whereConditions: { membership_plan_id: this.planId, membership_plan_status: 1 },
    });
    const qr$ = this.ApiParameterScript.fetchdata('barcode', { projection: ['*'], whereConditions: { status: 1 } }).pipe(
      catchError(() => of(null))
    );
    // only to give the plan the same colour as on the plans page
    const all$ = this.api.getAllData().pipe(catchError(() => of(null)));

    this.loadSub = forkJoin([plan$, qr$, all$]).subscribe({
      next: ([planRes, qrRes, allRes]: any[]) => {
        const plan = planRes?.success && planRes.data?.length ? planRes.data[0] : null;
        if (!plan) {
          this.state = 'notfound';
          return;
        }
        this.planInformation = plan;
        const all = allRes?.success && Array.isArray(allRes.message) ? allRes.message : [];
        this.theme = all.some((x: any) => String(x.membership_plan_id) === String(plan.membership_plan_id))
          ? assignThemes(all)[plan.membership_plan_id]
          : themeForSingle(plan);
        this.vars = themeVars(this.theme);

        // "Gold – Gold Plus 6 months" when the admin note tells two plans of the same type apart
        const note = planDescription(plan);
        this.name = planName(plan) + (note ? ' – ' + note : '');
        const base = Number(plan.membership_plan_amount) || 0;
        this.amount = inr(base);
        this.discount = discountPercent(plan);
        const pay = payableAmount(plan);
        this.discountAmount = inr(base - pay);
        this.payable = inr(pay);

        const row = qrRes?.success && qrRes.data?.length ? qrRes.data[0] : null;
        this.qrcode = row?.image ? this.AppService.getFilePath() + 'barcode/' + row.image : '';
        this.upiName = row?.name || '';
        this.upiid = row?.upi || '';
        this.state = 'ready';
      },
      error: () => (this.state = 'error'),
    });
  }

  copyUpi() {
    if (!this.upiid) return;
    const done = () => {
      this.copied = true;
      clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => (this.copied = false), 2000);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(String(this.upiid)).then(done, () => {});
  }
}
