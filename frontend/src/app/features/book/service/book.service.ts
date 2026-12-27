import {effect, inject, Service} from '@angular/core';
import {lastValueFrom, Observable, throwError} from 'rxjs';
import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {catchError, tap} from 'rxjs/operators';
import {Book, BookSetting, CreatePhysicalBookRequest} from '../model/book.model';
import {API_CONFIG} from '../../../core/config/api-config';
import {MessageService} from '@openng/optimus-ui/api';
import {AuthService} from '../../../shared/service/auth.service';
import {TaskProgressPayload} from '../../settings/task-management/task.service';
import {BookSocketService} from './book-socket.service';
import type {BookCoverPatch} from './legacy-book-cache';
import {BookPatchService} from './book-patch.service';
import {TranslocoService} from '@jsverse/transloco';
import {queryOptions, QueryClient} from '@tanstack/angular-query';
import {
  BOOKS_QUERY_KEY,
  bookDetailQueryKey,
} from './book-query-keys';
import {invalidateAllBookQueries} from '../data/book-query-cache';
import {
  invalidateAllBookCaches,
} from './legacy-book-cache';

@Service()
export class BookService {
  private readonly http = inject(HttpClient);
  private readonly messageService = inject(MessageService);
  private readonly authService = inject(AuthService);
  private readonly bookSocketService = inject(BookSocketService);
  private readonly bookPatchService = inject(BookPatchService);
  private readonly queryClient = inject(QueryClient);
  private readonly t = inject(TranslocoService);

  private readonly url = `${API_CONFIG.BASE_URL}/api/v1/books`;
  private readonly token = this.authService.token;

  constructor() {
    effect(() => {
      const token = this.token();
      if (token === null) {
        this.queryClient.removeQueries({queryKey: BOOKS_QUERY_KEY});
      }
    });
  }

  booksQueryOptions() {
    return queryOptions({
      queryKey: BOOKS_QUERY_KEY,
      queryFn: () => lastValueFrom(this.http.get<Book[]>(this.url, {params: {stripForListView: false}})),
    });
  }

  bookDetailQueryOptions(bookId: number, withDescription: boolean) {
    return queryOptions({
      queryKey: bookDetailQueryKey(bookId, withDescription),
      queryFn: () => lastValueFrom(this.http.get<Book>(`${this.url}/${bookId}`, {
        params: {
          withDescription: withDescription.toString()
        }
      }))
    });
  }

  ensureBookDetail(bookId: number, withDescription: boolean): Promise<Book> {
    return this.queryClient.query({...this.bookDetailQueryOptions(bookId, withDescription), staleTime: 'static'});
  }

  /**
   * Always fetches book detail from the server, bypassing the cache.
   *
   * Used by reader components on initialization to guarantee the latest reading position.
   * While optimistic cache updates keep progress current within a single session,
   * this network request is necessary to pick up progress saved on another device or browser.
   */
  fetchFreshBookDetail(bookId: number, withDescription: boolean): Promise<Book> {
    return this.queryClient.query({
      ...this.bookDetailQueryOptions(bookId, withDescription),
      staleTime: 0,
    });
  }

  removeBooksFromShelf(shelfId: number): void {
    this.queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, current =>
      current?.map(book => ({
        ...book,
        shelves: book.shelves?.filter(shelf => shelf.id !== shelfId),
      }))
    );
    void invalidateAllBookQueries(this.queryClient);
  }

  /*------------------ Book Operations ------------------*/

  updateBookShelves(bookIds: Set<number | undefined>, shelvesToAssign: Set<number | null | undefined>, shelvesToUnassign: Set<number | null | undefined>): Observable<Book[]> {
    return this.bookPatchService.updateBookShelves(bookIds, shelvesToAssign, shelvesToUnassign);
  }

  createPhysicalBook(request: CreatePhysicalBookRequest): Observable<Book> {
    return this.http.post<Book>(`${this.url}/physical`, request).pipe(
      tap(newBook => {
        void invalidateAllBookCaches(this.queryClient);
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('book.bookService.toast.physicalBookCreatedSummary'),
          detail: this.t.translate('book.bookService.toast.physicalBookCreatedDetail', {title: newBook.metadata?.title || 'Book'})
        });
      }),
      catchError(error => {
        if (!(error instanceof HttpErrorResponse && error.status === 409)) {
          this.messageService.add({
            severity: 'error',
            summary: this.t.translate('book.bookService.toast.creationFailedSummary'),
            detail: error?.error?.message || error?.message || this.t.translate('book.bookService.toast.creationFailedDetail')
          });
        }
        return throwError(() => error);
      })
    );
  }

  /*------------------ Reading & Viewer Settings ------------------*/

  getBookSetting(bookId: number, bookFileId: number): Observable<BookSetting> {
    return this.http.get<BookSetting>(`${this.url}/${bookId}/viewer-setting?bookFileId=${bookFileId}`);
  }

  updateViewerSetting(bookSetting: BookSetting, bookId: number): Observable<void> {
    return this.http.put<void>(`${this.url}/${bookId}/viewer-setting`, bookSetting);
  }

  /*------------------ Progress Tracking ------------------*/

  savePdfProgress(bookId: number, page: number, percentage: number, bookFileId?: number): Observable<void> {
    return this.bookPatchService.savePdfProgress(bookId, page, percentage, bookFileId);
  }

  saveCbxProgress(bookId: number, page: number, percentage: number, bookFileId?: number): Observable<void> {
    return this.bookPatchService.saveCbxProgress(bookId, page, percentage, bookFileId);
  }

  /*------------------ Websocket Handlers ------------------*/

  handleNewlyCreatedBook(book: Book): void {
    this.bookSocketService.handleNewlyCreatedBook(book);
  }

  handleRemovedBookIds(removedBookIds: number[]): void {
    this.bookSocketService.handleRemovedBookIds(removedBookIds);
  }

  handleBookUpdate(payload: Book | readonly number[]): void {
    this.bookSocketService.handleBookUpdate(payload);
  }

  handleBookMetadataUpdate(bookId: number): void {
    this.bookSocketService.handleBookMetadataUpdate(bookId);
  }

  handleMultipleBookCoverPatches(patches: readonly BookCoverPatch[]): void {
    this.bookSocketService.handleMultipleBookCoverPatches(patches);
  }

  handleTaskProgress(payload: TaskProgressPayload): void {
    this.bookSocketService.handleTaskProgress(payload);
  }

  handleReconnect(): void {
    this.bookSocketService.handleReconnect();
  }
}
