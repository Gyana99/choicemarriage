import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/**
 * White card with a title row. Put toggles or links in the header with the `pb-actions`
 * attribute: <div pb-actions>...</div>. Everything else is the body.
 */
@Component({
  selector: 'pb-panel',
  template: `
    <section class="pb-panel" [class.pb-panel--flush]="flush">
      <header class="pb-panel__head" *ngIf="title">
        <div class="pb-panel__titles">
          <h3><i *ngIf="icon" class="fa-solid" [ngClass]="icon"></i>{{ title }}</h3>
          <p *ngIf="subtitle">{{ subtitle }}</p>
        </div>
        <ng-content select="[pb-actions]"></ng-content>
      </header>
      <ng-content></ng-content>
    </section>
  `,
  styleUrls: ['./panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelComponent {
  @Input() title = '';
  @Input() subtitle = '';
  @Input() icon = '';
  @Input() flush = false;
}
