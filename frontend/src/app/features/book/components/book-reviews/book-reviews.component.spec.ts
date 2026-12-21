import {HttpTestingController} from '@angular/common/http/testing';
import {ComponentFixture, TestBed} from '@angular/core/testing';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {TranslocoService} from '@jsverse/transloco';

import {API_CONFIG} from '../../../../core/config/api-config';
import {createAuthServiceStub, createQueryClientHarness, flushQueryAsync} from '../../../../core/testing/query-testing';
import {AuthService} from '../../../../shared/service/auth.service';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {UserService} from '../../../settings/user-management/user.service';
import type {BookReviewResponse} from '../../data/book-response.models';
import {BookReviewsComponent} from './book-reviews.component';

interface ConfirmationLike {
  message?: string;
  header?: string;
  accept?: () => void;
}

function createReview(id: number, overrides: Partial<BookReviewResponse> = {}): BookReviewResponse {
  return {
    id,
    metadataProvider: 'goodreads',
    reviewerName: `Reviewer ${id}`,
    title: `Review ${id}`,
    rating: 4,
    date: `2026-03-${String(id).padStart(2, '0')}T12:00:00.000Z`,
    body: `Review body ${id}`,
    country: 'US',
    spoiler: false,
    followersCount: 10,
    textReviewsCount: 20,
    ...overrides,
  };
}

