import {QueryClient} from '@tanstack/angular-query';
import {beforeEach, describe, expect, it} from 'vitest';

import {Book} from '../model/book.model';
import {authorQueryKeys} from '../../author/data/author-query-keys';
import {bookQueryKeys} from '../data/book-query-keys';
import {
  invalidateDeletedBookQueries,
  patchBookFieldsInCache,
  patchBooksInCacheWith,
  patchAttachedBookFilesInLegacyCache,
  reconcileBookCacheChangeSet,
  removeListOnlyBooks,
} from './legacy-book-cache';
import {
  BOOKS_LIST_VIEW_QUERY_KEY,
  BOOKS_QUERY_KEY,
  bookDetailQueryKey,
} from './book-query-keys';

function makeBook(id: number, overrides: Partial<Book> = {}): Book {
  return {
    id,
    libraryId: 1,
    libraryName: 'Test Library',
    metadata: {
      bookId: id,
      title: `Book ${id}`
    },
    ...overrides
  };
}

describe('legacy book cache adapter', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient();
  });

  function isInvalidated(queryKey: readonly unknown[]): boolean | undefined {
    return queryClient.getQueryState(queryKey)?.isInvalidated;
  }

  it('fans a changeset out to both worlds and removes deleted legacy leaves', async () => {
    queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, [makeBook(1), makeBook(201), makeBook(401)]);
    queryClient.setQueryData<Book[]>(BOOKS_LIST_VIEW_QUERY_KEY, [makeBook(1), makeBook(201), makeBook(401)]);
    queryClient.setQueryData(bookDetailQueryKey(201, false), makeBook(201));
    queryClient.setQueryData(bookDetailQueryKey(401, false), makeBook(401));
    queryClient.setQueryData(bookQueryKeys.detail(201, false), makeBook(201));

    await reconcileBookCacheChangeSet(
      queryClient,
      {deletedBookIds: [1], changedBookIds: [201]},
      {legacyList: 'needs-refetch'},
    );

    expect(isInvalidated(BOOKS_QUERY_KEY)).toBe(true);
    expect(isInvalidated(BOOKS_LIST_VIEW_QUERY_KEY)).toBe(true);
    expect(isInvalidated(bookDetailQueryKey(201, false))).toBe(true);
    expect(isInvalidated(bookDetailQueryKey(401, false))).toBe(false);
    expect(isInvalidated(bookQueryKeys.detail(201, false))).toBe(true);
  });

  it('leaves the surgically patched legacy list fresh while invalidating dependents', () => {
    const original = makeBook(1);
    queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, [original]);
    queryClient.setQueryData<Book[]>(BOOKS_LIST_VIEW_QUERY_KEY, [original]);
    queryClient.setQueryData(bookDetailQueryKey(1, false), original);
    queryClient.setQueryData(bookQueryKeys.detail(1, false), original);

    patchBooksInCacheWith(queryClient, [
      {bookId: 1, updater: book => ({...book, metadata: {...book.metadata!, titleLocked: true}})},
    ]);

    expect(queryClient.getQueryData<Book[]>(BOOKS_QUERY_KEY)![0].metadata!.titleLocked).toBe(true);
    expect(queryClient.getQueryData<Book[]>(BOOKS_LIST_VIEW_QUERY_KEY)![0].metadata!.titleLocked).toBe(true);
    expect(isInvalidated(BOOKS_QUERY_KEY)).toBe(false);
    expect(isInvalidated(BOOKS_LIST_VIEW_QUERY_KEY)).toBe(false);
    expect(isInvalidated(bookDetailQueryKey(1, false))).toBe(true);
    expect(isInvalidated(bookQueryKeys.detail(1, false))).toBe(true);
  });

  it('refreshes the author lists when a book field such as personal rating is patched', () => {
    const authorIdsKey = authorQueryKeys.ids({facets: {}, sort: []});
    queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, [makeBook(1)]);
    queryClient.setQueryData(authorIdsKey, [1]);

    patchBookFieldsInCache(queryClient, [{bookId: 1, fields: {personalRating: 8}}]);

    expect(isInvalidated(authorIdsKey)).toBe(true);
  });

  it('does nothing for an empty changeset', async () => {
    const book = makeBook(1);
    queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, [book]);
    queryClient.setQueryData(bookQueryKeys.detail(1, false), book);

    patchBooksInCacheWith(queryClient, []);
    invalidateDeletedBookQueries(queryClient, []);
    await removeListOnlyBooks(queryClient, []);

    expect(isInvalidated(BOOKS_QUERY_KEY)).toBe(false);
    expect(isInvalidated(bookQueryKeys.detail(1, false))).toBe(false);
    expect(queryClient.getQueryData<Book[]>(BOOKS_QUERY_KEY)).toEqual([book]);
  });

  it('refetches surviving source books after attachment instead of leaving their old files cached', async () => {
    const sourceKey = bookDetailQueryKey(2, false);
    queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, [makeBook(1), makeBook(2)]);
    queryClient.setQueryData(sourceKey, makeBook(2));

    await patchAttachedBookFilesInLegacyCache(queryClient, makeBook(1), [], [2]);

    expect(isInvalidated(BOOKS_QUERY_KEY)).toBe(true);
    expect(isInvalidated(sourceKey)).toBe(true);
  });
});
