import {
  ComponentRef, Directive, DoCheck, ElementRef, NgZone, OnDestroy, OnInit, Renderer2, ViewContainerRef,
} from '@angular/core';
import { PbSelectComponent } from './pb-select.component';

interface NativeOption { value: string; label: string; disabled: boolean; hidden?: boolean; }

/** Classes that give the native <select> its field look; the themed trigger has its own. */
const FIELD_CLASSES = ['form-control', 'form-select', 'form-control-sm', 'form-select-sm', 'pb-field', 'custom-select'];
/** Angular state classes mirrored from the <select> so validation styling keeps working. */
const STATE_CLASSES = ['ng-invalid', 'ng-valid', 'ng-touched', 'ng-untouched', 'ng-dirty', 'ng-pristine', 'is-invalid', 'is-valid'];

/**
 * Upgrades every single-value native <select> on the site to the themed `pb-select`
 * dropdown, without touching the templates.
 *
 * The real <select> stays in the DOM (visually hidden), so `ngModel`, `formControlName`,
 * validators, `(change)="…$event.target.value"` and `#ref.value` all keep working:
 *  - options, labels, disabled state and the current value are read from the <select>;
 *  - picking an option sets `select.value` and dispatches native `input` + `change` events;
 *  - closing the panel dispatches `blur`, so Angular marks the control as touched.
 *
 * Opt out on a specific element with the `pbNative` attribute.
 */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'select:not([multiple]):not([pbNative])',
})
export class PbNativeSelectDirective implements OnInit, DoCheck, OnDestroy {
  private ref?: ComponentRef<PbSelectComponent>;
  private observer?: MutationObserver;
  private lastValue: string | null = null;
  private lastDisabled: boolean | null = null;
  private lastClass = '';
  private lastHidden: boolean | null = null;
  private removeFocusListener?: () => void;

  constructor(
    private el: ElementRef<HTMLSelectElement>,
    private vcr: ViewContainerRef,
    private renderer: Renderer2,
    private zone: NgZone,
  ) {}

  private get select(): HTMLSelectElement { return this.el.nativeElement; }

