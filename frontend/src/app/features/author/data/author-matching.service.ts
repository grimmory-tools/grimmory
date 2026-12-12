import {HttpClient} from '@angular/common/http';
import {inject, Service} from '@angular/core';
import {map, Observable, of, switchMap} from 'rxjs';
import {API_CONFIG} from '../../../core/config/api-config';
import {AuthorDetails, AuthorMatchRequest, AuthorMatchResolution, AuthorSearchResult} from '../../author-browser/model/author.model';

@Service()
export class AuthorMatchingService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${API_CONFIG.BASE_URL}/api/v1/authors`;

  searchAuthorMetadata(authorId: number, query: string, region?: string, asin?: string): Observable<AuthorSearchResult[]> {
    const params: Record<string, string> = {};
    if (region) {
      params['region'] = region;
    }
    if (asin) {
      params['asin'] = asin;
    } else {
      params['q'] = query;
    }
    return this.http.get<AuthorSearchResult[]>(`${this.baseUrl}/${authorId}/search-metadata`, {params});
  }

  resolveAuthorMatch(authorId: number, authorName: string, region?: string, asin?: string): Observable<AuthorMatchResolution> {
    const searchByName = () => this.searchAuthorMetadata(authorId, authorName, region);
    const search$ = asin
      ? this.searchAuthorMetadata(authorId, authorName, region, asin).pipe(
        switchMap(results => results.length > 0 ? of(results) : searchByName())
      )
      : searchByName();

    return search$.pipe(
      map(results => {
        const uniqueCandidates = new Map<string, AuthorSearchResult>();
        for (const result of results) {
          const candidateId = result.providerId ?? result.asin ?? result.name;
          if (!uniqueCandidates.has(candidateId)) {
            uniqueCandidates.set(candidateId, result);
          }
        }
        return [...uniqueCandidates.values()];
      }),
      switchMap(candidates => {
        if (candidates.length === 0) {
          return of({status: 'not-found'} as const);
        }
        if (candidates.length > 1) {
          return of({status: 'ambiguous', candidates} as const);
        }
        const candidate = candidates[0];
        return this.matchAuthor(authorId, {
          source: candidate.source,
          providerId: candidate.providerId ?? candidate.asin,
          asin: candidate.asin,
          region,
        }).pipe(map(author => ({status: 'matched', author, candidate} as const)));
      })
    );
  }

  matchAuthor(authorId: number, request: AuthorMatchRequest): Observable<AuthorDetails> {
    return this.http.post<AuthorDetails>(`${this.baseUrl}/${authorId}/match`, request);
  }
}
