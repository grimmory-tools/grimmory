import {computed, Component, inject, input, output} from '@angular/core';
import {injectInfiniteQuery} from '@tanstack/angular-query';
import {createBrowseResults} from '../../../../../../../shared/browse/results';
import {BookMenuComponent} from '../../../../../../book/components/book-menu/book-menu.component';
import {BookRowComponent} from '../../../../../../book/components/book-row/book-row.component';
import {type BookSortTerm} from '../../../../../../book/data/book-query-params';
import {BookQueryService} from '../../../../../../book/data/book-query.service';

const SERIES_SORT: readonly BookSortTerm[] = [{key: 'seriesNumber', direction: 'asc'}];
const ROW_SIZE = 24;

@Component({
  selector: 'app-book-series',
  imports: [BookRowComponent],
  templateUrl: './book-series.component.html',
})
export class BookSeriesComponent {
  private readonly bookQuery = inject(BookQueryService);

  readonly bookId = input.required<number>();
  readonly seriesName = input.required<string>();
  readonly active = input.required<boolean>();
  readonly bookMenu = input.required<BookMenuComponent>();
  readonly openBook = output<number>();

  protected readonly seriesQuery = injectInfiniteQuery(() => ({
    ...this.bookQuery.infinitePage({facets: {series: {include: [this.seriesName()], exclude: []}}, sort: SERIES_SORT, size: ROW_SIZE}),
    enabled: this.active(),
  }));
  protected readonly seriesResults = createBrowseResults({
    query: this.seriesQuery,
    listKey: this.seriesName,
    artworkUrls: () => [],
    scrollToTop: () => undefined,
  });
  protected readonly seriesCards = computed(() => {
    const bookId = this.bookId();
    return this.seriesResults.items().filter(book => book.id !== bookId).map(book => ({book}));
  });
}
