import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

export type PbListState = 'loading' | 'error' | 'empty' | 'ready';

/**
 * Shared page frame for the activity / interaction lists: header with water-drop icon,
 * live count, card skeletons, empty and error states. The page projects its cards.
 */
@Component({
  selector: 'pb-activity-page',
  templateUrl: './pb-activity-page.component.html',
  styleUrls: ['./pb-activity-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbActivityPageComponent {
  @Input() icon = 'fa-regular fa-eye';
  /** Optional champagne-gold icon on the crimson disc (Premium). */
  @Input() iconAccent: 'gold' | null = null;
  @Input() title = '';
  @Input() lead = '';
  @Input() state: PbListState = 'loading';
  /** Shown only when ready (never a hard-coded number). */
  @Input() count: number | null = null;
  @Input() countNoun = 'profile';

  @Input() emptyIcon = 'fa-regular fa-heart';
  @Input() emptyTitle = 'Nothing here yet';
  @Input() emptyText = '';
  @Input() emptyLink: string | null = null;
  @Input() emptyLinkLabel = '';
  @Input() emptyLink2: string | null = null;
  @Input() emptyLink2Label = '';

  @Output() retry = new EventEmitter<void>();

  readonly skeletons = [1, 2, 3, 4, 5, 6];
}