describe('BookReviewsComponent', () => {
  let component: BookReviewsComponent;
  let fixture: ComponentFixture<BookReviewsComponent>;
  let http: HttpTestingController;
  const reviewsUrl = `${API_CONFIG.BASE_URL}/api/v1/reviews`;
  let confirmationService: {
    confirm: ReturnType<typeof vi.fn>;
  };
  let userService: {
    currentUser: ReturnType<typeof vi.fn>;
  };
  let appSettingsService: {
    appSettings: ReturnType<typeof vi.fn>;
  };
  let translate: ReturnType<typeof vi.fn>;
  let lastConfirmation: ConfirmationLike | null;

  async function loadReviews(reviews: BookReviewResponse[]): Promise<void> {
    await flushQueryAsync();
    http.expectOne({method: 'GET', url: `${reviewsUrl}/book/42`}).flush(reviews);
    await flushQueryAsync();
  }

  beforeEach(() => {
    lastConfirmation = null;
    confirmationService = {
      confirm: vi.fn((confirmation: ConfirmationLike) => {
        lastConfirmation = confirmation;
      }),
    };
    userService = {
      currentUser: vi.fn(() => ({
        permissions: {
          admin: false,
          canEditMetadata: true,
        },
      })),
    };
    appSettingsService = {
      appSettings: vi.fn(() => ({
        metadataPublicReviewsSettings: {
          downloadEnabled: false,
        },
      })),
    };
    translate = vi.fn((key: string, params?: Record<string, unknown>) => (
      params ? `${key}:${JSON.stringify(params)}` : key
    ));

    TestBed.configureTestingModule({
      providers: [
        ...createQueryClientHarness().providers,
        {provide: AuthService, useValue: createAuthServiceStub()},
        {provide: ConfirmationService, useValue: confirmationService},
        {provide: UserService, useValue: userService},
        {provide: AppSettingsService, useValue: appSettingsService},
        {provide: TranslocoService, useValue: {translate}},
      ],
    });
    TestBed.overrideComponent(BookReviewsComponent, {set: {template: '', imports: []}});

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(BookReviewsComponent);
    fixture.componentRef.setInput('bookId', 42);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('loads reviews and sorts them by date', async () => {
    const undated = createReview(1, {date: undefined});
    const oldest = createReview(2, {date: '2026-03-02T12:00:00.000Z'});
    const newest = createReview(3, {date: '2026-03-03T12:00:00.000Z'});

    await loadReviews([oldest, undated, newest]);

    expect(component.reviews().map(review => review.id)).toEqual([3, 2, 1]);
    expect(component.loading()).toBe(false);
  });

  it('refreshes reviews and clears revealed spoilers', async () => {
    const spoilerReview = createReview(5, {spoiler: true});
    await loadReviews([spoilerReview]);
    component.revealSpoiler(spoilerReview.id);

    component.fetchNewReviews();
    await flushQueryAsync();

    expect(component.loading()).toBe(true);
    http.expectOne({method: 'POST', url: `${reviewsUrl}/book/42/refresh`}).flush([]);
    await loadReviews([createReview(4), spoilerReview]);

    expect(component.reviews().map(review => review.id)).toEqual([5, 4]);
    expect(component.isSpoilerRevealed(spoilerReview.id)).toBe(false);
    expect(component.loading()).toBe(false);
  });

  it('confirms single-review deletion, removes the review, and recomputes spoiler state', async () => {
    const keepReview = createReview(1, {spoiler: false});
    const deleteReview = createReview(2, {spoiler: true});
    await loadReviews([keepReview, deleteReview]);
    component.revealSpoiler(deleteReview.id);
    expect(component.allSpoilersRevealed()).toBe(true);

    component.deleteReview(deleteReview);
    await flushQueryAsync();
    http.expectNone({method: 'DELETE'});

    lastConfirmation?.accept?.();
    await flushQueryAsync();

    expect(confirmationService.confirm).toHaveBeenCalledOnce();
    expect(lastConfirmation).toMatchObject({
      message: 'book.reviews.confirm.deleteMessage:{"reviewer":"Reviewer 2"}',
      header: 'book.reviews.confirm.deleteHeader',
    });
    http.expectOne({method: 'DELETE', url: `${reviewsUrl}/2`}).flush(null);
    await loadReviews([keepReview]);

    expect(component.reviews()).toEqual([keepReview]);
    expect(component.allSpoilersRevealed()).toBe(false);
  });

  it('confirms deleting all reviews and clears them after the accept callback succeeds', async () => {
    await loadReviews([createReview(7), createReview(8)]);

    component.deleteAllReviews();
    await flushQueryAsync();
    http.expectNone({method: 'DELETE'});

    lastConfirmation?.accept?.();
    await flushQueryAsync();

    expect(confirmationService.confirm).toHaveBeenCalledOnce();
    expect(lastConfirmation).toMatchObject({
      message: 'book.reviews.confirm.deleteAllMessage:{"count":2}',
      header: 'book.reviews.confirm.deleteAllHeader',
    });
    http.expectOne({method: 'DELETE', url: `${reviewsUrl}/book/42`}).flush(null);
    await loadReviews([]);

    expect(component.reviews()).toEqual([]);
  });

  it('sends lock and unlock actions', async () => {
    const lockUrl = `${API_CONFIG.BASE_URL}/api/v1/books/metadata/toggle-field-locks`;
    await loadReviews([]);

    component.toggleReviewsLock();
    await flushQueryAsync();
    const lock = http.expectOne({method: 'PUT', url: lockUrl});
    expect(lock.request.body).toEqual({bookIds: [42], fieldActions: {reviewsLocked: 'LOCK'}});
    lock.flush(null);
    await loadReviews([]);

    fixture.componentRef.setInput('reviewsLocked', true);
    component.toggleReviewsLock();
    await flushQueryAsync();
    const unlock = http.expectOne({method: 'PUT', url: lockUrl});
    expect(unlock.request.body).toEqual({bookIds: [42], fieldActions: {reviewsLocked: 'UNLOCK'}});
  });

  it('tracks spoiler visibility for individual and bulk reveal flows', async () => {
    const firstSpoiler = createReview(9, {spoiler: true});
    const secondSpoiler = createReview(10, {spoiler: true});
    const nonSpoiler = createReview(11, {spoiler: false});
    await loadReviews([firstSpoiler, secondSpoiler, nonSpoiler]);

    component.revealSpoiler(firstSpoiler.id);
    expect(component.isSpoilerRevealed(firstSpoiler.id)).toBe(true);
    expect(component.allSpoilersRevealed()).toBe(false);

    component.toggleSpoilerVisibility();
    expect(component.isSpoilerRevealed(secondSpoiler.id)).toBe(true);
    expect(component.allSpoilersRevealed()).toBe(true);

    component.toggleSpoilerVisibility();
    expect(component.isSpoilerRevealed(firstSpoiler.id)).toBe(false);
    expect(component.allSpoilersRevealed()).toBe(false);
  });

  it('toggles sort order and reorders dated and undated reviews accordingly', async () => {
    const newest = createReview(12, {date: '2026-03-12T12:00:00.000Z'});
    const oldest = createReview(13, {date: '2026-03-01T12:00:00.000Z'});
    const undated = createReview(14, {date: undefined});
    await loadReviews([newest, undated, oldest]);

    component.toggleSortOrder();
    expect(component.sortAscending()).toBe(true);
    expect(component.reviews().map(review => review.id)).toEqual([14, 13, 12]);

    component.toggleSortOrder();
    expect(component.sortAscending()).toBe(false);
    expect(component.reviews().map(review => review.id)).toEqual([12, 13, 14]);
  });

  it('derives permission and app-setting state and exposes helper formatting behavior', () => {
    expect(component.hasPermission()).toBe(true);
    expect(component.reviewDownloadEnabled()).toBe(false);
    expect(component.getProviderSeverity('amazon')).toBe('warn');
    expect(component.getProviderSeverity('goodreads')).toBe('success');
    expect(component.formatDate('2026-03-28T12:00:00.000Z')).toBe('March 28, 2026');
  });
});
