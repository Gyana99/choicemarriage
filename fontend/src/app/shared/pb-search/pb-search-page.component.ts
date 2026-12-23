import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

interface SearchTab {
  link: string;
  label: string;
  short: string;
  icon: string;
}

/** Shared frame for the four search pages: water-drop header + Quick / Advanced / Keyword / ID tabs. */
@Component({
  selector: 'pb-search-page',
  templateUrl: './pb-search-page.component.html',
  styleUrls: ['./pb-search-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbSearchPageComponent {
  @Input() icon = 'fa-solid fa-magnifying-glass';
  @Input() title = '';
  @Input() lead = '';

  /** Existing routes only (stable array: routerLinkActive must not get a new list every check). */
  readonly tabs: SearchTab[] = [
    { link: '/quick-search', label: 'Quick Search', short: 'Quick', icon: 'fa-solid fa-bolt' },
    { link: '/advance-search', label: 'Advanced Search', short: 'Advanced', icon: 'fa-solid fa-sliders' },
    { link: '/keyword-search', label: 'Keyword Search', short: 'Keyword', icon: 'fa-solid fa-font' },
    { link: '/id-search', label: 'ID Search', short: 'By ID', icon: 'fa-solid fa-id-card' },
  ];
}
