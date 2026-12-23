import { Component, ElementRef, ViewChild } from '@angular/core';
import { OLD_SEARCH_ACTION } from 'src/app/shared/pb-search/search-options';

/**
 * /keyword-search — per the agreed scope, still a plain POST to the old site's search endpoint
 * (`keyword`, `photo_search`), now inside a real form (before, the input was not in any form,
 * so Search did nothing). The keyword is trimmed and must not be empty.
 */
@Component({
  selector: 'app-keyword-search',
  templateUrl: './keyword-search.component.html',
  styleUrls: ['./keyword-search.component.scss'],
})
export class KeywordSearchComponent {
  @ViewChild('kw', { static: true }) kw!: ElementRef<HTMLInputElement>;

  readonly action = OLD_SEARCH_ACTION;
  error = '';
  hasValue = false;
  submitting = false;

  onInput() {
    this.hasValue = !!this.kw.nativeElement.value;
    if (this.error && this.kw.nativeElement.value.trim()) this.error = '';
  }

  clear() {
    this.kw.nativeElement.value = '';
    this.hasValue = false;
    this.error = '';
    this.kw.nativeElement.focus();
  }

  onSubmit(event: Event) {
    const input = this.kw.nativeElement;
    const value = input.value.trim().replace(/\s+/g, ' ');
    input.value = value; // the trimmed keyword is what gets posted
    if (!value) {
      event.preventDefault();
      this.error = 'Please enter a keyword to search.';
      input.focus();
      return;
    }
    if (this.submitting) {
      event.preventDefault();
      return;
    }
    this.submitting = true;
    setTimeout(() => (this.submitting = false), 8000);
  }
}
