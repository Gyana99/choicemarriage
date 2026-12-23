import { Injectable } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';
import Swal, { SweetAlertIcon } from 'sweetalert2';

/**
 * One way to ask, confirm and report in the admin panel (SweetAlert2, admin colours).
 *
 * confirmAction() is the pattern for anything that changes data:
 *   1. the question is shown; Cancel / Esc / clicking outside does nothing at all;
 *   2. on confirm the request runs inside the popup (spinner, buttons disabled, no second click);
 *   3. a refusal from the server or a network error is shown in the same popup, which stays open
 *      so the admin can retry or cancel;
 *   4. only a confirmed success resolves with the server's answer.
 * Existing Swal.fire calls elsewhere keep working; they pick up the same colours from styles.scss.
 */
export interface ConfirmOptions {
  title: string;
  text?: string;
  html?: string;
  icon?: SweetAlertIcon;
  confirmText?: string;
  cancelText?: string;
  /** Red confirm button for destructive actions. */
  danger?: boolean;
  /** Ask for remarks; `required` refuses an empty value. */
  remarks?: 'required' | 'optional';
  remarksLabel?: string;
  /** The request to run after confirmation. It receives the remarks, when asked. */
  action: (remarks: string) => Observable<any> | Promise<any>;
  /** Success popup after the request; false = a short toast only. */
  successTitle?: string | false;
  successText?: (res: any) => string;
}

@Injectable({ providedIn: 'root' })
export class AdminAlertService {
  private readonly base = {
    buttonsStyling: true,
    reverseButtons: true,
    focusCancel: false,
    customClass: { popup: 'pb-swal', confirmButton: 'pb-swal-confirm', cancelButton: 'pb-swal-cancel' },
  };

  /** Asks, runs the request on confirm, and resolves with its answer (null when cancelled). */
  async confirmAction(o: ConfirmOptions): Promise<any | null> {
    const result = await Swal.fire({
      ...this.base,
      title: o.title,
      text: o.html ? undefined : o.text,
      html: o.html,
      icon: o.icon || (o.danger ? 'warning' : 'question'),
      showCancelButton: true,
      confirmButtonText: o.confirmText || 'Yes, continue',
      cancelButtonText: o.cancelText || 'Cancel',
      customClass: { ...this.base.customClass, confirmButton: o.danger ? 'pb-swal-confirm pb-swal-danger' : 'pb-swal-confirm' },
      input: o.remarks ? 'textarea' : undefined,
      inputLabel: o.remarks ? o.remarksLabel || (o.remarks === 'required' ? 'Remarks (required)' : 'Remarks (optional)') : undefined,
      inputPlaceholder: o.remarks ? 'Write the reason…' : undefined,
      inputAttributes: o.remarks ? { maxlength: '500', 'aria-label': 'Remarks' } : undefined,
      inputValidator: o.remarks === 'required' ? (v: string) => (!v || !v.trim() ? 'Please enter the remarks.' : null) : undefined,
      showLoaderOnConfirm: true,
      allowOutsideClick: () => !Swal.isLoading(),
      allowEscapeKey: () => !Swal.isLoading(),
      preConfirm: async (value: any) => {
        const remarks = typeof value === 'string' ? value.trim() : '';
        try {
          const out = o.action(remarks);
          const res = out instanceof Promise ? await out : await firstValueFrom(out as Observable<any>);
          if (res && (res.success === false || res.status === false)) {
            Swal.showValidationMessage(this.messageOf(res));
            return false;
          }
          return res ?? {};
        } catch (err) {
          Swal.showValidationMessage(this.messageOf(err));
          return false;
        }
      },
    });
    if (!result.isConfirmed) return null;
    const res = result.value;
    const text = o.successText ? o.successText(res) : this.messageOf(res, 'Done.');
    if (o.successTitle === false) this.toast('success', text);
    else await this.success(o.successTitle || 'Done', text);
    return res;
  }

  /** A yes / no question with no request behind it (leave the page, clear a form). */
  async ask(o: { title: string; text?: string; confirmText?: string; cancelText?: string; danger?: boolean }): Promise<boolean> {
    const r = await Swal.fire({
      ...this.base,
      title: o.title,
      text: o.text,
      icon: o.danger ? 'warning' : 'question',
      showCancelButton: true,
      confirmButtonText: o.confirmText || 'Yes',
      cancelButtonText: o.cancelText || 'Cancel',
      customClass: { ...this.base.customClass, confirmButton: o.danger ? 'pb-swal-confirm pb-swal-danger' : 'pb-swal-confirm' },
    });
    return r.isConfirmed;
  }

  success(title: string, text?: string) {
    return Swal.fire({ ...this.base, icon: 'success', title, text, timer: 2600, timerProgressBar: true });
  }

  error(title: string, errOrText?: any) {
    return Swal.fire({ ...this.base, icon: 'error', title, text: typeof errOrText === 'string' ? errOrText : this.messageOf(errOrText) });
  }

  warning(title: string, text?: string) {
    return Swal.fire({ ...this.base, icon: 'warning', title, text });
  }

  info(title: string, text?: string) {
    return Swal.fire({ ...this.base, icon: 'info', title, text });
  }

  toast(icon: SweetAlertIcon, title: string) {
    return Swal.fire({ toast: true, position: 'top-end', icon, title, showConfirmButton: false, timer: 2400, timerProgressBar: true });
  }

  /** A readable message from a server answer, an HTTP error or anything else. */
  messageOf(x: any, fallback = 'Something went wrong. Please try again.'): string {
    if (!x) return fallback;
    if (x instanceof HttpErrorResponse) {
      if (x.status === 0) return 'The server could not be reached. Check your connection and try again.';
      if (x.status === 401) return 'Your session has ended. Please sign in again.';
      if (x.status === 403) return 'You are not allowed to do this.';
      const m = x.error && (x.error.message || x.error.error);
      return typeof m === 'string' && m ? m : `The server answered with an error (${x.status}).`;
    }
    if (typeof x === 'string') return x;
    if (typeof x.message === 'string' && x.message) return x.message.replace(/^ErrorErrorException:\s*/, '');
    return fallback;
  }
}
