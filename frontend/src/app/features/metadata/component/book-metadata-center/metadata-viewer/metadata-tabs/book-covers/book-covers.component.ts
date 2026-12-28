import {Component, inject, input} from '@angular/core';
import {TranslocoDirective} from '@jsverse/transloco';
import {CoverComponent} from '../../../../../../../shared/components/cover/cover.component';
import {UrlHelperService} from '../../../../../../../shared/service/url-helper.service';
import {type BookDetail} from '../../../../../../book/data/book-response.models';

@Component({
  selector: 'app-book-covers',
  imports: [CoverComponent, TranslocoDirective],
  templateUrl: './book-covers.component.html',
  styleUrl: './book-covers.component.scss',
})
export class BookCoversComponent {
  protected readonly urlHelper = inject(UrlHelperService);

  readonly book = input.required<BookDetail>();
}
