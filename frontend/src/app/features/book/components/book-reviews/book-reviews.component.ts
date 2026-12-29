import {Component, computed, effect, inject, input, linkedSignal, signal} from '@angular/core';
import {injectMutation, injectQuery} from '@tanstack/angular-query';

import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {Tag} from '@openng/optimus-ui/tag';
import {Button} from '@openng/optimus-ui/button';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {UserService} from '../../../settings/user-management/user.service';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {bookActionPermissions} from '../../data/book-actions';
import {BookCommandService} from '../../data/book-command.service';
import {BookQueryService} from '../../data/book-query.service';
import type {BookReviewResponse} from '../../data/book-response.models';
import {legacyBookCachePatches, withLegacyBookCache} from '../../service/book-command-legacy-adapter';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {MetadataCatalogService} from '../../../../shared/metadata/metadata-catalog.service';
import {AppButtonComponent} from '../../../../shared/ui/button/app-button.component';
import {AppRatingComponent} from '../../../../shared/ui/rating/app-rating.component';

@Component({
  selector: 'app-book-reviews',
  standalone: true,
  imports: [ProgressSpinner, AppRatingComponent, Tag, Button, AppButtonComponent, Tooltip, TranslocoDirective, TranslocoPipe],
  templateUrl: './book-reviews.component.html',
  styleUrl: './book-reviews.component.scss'
})
export class BookReviewsComponent {
  private readonly bookQueries = inject(BookQueryService);
  private readonly bookCommands = inject(BookCommandService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly userService = inject(UserService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly t = inject(TranslocoService);
  protected readonly catalog = inject(MetadataCatalogService);
  readonly bookId = input.required<number>();
  readonly reviewsLocked = input(false);

  protected readonly reviewsQuery = injectQuery(() => this.bookQueries.reviews(this.bookId()));
  private readonly refreshMutation = injectMutation(() => this.bookCommands.refreshReviews());
  private readonly autoDownloadMutation = injectMutation(() => ({
    ...this.bookCommands.refreshReviews(),
    meta: {errorToast: false},
  }));
  protected readonly lockMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setMetadataFieldLocks(), legacyBookCachePatches.metadataFieldLocks));
  private readonly deleteMutation = injectMutation(() => this.bookCommands.deleteReview());
  private readonly deleteAllMutation = injectMutation(() => this.bookCommands.deleteAllReviews());

  readonly sortAscending = signal(false);
  private readonly revealedSpoilers = signal<ReadonlySet<number>>(new Set());
  readonly reviews = computed(() =>
    sortReviewsByDate(this.reviewsQuery.data() ?? [], this.sortAscending()));
  private readonly spoilerIds = computed(() =>
    this.reviews().filter(review => review.spoiler).map(review => review.id));
  readonly allSpoilersRevealed = computed(() =>
    this.spoilerIds().length > 0 && this.spoilerIds().every(id => this.revealedSpoilers().has(id)));
  private readonly refreshing = computed(() => {
    const bookId = this.bookId();
    const fetching = this.refreshMutation.isPending() && this.refreshMutation.variables().bookId === bookId;
    const autoDownloading = this.autoDownloadMutation.isPending() && this.autoDownloadMutation.variables().bookId === bookId;
    return fetching || autoDownloading;
  });
  readonly loading = computed(() => this.reviewsQuery.isPending() || this.refreshing());

  readonly hasPermission = computed(() =>
    bookActionPermissions(this.userService.currentUser()?.permissions).canEditMetadata);
  private readonly reviewSettings = computed(() => this.appSettingsService.appSettings()?.metadataPublicReviewsSettings);
  readonly reviewDownloadEnabled = computed(() => this.reviewSettings()?.downloadEnabled ?? true);
  private readonly autoDownloadEnabled = computed(() =>
    this.hasPermission() && !!this.reviewSettings()?.downloadEnabled && !!this.reviewSettings()?.autoDownloadEnabled);

  private readonly autoDownloadDue = linkedSignal({
    source: this.bookId,
    computation: () => this.autoDownloadEnabled(),
  });

  constructor() {
    effect(() => {
      if (!this.autoDownloadDue() || !this.reviewsQuery.isSuccess() || this.reviewsQuery.isFetching()) return;

      this.autoDownloadDue.set(false);
      if (this.reviews().length === 0 && !this.reviewsLocked()) {
        this.autoDownloadMutation.mutate({bookId: this.bookId()});
      }
    });
  }

  fetchNewReviews(): void {
    if (this.loading() || this.reviewsLocked()) return;

    this.revealedSpoilers.set(new Set());
    this.refreshMutation.mutate({bookId: this.bookId()});
  }

  deleteAllReviews(): void {
    const bookId = this.bookId();
    this.confirmationService.confirm({
      message: this.t.translate('book.reviews.confirm.deleteAllMessage', {count: this.reviews().length}),
      header: this.t.translate('book.reviews.confirm.deleteAllHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => this.deleteAllMutation.mutate({bookId})
    });
  }

  toggleSpoilerVisibility(): void {
    this.revealedSpoilers.set(new Set(this.allSpoilersRevealed() ? [] : this.spoilerIds()));
  }

  toggleReviewsLock(): void {
    this.lockMutation.mutate({
      bookIds: [this.bookId()],
      fieldActions: {reviewsLocked: this.reviewsLocked() ? 'UNLOCK' : 'LOCK'},
    });
  }

  toggleSortOrder(): void {
    this.sortAscending.update(ascending => !ascending);
  }

  deleteReview(review: BookReviewResponse): void {
    const bookId = this.bookId();
    this.confirmationService.confirm({
      message: this.t.translate('book.reviews.confirm.deleteMessage', {reviewer: review.reviewerName || 'Anonymous'}),
      header: this.t.translate('book.reviews.confirm.deleteHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => this.deleteMutation.mutate({bookId, reviewId: review.id})
    });
  }

  revealSpoiler(reviewId: number): void {
    this.revealedSpoilers.update(revealed => new Set(revealed).add(reviewId));
  }

  formatDate(dateString: string): string {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  }

  isSpoilerRevealed(reviewId: number): boolean {
    return this.revealedSpoilers().has(reviewId);
  }

  getProviderSeverity(provider: string): 'success' | 'warn' {
    switch (provider?.toLowerCase()) {
      case 'amazon':
        return 'warn';
      default:
        return 'success';
    }
  }
}

function sortReviewsByDate(reviews: readonly BookReviewResponse[], ascending: boolean): BookReviewResponse[] {
  return [...reviews].sort((a, b) => {
    if (!a.date && !b.date) return 0;
    if (!a.date) return ascending ? -1 : 1;
    if (!b.date) return ascending ? 1 : -1;

    const dateA = new Date(a.date).getTime();
    const dateB = new Date(b.date).getTime();

    return ascending ? dateA - dateB : dateB - dateA;
  });
}
