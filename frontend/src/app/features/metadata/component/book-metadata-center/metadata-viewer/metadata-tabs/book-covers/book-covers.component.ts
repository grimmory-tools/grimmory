import {Component, inject, input} from '@angular/core';
import {TranslocoDirective} from '@jsverse/transloco';
import {injectQuery} from '@tanstack/angular-query';
import {CoverComponent} from '../../../../../../../shared/components/cover/cover.component';
import {UrlHelperService} from '../../../../../../../shared/service/url-helper.service';
import {BookQueryService} from '../../../../../../book/data/book-query.service';

@Component({
  selector: 'app-book-covers',
  imports: [CoverComponent, TranslocoDirective],
  templateUrl: './book-covers.component.html',
  styleUrl: './book-covers.component.scss',
})
export class BookCoversComponent {
  private readonly bookQueries = inject(BookQueryService);
  protected readonly urlHelper = inject(UrlHelperService);

  readonly bookId = input.required<number>();
  protected readonly bookQuery = injectQuery(() =>
    this.bookQueries.detail(this.bookId(), {withDescription: true}));
}