  ngOnInit(): void {
    const select = this.select;
    // Rendered right after the <select> (a directive's ViewContainerRef inserts as a sibling).
    this.ref = this.vcr.createComponent(PbSelectComponent);
    const host: HTMLElement = this.ref.location.nativeElement;
    const cmp = this.ref.instance;

    // Let the parent component's scoped styles (e.g. `.pb-field--code`) reach the new host.
    Array.from(select.attributes)
      .filter((a) => a.name.startsWith('_ngcontent'))
      .forEach((a) => host.setAttribute(a.name, ''));
    host.classList.add('pb-select--native');

    // Trigger mirrors the select's inline sizing (e.g. style="height:44px").
    const inlineStyle = select.getAttribute('style');
    if (inlineStyle) cmp.trigger.nativeElement.setAttribute('style', inlineStyle);

    cmp.valueKey = 'value';
    cmp.labelKey = 'label';
    cmp.disabledKey = 'disabled';
    cmp.inputId = select.id ? `${select.id}-pb` : cmp.inputId;
    cmp.ariaLabel = select.getAttribute('aria-label');
    cmp.ariaLabelledby = this.findLabelId();

    cmp.registerOnChange((v: string) => {
      select.value = v;
      this.lastValue = select.value;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    cmp.registerOnTouched(() => select.dispatchEvent(new Event('blur')));

    // Hide the native control but keep it in the form.
    this.renderer.addClass(select, 'pb-native-select');
    this.renderer.setAttribute(select, 'tabindex', '-1');
    this.renderer.setAttribute(select, 'aria-hidden', 'true');
    // A <label for="…"> click focuses the hidden select → hand focus to the trigger.
    this.removeFocusListener = this.renderer.listen(select, 'focus', () =>
      cmp.trigger.nativeElement.focus({ preventScroll: true }));

    this.syncOptions();
    this.syncState(true);

    // *ngFor-rendered options and interpolated labels arrive/changes after init.
    this.zone.runOutsideAngular(() => {
      this.observer = new MutationObserver(() => this.zone.run(() => { this.syncOptions(); this.syncState(true); }));
      this.observer.observe(select, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['value', 'disabled', 'label', 'placeholder'] });
    });
  }

  /** Value / disabled / validation classes are set as properties by Angular — check each cycle. */
  ngDoCheck(): void {
    this.syncState(false);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.removeFocusListener?.();
    this.ref?.destroy();
  }

  private syncOptions(): void {
    if (!this.ref) return;
    const cmp = this.ref.instance;
    const opts: NativeOption[] = Array.from(this.select.options).map((o) => ({
      value: o.value,
      label: (o.label || o.text || '').trim(),
      disabled: o.disabled,
      hidden: o.hidden,
    }));
    // Placeholder: the field's own placeholder attribute (e.g. "Select Occupation") wins,
    // otherwise the empty-valued option's text (e.g. "Select", "Code", "Day").
    const placeholder = opts.find((o) => o.value === '');
    cmp.placeholder = this.select.getAttribute('placeholder')?.trim() || placeholder?.label || 'Select';
    // Disabled or hidden empty options are placeholders, not choices.
    cmp.options = opts.filter((o) => !(o.value === '' && (o.disabled || o.hidden)));
    // Narrow fields (e.g. a dial-code) get a panel wide enough for their longest label.
    const longest = cmp.options.reduce((n, o: any) => Math.max(n, o.label.length), 0);
    cmp.panelMinWidth = Math.min(320, Math.round(longest * 8.2 + 64));
    cmp.ngOnChanges();
    this.ref.changeDetectorRef.markForCheck();
  }

  private syncState(force: boolean): void {
    if (!this.ref) return;
    const select = this.select;
    const cmp = this.ref.instance;
    const host: HTMLElement = this.ref.location.nativeElement;
    let changed = force;

    const value = select.selectedIndex > -1 ? select.value : '';
    if (value !== this.lastValue || force) {
      this.lastValue = value;
      cmp.writeValue(value);
      changed = true;
    }
    if (select.disabled !== this.lastDisabled) {
      this.lastDisabled = select.disabled;
      cmp.setDisabledState(select.disabled);
      changed = true;
    }
    if (select.className !== this.lastClass) {
      this.lastClass = select.className;
      // Layout/utility classes go on the host; field classes stay off (trigger has its own look).
      const keep = Array.from(host.classList).filter((c) => c.startsWith('pb-select') || c === 'is-open' || c === 'is-disabled');
      host.className = '';
      keep.forEach((c) => host.classList.add(c));
      Array.from(select.classList)
        .filter((c) => c !== 'pb-native-select' && !FIELD_CLASSES.includes(c))
        .forEach((c) => host.classList.add(c));
      // Validation state is styled through the host (`:host(.ng-invalid.ng-touched)`).
      STATE_CLASSES.forEach((c) => host.classList.toggle(c, select.classList.contains(c)));
      changed = true;
    }
    const hidden = select.hidden || select.style.display === 'none';
    if (hidden !== this.lastHidden) {
      this.lastHidden = hidden;
      host.hidden = hidden;
    }
    if (changed) this.ref.changeDetectorRef.markForCheck();
  }

  private findLabelId(): string | null {
    const select = this.select;
    let label: HTMLLabelElement | null = null;
    // The view may not be attached to the document yet, so search from the topmost ancestor.
    let root: HTMLElement = select;
    while (root.parentElement) root = root.parentElement;
    if (select.id) label = root.querySelector(`label[for="${CSS.escape(select.id)}"]`);
    if (!label) label = select.closest('label');
    if (!label) return null;
    if (!label.id) label.id = `${select.id || 'pb-native'}-label-${Math.random().toString(36).slice(2, 7)}`;
    return label.id;
  }
}
