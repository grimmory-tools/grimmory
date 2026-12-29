import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {QueryClient} from '@tanstack/angular-query';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {MessageService} from '@openng/optimus-ui/api';

import type {BookDetail} from '../data/book-response.models';
import {Book, BookMetadata} from '../model/book.model';
import {BOOKS_QUERY_KEY} from './book-query-keys';
import {BookMetadataManageService} from './book-metadata-manage.service';
import {TranslocoService} from '@jsverse/transloco';

function makeBook(id: number, metadata: Partial<BookMetadata> = {}): Book {
  return {
    id,
    libraryId: 1,
    libraryName: 'Library',
    metadata: {
      bookId: id,
      title: `Book ${id}`,
      titleLocked: false,
      authorsLocked: false,
      ...metadata,
    },
  };
}

describe('BookMetadataManageService', () => {
  let service: BookMetadataManageService;
  let httpTestingController: HttpTestingController;
  let queryClient: QueryClient;
  let messageService: {add: ReturnType<typeof vi.fn>};

  beforeEach(() => {
    queryClient = new QueryClient();
    vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
    messageService = {
      add: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        BookMetadataManageService,
        {provide: QueryClient, useValue: queryClient},
        {provide: MessageService, useValue: messageService},
        {provide: TranslocoService, useValue: {translate: (key: string) => key}},
      ],
    });

    service = TestBed.inject(BookMetadataManageService);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTestingController.verify();
    queryClient.clear();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('toggles cached metadata lock fields for successful bulk lock updates', () => {
    queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, [
      makeBook(1, {titleLocked: false, authorsLocked: false}),
      makeBook(2, {titleLocked: false, authorsLocked: false}),
    ]);

    service.toggleFieldLocks([1, 2], {titleLocked: 'LOCK', authorsLocked: 'UNLOCK', thumbnailLocked: 'LOCK'}).subscribe();

    const request = httpTestingController.expectOne(req => req.url.endsWith('/api/v1/books/metadata/toggle-field-locks'));
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      bookIds: [1, 2],
      fieldActions: {titleLocked: 'LOCK', authorsLocked: 'UNLOCK', thumbnailLocked: 'LOCK'},
    });
    request.flush(null);

    const books = queryClient.getQueryData<Book[]>(BOOKS_QUERY_KEY)!;
    expect(books).toHaveLength(2);
    for (const book of books) {
      expect(book.metadata).toMatchObject({titleLocked: true, authorsLocked: false, coverLocked: true});
    }
  });

  it('patches all returned metadata locks through one batch cache update', () => {
    queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, [makeBook(1), makeBook(2)]);

    service.toggleAllLock(new Set([1, 2]), 'LOCK').subscribe();

    const request = httpTestingController.expectOne(req => req.url.endsWith('/api/v1/books/metadata/toggle-all-lock'));
    expect(request.request.body).toEqual({bookIds: [1, 2], lock: 'LOCK'});
    request.flush([
      {bookId: 1, title: 'Book 1', allMetadataLocked: true},
      {bookId: 2, title: 'Book 2', allMetadataLocked: true},
    ]);

    const books = queryClient.getQueryData<Book[]>(BOOKS_QUERY_KEY)!;
    expect(books).toHaveLength(2);
    for (const book of books) {
      expect(book.metadata?.allMetadataLocked).toBe(true);
    }
  });

  it('shows an error toast when toggleFieldLocks fails', () => {
    let thrown: unknown;

    service.toggleFieldLocks(new Set([2]), {title: 'UNLOCK'}).subscribe({
      error: error => {
        thrown = error;
      },
    });

    const request = httpTestingController.expectOne(req => req.url.endsWith('/api/v1/books/metadata/toggle-field-locks'));
    request.flush({message: 'nope'}, {status: 500, statusText: 'Server Error'});

    expect(thrown).toBeTruthy();
    expect(messageService.add).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'error',
      summary: 'book.bookService.toast.fieldLockFailedSummary',
    }));
  });

  it('reports whether a book has both audiobook and ebook files', () => {
    const dualFormatBook: BookDetail = {
      id: 3,
      libraryId: 1,
      libraryName: 'Library',
      primaryFile: {id: 10, bookId: 3, book: true, folderBased: false, fileName: 'book.epub', bookType: 'EPUB'},
      alternativeFormats: [{id: 11, bookId: 3, book: true, folderBased: false, fileName: 'book.epub', bookType: 'AUDIOBOOK'}],
    };
    const audiobookOnlyBook: BookDetail = {
      id: 4,
      libraryId: 1,
      libraryName: 'Library',
      primaryFile: {id: 12, bookId: 4, book: true, folderBased: false, fileName: 'book.epub', bookType: 'AUDIOBOOK'},
    };

    expect(service.supportsDualCovers(dualFormatBook)).toBe(true);
    expect(service.supportsDualCovers(audiobookOnlyBook)).toBe(false);
  });
});
