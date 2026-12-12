import {computed, DestroyRef, effect, inject, Service} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {from, lastValueFrom, Observable, of} from 'rxjs';
import {catchError, concatMap, map, tap} from 'rxjs/operators';
import {API_CONFIG} from '../../../core/config/api-config';
import {AuthorSummary, AuthorDetails, AuthorSearchResult, AuthorMatchRequest, AuthorMatchResolution, AuthorUpdateRequest} from '../model/author.model';
import {Book} from '../../book/model/book.model';
import {AuthorMatchingService} from '../../author/data/author-matching.service';
import {invalidateAuthors} from '../../author/data/author-query-cache';
import {AuthService} from '../../../shared/service/auth.service';
import {injectQuery, queryOptions, QueryClient} from '@tanstack/angular-query';
import {AUTHORS_QUERY_KEY} from './author-query-keys';
import {invalidateAuthorsQuery, patchAuthorInCache} from './author-query-cache';
import {invalidateAllBookCaches} from '../../book/service/legacy-book-cache';

@Service()
export class AuthorService {

  private readonly http = inject(HttpClient);
  private readonly matching = inject(AuthorMatchingService);
  private readonly authService = inject(AuthService);
  private readonly queryClient = inject(QueryClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly baseUrl = `${API_CONFIG.BASE_URL}/api/v1/authors`;
  private readonly mediaBaseUrl = `${API_CONFIG.BASE_URL}/api/v1/media`;
  private readonly token = this.authService.token;
  private readonly authorInvalidationDebounceMs = 200;
  private authorInvalidationTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly authorsQuery = injectQuery(() => ({
    ...this.getAuthorsQueryOptions(),
    enabled: !!this.token(),
  }));

  readonly allAuthors = computed(() => this.authorsQuery.data() ?? null);
  readonly isAuthorsLoading = computed(() => !!this.token() && this.authorsQuery.isPending());

  constructor() {
    this.destroyRef.onDestroy(() => this.clearAuthorInvalidationTimer());

    effect(() => {
      const token = this.token();
      if (token === null) {
        this.queryClient.removeQueries({queryKey: AUTHORS_QUERY_KEY});
      }
    });
  }

  private getAuthorsQueryOptions() {
    return queryOptions({
      queryKey: AUTHORS_QUERY_KEY,
      queryFn: () => lastValueFrom(this.http.get<AuthorSummary[]>(this.baseUrl))
    });
  }

  invalidateAuthors(): void {
    void invalidateAuthors(this.queryClient);
  }

  async refreshAuthors(): Promise<AuthorSummary[]> {
    await this.queryClient.cancelQueries({queryKey: AUTHORS_QUERY_KEY, exact: true});
    return this.queryClient.fetchQuery({...this.getAuthorsQueryOptions(), staleTime: 0});
  }

  handleNewlyCreatedBook(book: Book): void {
    if (!book.metadata?.authors?.length) {
      return;
    }
    this.debouncedInvalidateAuthors();
  }

  private debouncedInvalidateAuthors(): void {
    this.clearAuthorInvalidationTimer();

    this.authorInvalidationTimer = setTimeout(() => {
      this.authorInvalidationTimer = null;
      invalidateAuthorsQuery(this.queryClient);
    }, this.authorInvalidationDebounceMs);
  }

  private clearAuthorInvalidationTimer(): void {
    if (this.authorInvalidationTimer === null) {
      return;
    }

    clearTimeout(this.authorInvalidationTimer);
    this.authorInvalidationTimer = null;
  }

  patchAuthorInCache(authorId: number, fields: Partial<AuthorSummary>): void {
    patchAuthorInCache(this.queryClient, authorId, fields);
  }

  getAuthorDetails(authorId: number): Observable<AuthorDetails> {
    return this.http.get<AuthorDetails>(`${this.baseUrl}/${authorId}`);
  }

  getAuthorByName(name: string): Observable<AuthorDetails> {
    return this.http.get<AuthorDetails>(`${this.baseUrl}/by-name`, {params: {name}});
  }

  searchAuthorMetadata(authorId: number, query: string, region?: string, asin?: string): Observable<AuthorSearchResult[]> {
    return this.matching.searchAuthorMetadata(authorId, query, region, asin);
  }

  resolveAuthorMatch(authorId: number, authorName: string, region?: string, asin?: string): Observable<AuthorMatchResolution> {
    return this.matching.resolveAuthorMatch(authorId, authorName, region, asin);
  }

  matchAuthor(authorId: number, request: AuthorMatchRequest): Observable<AuthorDetails> {
    return this.matching.matchAuthor(authorId, request);
  }

  quickMatchAuthor(authorId: number, region?: string): Observable<AuthorDetails> {
    return this.http.post<AuthorDetails>(`${this.baseUrl}/${authorId}/quick-match`, null, {
      params: region ? {region} : {},
    });
  }

  updateAuthor(authorId: number, request: AuthorUpdateRequest): Observable<AuthorDetails> {
    return this.http.put<AuthorDetails>(`${this.baseUrl}/${authorId}`, request).pipe(
      tap(() => invalidateAllBookCaches(this.queryClient))
    );
  }

  deleteAuthorPhoto(authorId: number): Observable<AuthorDetails> {
    return this.http.delete<AuthorDetails>(`${this.baseUrl}/${authorId}/photo`);
  }

  unmatchAuthors(authorIds: number[]): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/unmatch`, authorIds);
  }

  deleteAuthors(authorIds: number[]): Observable<void> {
    return this.http.delete<void>(this.baseUrl, {body: authorIds}).pipe(
      tap(() => void invalidateAllBookCaches(this.queryClient))
    );
  }

  deleteAuthorsWithoutBooks(): Observable<number> {
    return this.http.delete<number>(`${this.baseUrl}/without-books`).pipe(
      tap(() => this.invalidateAuthors()),
      concatMap(deletedCount => from(this.refreshAuthors()).pipe(
        map(() => deletedCount),
        // The deletion is already committed; keep its result even if the follow-up read fails.
        catchError(() => of(deletedCount))
      ))
    );
  }

  uploadAuthorPhotoFromUrl(authorId: number, imageUrl: string): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/${authorId}/photo/url`, null, {
      params: {url: imageUrl}
    });
  }

  getUploadAuthorPhotoUrl(authorId: number): string {
    return `${this.baseUrl}/${authorId}/photo/upload`;
  }

  getAuthorPhotoUrl(authorId: number, cacheBuster?: number): string {
    const token = this.authService.getInternalAccessToken();
    let url = `${this.mediaBaseUrl}/author/${authorId}/photo`;
    if (token) {
      url += `?token=${token}`;
    }
    if (cacheBuster) {
      url += (token ? '&' : '?') + 't=' + cacheBuster;
    }
    return url;
  }

  getAuthorThumbnailUrl(authorId: number, cacheBuster?: number): string {
    const token = this.authService.getInternalAccessToken();
    let url = `${this.mediaBaseUrl}/author/${authorId}/thumbnail`;
    if (token) {
      url += `?token=${token}`;
    }
    if (cacheBuster) {
      url += (token ? '&' : '?') + 't=' + cacheBuster;
    }
    return url;
  }
}
