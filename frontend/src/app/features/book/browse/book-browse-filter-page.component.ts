import {Component, computed, inject} from '@angular/core';

import {createBrowseFilterPage} from '../../../shared/browse/filter-page';
import {BrowseFilterPageComponent} from '../../../shared/browse/filter-page.component';
import {createBrowseUrlState} from '../../../shared/browse/url-state';
import {BookQueryService} from '../data/book-query.service';
import {BOOK_FIELDS, injectHiddenProviderFieldKeys} from './book-browse-fields';
import {createBookBrowseLabels} from './book-browse-labels';
import {injectBookBrowseScope, bookBrowseScopeHiddenFacetKeys} from './book-browse-scope';

@Component({
  selector: 'app-book-browse-filter-page',
  imports: [BrowseFilterPageComponent],
  template: `
    <app-browse-filter-page
      [page]="filters"
      [title]="labels.title()"
      [breadcrumbs]="labels.breadcrumbs()"
      [searchHint]="labels.searchHintKey()"
      showLabelKey="browse.filterPage.show" />
  `,
})
export class BookBrowseFilterPageComponent {
  private readonly bookQuery = inject(BookQueryService);
  private readonly hiddenProviderFields = injectHiddenProviderFieldKeys();
  private readonly scope = injectBookBrowseScope();
  protected readonly labels = createBookBrowseLabels(this.scope);
  protected readonly filters = createBrowseFilterPage({
    source: this.bookQuery,
    fields: BOOK_FIELDS,
    urlState: createBrowseUrlState(BOOK_FIELDS),
    facetDefinitions: this.labels.facetDefinitions,
    scope: this.scope,
    hiddenFacetKeys: computed(() => new Set([
      ...bookBrowseScopeHiddenFacetKeys(this.scope()),
      ...this.hiddenProviderFields(),
    ])),
  });
}
