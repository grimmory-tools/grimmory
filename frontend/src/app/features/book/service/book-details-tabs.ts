import {inject, Service} from '@angular/core';
import {Router} from '@angular/router';

@Service()
export class BookDetailsTabs {
  private readonly router = inject(Router);

  open(bookId: number, tab: 'edit' | 'match'): void {
    void this.router.navigate(['/book', bookId], {queryParams: {tab}});
  }
}
