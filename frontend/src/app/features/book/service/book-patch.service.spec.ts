import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {QueryClient} from '@tanstack/angular-query';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

import {Book} from '../model/book.model';
import {BOOKS_QUERY_KEY} from './book-query-keys';
import {BookPatchService} from './book-patch.service';
import {shelfQueryKeys} from '../../shelf/data/shelf-query-keys';

function buildBook(id: number, overrides: Partial<Book> = {}): Book {
  return {
    id,
    libraryId: 1,
    libraryName: 'Library',
    ...overrides,
  };
}

describe('BookPatchService', () => {
  let service: BookPatchService;
  let httpTestingController: HttpTestingController;
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient();

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        BookPatchService,
        {provide: QueryClient, useValue: queryClient},
      ],
    });

    service = TestBed.inject(BookPatchService);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTestingController.verify();
    queryClient.clear();
    TestBed.resetTestingModule();
  });

  function cachedBook(id: number): Book {
    return queryClient.getQueryData<Book[]>(BOOKS_QUERY_KEY)!.find(book => book.id === id)!;
  }

  it('posts PDF progress with file progress and patches the cached book', () => {
    queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, [buildBook(11, {pdfProgress: {page: 1, percentage: 2}})]);

    service.savePdfProgress(11, 23, 74, 88).subscribe();

    const request = httpTestingController.expectOne(req => req.url.endsWith('/api/v1/books/progress'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      bookId: 11,
      pdfProgress: {
        page: 23,
        percentage: 74,
      },
      fileProgress: {
        bookFileId: 88,
        positionData: '23',
        progressPercent: 74,
      },
    });
    request.flush(null);

    expect(cachedBook(11).pdfProgress).toEqual({page: 23, percentage: 74});
  });

  it('deduplicates identical EPUB progress updates before posting', () => {
    queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, [buildBook(7)]);

    service.saveEpubProgress(7, 'epubcfi(/6/2)', 'chapter-1.xhtml', 15, 31);
    service.saveEpubProgress(7, 'epubcfi(/6/2)', 'chapter-1.xhtml', 15, 31);

    const request = httpTestingController.expectOne(req => req.url.endsWith('/api/v1/books/progress'));
    expect(request.request.body).toEqual({
      bookId: 7,
      epubProgress: {
        cfi: 'epubcfi(/6/2)',
        href: 'chapter-1.xhtml',
        percentage: 15,
      },
      fileProgress: {
        bookFileId: 31,
        positionData: 'epubcfi(/6/2)',
        positionHref: 'chapter-1.xhtml',
        progressPercent: 15,
      },
    });
    request.flush(null);

    httpTestingController.expectNone(req => req.url.endsWith('/api/v1/books/progress'));
    expect(cachedBook(7).epubProgress).toEqual({cfi: 'epubcfi(/6/2)', percentage: 15});
  });

  it('refreshes shelf counts after changing book membership', () => {
    queryClient.setQueryData(shelfQueryKeys.shelves(), []);

    service.updateBookShelves(new Set([1]), new Set([7]), new Set()).subscribe();

    httpTestingController.expectOne(req => req.url.endsWith('/api/v1/books/shelves')).flush([]);

    expect(queryClient.getQueryState(shelfQueryKeys.shelves())?.isInvalidated).toBe(true);
  });
});
