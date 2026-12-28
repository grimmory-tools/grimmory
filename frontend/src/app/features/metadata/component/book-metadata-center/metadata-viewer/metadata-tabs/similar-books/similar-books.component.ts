import {computed, Component, inject, input, output} from '@angular/core';
import {injectQuery} from '@tanstack/angular-query';
import {BookMenuComponent} from '../../../../../../book/components/book-menu/book-menu.component';
import {BookRowComponent} from '../../../../../../book/components/book-row/book-row.component';
import {BookQueryService} from '../../../../../../book/data/book-query.service';

const ROW_SIZE = 24;

@Component({
  selector: 'app-similar-books',
  imports: [BookRowComponent],
  templateUrl: './similar-books.component.html',
})
export class SimilarBooksComponent {
  private readonly bookQuery = inject(BookQueryService);

  readonly bookId = input.required<number>();
  readonly active = input.required<boolean>();
  readonly bookMenu = input.required<BookMenuComponent>();
  readonly openBook = output<number>();

  protected readonly similarQuery = injectQuery(() => ({
    ...this.bookQuery.recommendations(this.bookId(), ROW_SIZE),
    enabled: this.active(),
  }));
  protected readonly similarCards = computed(() => (this.similarQuery.data() ?? []).map(book => ({book})));
}
