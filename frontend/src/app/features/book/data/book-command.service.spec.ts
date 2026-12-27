import {HttpErrorResponse} from '@angular/common/http';
import {HttpTestingController} from '@angular/common/http/testing';
import {inject, Injectable} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {MessageService, type ToastMessageOptions} from '@openng/optimus-ui/api';
import {injectMutation, QueryClient} from '@tanstack/angular-query';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

import {API_CONFIG} from '../../../core/config/api-config';
import {
  createQueryClientHarness,
  flushSignalAndQueryEffects,
} from '../../../core/testing/query-testing';
import {getTranslocoModule} from '../../../core/testing/transloco-testing';
import {authorQueryKeys} from '../../author/data/author-query-keys';
import {readingQueryKeys} from '../../reading/data/reading-query-keys';
import {legacyBookCachePatches, withLegacyBookCache} from '../service/book-command-legacy-adapter';
import {bookQueryKeys} from './book-query-keys';
import {BookCommandService} from './book-command.service';

@Injectable()
class BookCommandHost {
  private readonly commands = inject(BookCommandService);
  readonly setReadStatus = injectMutation(() => this.commands.setReadStatus());
  readonly deleteAdditionalFile = injectMutation(() => this.commands.deleteAdditionalFile());
  readonly deleteBooks = injectMutation(() => withLegacyBookCache(
    this.commands.deleteBooks(),
    legacyBookCachePatches.deleteBooks,
  ));
}

describe('BookCommandService reconciliation', () => {
  let host: BookCommandHost;
  let queryClient: QueryClient;
  let http: HttpTestingController;
  let toasts: ToastMessageOptions[];

  beforeEach(() => {
    const harness = createQueryClientHarness();
    queryClient = harness.queryClient;
    toasts = [];
    TestBed.configureTestingModule({
      imports: [getTranslocoModule({preloadLangs: true})],
      providers: [...harness.providers, MessageService, BookCommandService, BookCommandHost],
    });
    TestBed.inject(MessageService).messageObserver.subscribe(message => {
      toasts.push(...(Array.isArray(message) ? message : [message]));
    });
    host = TestBed.inject(BookCommandHost);
    http = TestBed.inject(HttpTestingController);
    flushSignalAndQueryEffects();
  });

  afterEach(() => {
    http.verify();
    queryClient.clear();
  });

  it('invalidates the requested books and the author lists even when the command fails', async () => {
    const detailKey = bookQueryKeys.detail(4, false);
    const authorIdsKey = authorQueryKeys.ids({facets: {}, sort: []});
    queryClient.setQueryData(detailKey, {id: 4});
    queryClient.setQueryData(authorIdsKey, [1]);

    const result = host.setReadStatus.mutateAsync({bookIds: [4], status: 'READ'});
    void result.catch(() => undefined);
    await Promise.resolve();
    flushSignalAndQueryEffects();

    http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/status`).flush(
      'Unavailable',
      {status: 503, statusText: 'Service Unavailable'},
    );

    await expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(queryClient.getQueryState(detailKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(authorIdsKey)?.isInvalidated).toBe(true);
  });

  it('refreshes the reader file info when a file is removed from a book', async () => {
    const fileInfoKey = readingQueryKeys.epubInfo(4, 'EPUB');
    queryClient.setQueryData(fileInfoKey, {});

    const result = host.deleteAdditionalFile.mutateAsync({bookId: 4, fileId: 9});
    await Promise.resolve();
    flushSignalAndQueryEffects();
    http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/4/files/9`).flush(null);
    await result;

    expect(queryClient.getQueryState(fileInfoKey)?.isInvalidated).toBe(true);
  });

  it('warns when book file cleanup fails after deletion', async () => {
    const deleted = host.deleteBooks.mutateAsync({bookIds: [5, 6]});
    await Promise.resolve();
    flushSignalAndQueryEffects();
    http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books?ids=5,6`).flush(
      {deleted: [5, 6], failedFileDeletions: [6]},
      {status: 207, statusText: 'Multi-Status'},
    );
    await deleted;

    expect(toasts).toEqual([
      {severity: 'warn', summary: 'Some files could not be deleted', detail: 'Books: 6'},
    ]);
  });
});
