import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { FormControl } from '@angular/forms';

let nextId = 0;

/**
 * Password field: lock icon, registration-style input, accessible Show/Hide toggle (own state per
 * field, hidden by default, never clears or submits), and a slot for the field's messages.
 * The value only lives in the given FormControl — nothing is stored or logged.
 */
@Component({
  selector: 'pb-password-input',
  template: `
    <div class="pb-pw" [class.is-invalid]="invalid">
      <label class="pb-label" [for]="id">{{ label }} <span class="pb-req" aria-hidden="true">*</span></label>
      <div class="pb-pw__box">
        <i class="fa-solid fa-lock pb-pw__lock" aria-hidden="true"></i>
        <input class="pb-field pb-pw__input" [id]="id" [type]="visible ? 'text' : 'password'" [formControl]="control"
          [attr.autocomplete]="autocomplete" [attr.placeholder]="placeholder" spellcheck="false" autocapitalize="off"
          [attr.aria-invalid]="invalid || null" [attr.aria-describedby]="describedBy || null" />
        <button type="button" class="pb-pw__toggle" (click)="visible = !visible" [attr.aria-pressed]="visible"
          [attr.aria-label]="(visible ? 'Hide ' : 'Show ') + label.toLowerCase()" [attr.aria-controls]="id">
          <i [class]="visible ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye'" aria-hidden="true"></i>
        </button>
      </div>
      <ng-content></ng-content>
    </div>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .pb-pw { display: grid; gap: 6px; min-width: 0; }
    .pb-pw .pb-label { margin: 0; }
    .pb-req { color: var(--primary); }
    .pb-pw__box { position: relative; }
    .pb-pw__input { padding-left: 44px; padding-right: 52px; }
    .pb-pw__lock { position: absolute; left: 16px; top: 50%; transform: translateY(-50%); color: var(--primary); pointer-events: none; }
    .pb-pw__toggle {
      position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
      display: grid; place-items: center; width: 42px; height: 42px; border: 0; border-radius: 50%;
      background: transparent; color: var(--text-secondary); cursor: pointer;
    }
    .pb-pw__toggle:hover { background: rgba(251, 238, 240, 0.9); color: var(--primary); }
    .pb-pw__toggle:focus-visible { outline: 3px solid var(--focus-color); outline-offset: 0; }
    .is-invalid .pb-pw__input { box-shadow: var(--shadow-field), 0 0 0 2px rgba(189, 38, 60, 0.55); }
  `],
  changeDetection: ChangeDetectionStrategy.Default,
})
export class PbPasswordInputComponent {
  @Input() control!: FormControl;
  @Input() label = 'Password';
  @Input() autocomplete: 'current-password' | 'new-password' = 'current-password';
  @Input() placeholder = '';
  @Input() invalid = false;
  @Input() describedBy = '';
  readonly id = `pb-pw-${++nextId}`;
  visible = false;
}
