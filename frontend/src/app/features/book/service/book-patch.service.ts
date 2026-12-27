import {inject, Service} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable, Subject} from 'rxjs';
import {distinctUntilChanged, exhaustMap, share, tap} from 'rxjs/operators';
import {Book, BookFileProgress} from '../model/book.model';
import {API_CONFIG} from '../../../core/config/api-config';
import {QueryClient} from '@tanstack/angular-query';
import {
  patchBooksInCache,
  patchBookFieldsInCache,
} from './legacy-book-cache';
import {shelfQueryKeys} from '../../shelf/data/shelf-query-keys';

@Service()
export class BookPatchService {
  private readonly http = inject(HttpClient);
  private readonly queryClient = inject(QueryClient);
  private readonly url = `${API_CONFIG.BASE_URL}/api/v1/books`;

  private readonly epubProgressSubject = new Subject<{ bookId: number; cfi: string; href: string; percentage: number; bookFileId?: number }>();

  private readonly epubProgress$ = this.epubProgressSubject.pipe(
    distinctUntilChanged((prev, curr) =>
      prev.bookId === curr.bookId &&
      prev.cfi === curr.cfi &&
      prev.href === curr.href &&
      prev.percentage === curr.percentage &&
      prev.bookFileId === curr.bookFileId
    ),
    exhaustMap(payload => {
      const body: {
        bookId: number;
        epubProgress: {
          cfi: string;
          href: string;
          percentage: number;
        };
        fileProgress?: {
          bookFileId: number;
          positionData: string;
          positionHref: string;
          progressPercent: number;
        };
      } = {
        bookId: payload.bookId,
        epubProgress: {
          cfi: payload.cfi,
          href: payload.href,
          percentage: payload.percentage
        }
      };
      if (payload.bookFileId) {
        body.fileProgress = {
          bookFileId: payload.bookFileId,
          positionData: payload.cfi,
          positionHref: payload.href,
          progressPercent: payload.percentage
        };
      }
      return this.http.post<void>(`${this.url}/progress`, body).pipe(
        tap(() => {
          patchBookFieldsInCache(this.queryClient, [{
            bookId: payload.bookId,
            fields: {epubProgress: {cfi: payload.cfi, percentage: payload.percentage}}
          }]);
        })
      );
    }),
    share()
  );

  constructor() {
    this.epubProgress$.subscribe();
  }

  updateBookShelves(bookIds: Set<number | undefined>, shelvesToAssign: Set<number | null | undefined>, shelvesToUnassign: Set<number | null | undefined>): Observable<Book[]> {
    const requestPayload = {
      bookIds: Array.from(bookIds),
      shelvesToAssign: Array.from(shelvesToAssign),
      shelvesToUnassign: Array.from(shelvesToUnassign),
    };
    return this.http.post<Book[]>(`${this.url}/shelves`, requestPayload).pipe(
      tap(updatedBooks => {
        patchBooksInCache(this.queryClient, updatedBooks);
        void this.queryClient.invalidateQueries({queryKey: shelfQueryKeys.all()});
      })
    );
  }

  savePdfProgress(bookId: number, page: number, percentage: number, bookFileId?: number): Observable<void> {
    const body: {
      bookId: number;
      pdfProgress: {
        page: number;
        percentage: number;
      };
      fileProgress?: {
        bookFileId: number;
        positionData: string;
        progressPercent: number;
      };
    } = {
      bookId,
      pdfProgress: {
        page,
        percentage
      }
    };
    if (bookFileId) {
      body.fileProgress = {
        bookFileId,
        positionData: String(page),
        progressPercent: percentage
      };
    }
    return this.http.post<void>(`${this.url}/progress`, body).pipe(
      tap(() => {
        patchBookFieldsInCache(this.queryClient, [{
          bookId,
          fields: {pdfProgress: {page, percentage}}
        }]);
      })
    );
  }

  saveEpubProgress(bookId: number, cfi: string, href: string, percentage: number, bookFileId?: number): void {
    this.epubProgressSubject.next({bookId, cfi, href, percentage, bookFileId});
  }

  saveCbxProgress(bookId: number, page: number, percentage: number, bookFileId?: number): Observable<void> {
    const body: {
      bookId: number;
      cbxProgress: {
        page: number;
        percentage: number;
      };
      fileProgress?: {
        bookFileId: number;
        positionData: string;
        progressPercent: number;
      };
    } = {
      bookId,
      cbxProgress: {
        page,
        percentage
      }
    };
    if (bookFileId) {
      body.fileProgress = {
        bookFileId,
        positionData: String(page),
        progressPercent: percentage
      };
    }
    return this.http.post<void>(`${this.url}/progress`, body).pipe(
      tap(() => {
        patchBookFieldsInCache(this.queryClient, [{
          bookId,
          fields: {cbxProgress: {page, percentage}}
        }]);
      })
    );
  }

  saveFileProgress(bookId: number, fileProgress: BookFileProgress): Observable<void> {
    return this.http.post<void>(`${this.url}/progress`, {
      bookId,
      fileProgress
    });
  }
}
