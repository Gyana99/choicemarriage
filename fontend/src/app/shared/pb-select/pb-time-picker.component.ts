import { ChangeDetectionStrategy, ChangeDetectorRef, Component, HostBinding, Input, forwardRef } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Themed time picker (Hour · Minute · AM/PM) built from <pb-select>.
 *
 * Value format is identical to a native <input type="time">: 24-hour "HH:mm"
 * (e.g. "14:05"), so existing API payloads, validators and the timeConversion pipe
 * keep working. Incoming "HH:mm:ss" values from the API are accepted too.
 * Until all three parts are chosen the control value is '' (so `required` applies).
 */
@Component({
  selector: 'pb-time-picker',
  template: `
    <div class="pb-time" role="group" [attr.aria-labelledby]="labelledby" [attr.aria-label]="labelledby ? null : 'Time'">
      <pb-select [inputId]="inputId" aria-label="Hour" placeholder="Hour" [options]="hours"
        [searchable]="false" [panelMinWidth]="96" [ngModel]="hour" [disabled]="disabled"
        (ngModelChange)="set('hour', $event)" (closed)="touch()"></pb-select>
      <span class="pb-time__sep" aria-hidden="true">:</span>
      <pb-select aria-label="Minute" placeholder="Min" [options]="minutes"
        [searchable]="false" [panelMinWidth]="96" [ngModel]="minute" [disabled]="disabled"
        (ngModelChange)="set('minute', $event)" (closed)="touch()"></pb-select>
      <pb-select aria-label="AM or PM" placeholder="AM/PM" [options]="periods"
        [searchable]="false" [panelMinWidth]="96" [ngModel]="period" [disabled]="disabled"
        (ngModelChange)="set('period', $event)" (closed)="touch()"></pb-select>
    </div>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .pb-time {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) minmax(0, 1.1fr);
      align-items: center;
      gap: 8px;
      max-width: 420px;
    }
    .pb-time__sep { font-weight: 700; color: var(--text-secondary); margin: 0 -2px; }
    :host ::ng-deep .pb-select__trigger { padding-left: 14px; padding-right: 12px; gap: 6px; }
    :host(.ng-invalid.ng-touched) ::ng-deep .pb-select__trigger {
      border-color: var(--primary);
      box-shadow: var(--shadow-field), 0 0 0 1px var(--primary);
    }
    @media (max-width: 359.98px) {
      .pb-time { gap: 6px; }
      :host ::ng-deep .pb-select__trigger { padding-left: 10px; padding-right: 8px; font-size: 0.875rem; }
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => PbTimePickerComponent), multi: true }],
})
export class PbTimePickerComponent implements ControlValueAccessor {
  /** id for the first (hour) field so an external <label for> focuses it. */
  @Input() inputId = `pb-time-${Math.random().toString(36).slice(2, 8)}`;
  /** id of the visible label, announced for the whole group. */
  @Input() labelledby: string | null = null;

  readonly hours = Array.from({ length: 12 }, (_, i) => String(i + 1));
  readonly minutes = Array.from({ length: 60 }, (_, i) => pad(i));
  readonly periods = ['AM', 'PM'];

  hour: string | null = null;
  minute: string | null = null;
  period: string | null = null;
  @HostBinding('class.is-disabled') disabled = false;

  private onChange: (v: string) => void = () => {};
  private onTouched: () => void = () => {};

  constructor(private cdr: ChangeDetectorRef) {}

  writeValue(v: any): void {
    const m = typeof v === 'string' ? v.trim().match(/^(\d{1,2}):(\d{2})/) : null;
    if (m) {
      const h24 = Math.min(23, Number(m[1]));
      this.hour = String(h24 % 12 || 12);
      this.minute = pad(Math.min(59, Number(m[2])));
      this.period = h24 >= 12 ? 'PM' : 'AM';
    } else {
      this.hour = this.minute = this.period = null;
    }
    this.cdr.markForCheck();
  }

  registerOnChange(fn: any): void { this.onChange = fn; }
  registerOnTouched(fn: any): void { this.onTouched = fn; }
  setDisabledState(d: boolean): void { this.disabled = d; this.cdr.markForCheck(); }

  set(part: 'hour' | 'minute' | 'period', value: string): void {
    this[part] = value;
    // Sensible defaults once an hour is picked, so one choice can complete the time.
    if (part === 'hour') {
      if (!this.minute) this.minute = '00';
      if (!this.period) this.period = 'AM';
    }
    this.onChange(this.value);
    this.cdr.markForCheck();
  }

  touch(): void { this.onTouched(); }

  /** 24-hour "HH:mm", or '' until the time is complete. */
  private get value(): string {
    if (!this.hour || !this.minute || !this.period) return '';
    const h12 = Number(this.hour) % 12;
    const h24 = this.period === 'PM' ? h12 + 12 : h12;
    return `${pad(h24)}:${this.minute}`;
  }
}
