import {computed, inject, type Signal} from '@angular/core';
import {injectQuery} from '@tanstack/angular-query';

import {orderShelvesBySidebarLayout} from '../../../../shared/layout/layout-sidebar/sidebar-layout';
import {UserService} from '../../../settings/user-management/user.service';
import {ShelfQueryService} from '../../../shelf/data/shelf-query.service';
import {injectPendingBookShelfMembership, overlayShelfIds} from '../../data/book-command-pending-state';
import {type BookSummary} from '../../data/book-response.models';
import {type ShelfMembershipItem} from './shelf-membership-menu.component';

export function injectBookShelfMembership(
  books: () => readonly Pick<BookSummary, 'id' | 'shelves'>[],
  allBooksLoaded: () => boolean = () => true,
): Signal<ShelfMembershipItem[]> {
  const shelfQueries = inject(ShelfQueryService);
  const userService = inject(UserService);
  const shelvesQuery = injectQuery(() => shelfQueries.shelves());
  const pendingMembership = injectPendingBookShelfMembership();

  return computed(() => {
    const user = userService.currentUser();
    const pending = pendingMembership();
    const allLoaded = allBooksLoaded();
    const shelfIdsByBook = books().map(book => overlayShelfIds(book, pending.get(book.id)));
    const userShelves = (shelvesQuery.data() ?? []).filter(shelf => shelf.userId === user?.id);

    return orderShelvesBySidebarLayout(userShelves, user?.userSettings ?? {}).map(({id, name}) => {
      const onCount = shelfIdsByBook.filter(shelfIds => shelfIds.has(id)).length;
      const checked = allLoaded && onCount > 0 && onCount === shelfIdsByBook.length;
      return {id, name, checked, mixed: !checked && (onCount > 0 || !allLoaded)};
    });
  });
}
