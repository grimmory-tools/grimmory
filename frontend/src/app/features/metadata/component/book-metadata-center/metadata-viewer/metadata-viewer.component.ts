import {Component, computed, inject, Input, input, output, signal} from '@angular/core';
import {Button} from '@openng/optimus-ui/button';
import {DecimalPipe} from '@angular/common';
import type {BookProgressSource} from '../../../../book/data/book-command.models';
import {BookCommandService} from '../../../../book/data/book-command.service';
import {legacyBookCachePatches, withLegacyBookCache} from '../../../../book/service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../../../../book/service/legacy-book-cache';
import {FormsModule} from '@angular/forms';
import {UrlHelperService} from '../../../../../shared/service/url-helper.service';
import {CoverComponent} from '../../../../../shared/components/cover/cover.component';
import {AppRatingComponent} from '../../../../../shared/ui/rating/app-rating.component';
import {UserService} from '../../../../settings/user-management/user.service';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {toSignal} from '@angular/core/rxjs-interop';
import {ProgressBar} from '@openng/optimus-ui/progressbar';
import {Router} from '@angular/router';
import {Menu} from '@openng/optimus-ui/menu';
import {DatePicker} from '@openng/optimus-ui/datepicker';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {TagColor, TagComponent} from '../../../../../shared/components/tag/tag.component';
import {formatRangeToken} from '../../../../../shared/browse/facet-ranges';
import {bookGrimmoryProgress, bookHasGrimmoryProgress} from '../../../../book/data/book-actions';
import {
  BOOK_READ_STATUSES,
  type BookDetail,
  type BookDetailMetadata,
  type BookFileType,
  type BookReadStatus,
} from '../../../../book/data/book-response.models';
import {
  BOOK_READ_STATUS_LABEL_KEYS,
  bookAgeRatingLabelKey,
  bookContentRatingLabelKey,
  bookReadStatusLabelKey,
  CLEAR_BOOK_READ_STATUS,
  findBookMatchScoreBand,
} from '../../../../book/data/book-values';
import {LanguageResolverService} from '../../../../../shared/service/language-resolver.service';
import {OptimusBookStepperComponent} from '../optimus-book-stepper/optimus-book-stepper.component';
import {MetadataTabsComponent} from './metadata-tabs/metadata-tabs.component';
import {BookActionsComponent} from './book-actions/book-actions.component';
import {ComicMetadataComponent} from './comic-metadata/comic-metadata.component';
import {formatFileSize, getDisplayFormat, getFileExtension, getFileTypeBgColor} from './book-file-display';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {injectMutation, QueryClient} from '@tanstack/angular-query';
import {AuthorQueryService} from '../../../../author/data/author-query.service';
import DOMPurify from 'dompurify';
import {MetadataCatalogService} from '../../../../../shared/metadata/metadata-catalog.service';
import {AppButtonComponent} from '../../../../../shared/ui/button/app-button.component';
import {METADATA_PROVIDER_SCORE_FIELDS, METADATA_PROVIDER_URL_FIELDS} from '../../../../../shared/metadata/metadata-fields';
import type {MetadataProviderId} from '../../../../../shared/metadata/metadata-providers';

interface ProviderBadge {
  id: MetadataProviderId;
  labelKey: string;
  rating: number | null;
  tooltip: string | undefined;
  url: string | null;
}

const PAGE_COUNT_RANGES = [
  {min: 0, max: 50},
  {min: 50, max: 100},
  {min: 100, max: 200},
  {min: 200, max: 400},
  {min: 400, max: 600},
  {min: 600, max: 1000},
  {min: 1000, max: null},
] as const;

@Component({
  selector: 'app-metadata-viewer',
  standalone: true,
  templateUrl: './metadata-viewer.component.html',
  styleUrl: './metadata-viewer.component.scss',
  imports: [Button, AppRatingComponent, FormsModule, Tooltip, DecimalPipe, ProgressBar, Menu, DatePicker, ProgressSpinner, TagComponent, BookActionsComponent, ComicMetadataComponent, MetadataTabsComponent, TranslocoDirective, TranslocoPipe, CoverComponent, AppButtonComponent, OptimusBookStepperComponent]
})
export class MetadataViewerComponent {
  private readonly bookCommands = inject(BookCommandService);
  private readonly t = inject(TranslocoService);
  private readonly authorQueries = inject(AuthorQueryService);
  private readonly queryClient = inject(QueryClient);
  protected urlHelper = inject(UrlHelperService);
  protected userService = inject(UserService);
  protected languageResolver = inject(LanguageResolverService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly router = inject(Router);
  private readonly catalog = inject(MetadataCatalogService);
  private readonly currentBook = signal<BookDetail | null>(null);

  private readonly readStatusMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setReadStatus(), legacyBookCachePatches.readStatus));
  private readonly resetProgressMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.resetProgress(), legacyBookCachePatches.resetProgress));
  private readonly setPersonalRatingMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setPersonalRating(), invalidateAllLegacyBooks));
  private readonly resetPersonalRatingMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.resetPersonalRating(), invalidateAllLegacyBooks));
  private readonly setDateFinishedMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setDateFinished(), invalidateAllLegacyBooks));

  @Input()
  set book(value: BookDetail | null) {
    this.currentBook.set(value);

    if (!value?.metadata) {
      return;
    }

    this.selectedReadStatus = value.readStatus ?? 'UNREAD';
  }

  get book(): BookDetail | null {
    return this.currentBook();
  }

  private readonly activeLang = toSignal(this.t.langChanges$, {initialValue: this.t.getActiveLang()});
  protected readonly grimmoryProgress = computed(() => {
    const book = this.currentBook();
    return book ? bookGrimmoryProgress(book) : null;
  });
  protected readonly canResetGrimmoryProgress = computed(() => {
    const book = this.currentBook();
    return book !== null && bookHasGrimmoryProgress(book);
  });
  protected readonly progressCount = computed(() => {
    const book = this.currentBook();
    return [this.grimmoryProgress(), book?.koreaderProgress?.percentage, book?.koboProgress?.percentage]
      .filter(percentage => percentage != null).length;
  });

  readonly providerBadges = computed((): ProviderBadge[] => {
    const metadata = this.currentBook()?.metadata;
    if (!metadata) {
      return [];
    }

    return this.catalog.providers().map(provider => {
      const score = (role: 'rating' | 'reviewCount') => {
        const field = METADATA_PROVIDER_SCORE_FIELDS.find(candidate => candidate.provider === provider.id && candidate.providerRole === role);
        return (field ? metadata[field.name] : null) ?? null;
      };

      const urlField = METADATA_PROVIDER_URL_FIELDS
        .find(candidate => candidate.provider == provider.id);
      const urlFieldName = urlField?.name

      const rating = score('rating');

      const url = (urlFieldName !== undefined ? metadata[urlFieldName] : null) ?? null;

      return {
        id: provider.id,
        labelKey: provider.labelKey,
        rating,
        tooltip: this.ratingTooltip(rating, score('reviewCount')),
        url,
      };
    }).filter(provider => provider.rating !== null || provider.url !== null);
  });

  private ratingTooltip(rating: number | null, reviewCount: number | null): string | undefined {
    if (rating === null) return undefined;
    return reviewCount === null
      ? this.t.translate('metadata.viewer.ratingTooltipNoReviews', {rating}, this.activeLang())
      : this.t.translate('metadata.viewer.ratingTooltip', {rating, reviews: reviewCount.toLocaleString()}, this.activeLang());
  }

  isExpanded = false;
  protected readonly tagLimit = 6;
  readonly formatFileSize = formatFileSize;
  readonly getDisplayFormat = getDisplayFormat;
  readonly getFileTypeBgColor = getFileTypeBgColor;
  protected readonly genresExpanded = signal(false);
  protected readonly moodsExpanded = signal(false);
  protected readonly tagsExpanded = signal(false);
  isComicSectionExpanded = true;
  showFilePath = false;
  selectedReadStatus: BookReadStatus = 'UNREAD';
  readonly isEditingDateFinished = signal(false);
  editDateFinished: Date | null = null;

  readStatusOptions = BOOK_READ_STATUSES.map(status => ({
    value: status,
    labelKey: BOOK_READ_STATUS_LABEL_KEYS[status],
  }));
  readonly position = input<{current: number; total: number} | null>(null);
  readonly previousBookClicked = output<void>();
  readonly nextBookClicked = output<void>();
  readonly openBook = output<number>();


  sanitizeDescription(html: string | null | undefined): string {
    return html ? DOMPurify.sanitize(html) : '';
  }

  updateReadStatus(status: BookReadStatus): void {
    if (!status) {
      return;
    }

    const book = this.book;
    if (!book?.id) {
      return;
    }

    this.readStatusMutation.mutate({bookIds: [book.id], status});
  }

  resetProgress(book: BookDetail, source: BookProgressSource): void {
    this.confirmationService.confirm({
      message: this.t.translate('metadata.viewer.confirm.resetProgressMessage', { title: book.metadata?.title }),
      header: this.t.translate('metadata.viewer.confirm.resetProgressHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.t.translate('common.yes'),
      rejectLabel: this.t.translate('common.cancel'),
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => this.resetProgressMutation.mutate({bookIds: [book.id], source}),
    });
  }

  onPersonalRatingChange(book: BookDetail, stars: number): void {
    if (stars === 0) {
      this.resetPersonalRating(book);
      return;
    }
    this.setPersonalRatingMutation.mutate({bookId: book.id, rating: stars * 2});
  }

  resetPersonalRating(book: BookDetail): void {
    this.resetPersonalRatingMutation.mutate({bookId: book.id});
  }

  goToAuthorBooks(author: string): void {
    this.queryClient.query(this.authorQueries.byName(author)).then(
      (authorDetails) => {
        void this.router.navigate(['/author', authorDetails.id]);
      },
      () => {
        this.navigateToFilteredBooks('author', author);
      }
    );
  }

  goToCategory(category: string): void {
    this.navigateToFilteredBooks('genre', category);
  }

  goToMood(mood: string): void {
    this.navigateToFilteredBooks('mood', mood);
  }

  goToTag(tag: string): void {
    this.navigateToFilteredBooks('tag', tag);
  }

  goToSeries(seriesName: string): void {
    this.router.navigate(['/series', seriesName]);
  }

  goToPublisher(publisher: string): void {
    this.navigateToFilteredBooks('publisher', publisher);
  }

  goToLibrary(libraryId: number): void {
    void this.router.navigate(['/library', libraryId, 'books']);
  }

  goToShelf(shelfId: number): void {
    void this.router.navigate(['/shelf', shelfId, 'books']);
  }

  goToPublishedYear(publishedDate: string): void {
    const year = this.extractYear(publishedDate);
    if (year) {
      this.navigateToFilteredBooks('published_year', year);
    }
  }

  goToLanguage(language: string): void {
    this.navigateToFilteredBooks('language', language);
  }

  goToFileType(filePath: string | undefined): void {
    const fileType = getFileExtension(filePath);
    if (fileType) {
      let filterValue = fileType.toUpperCase();
      if (['CBR', 'CBZ', 'CB7', 'CBT'].includes(filterValue)) {
        filterValue = 'CBX';
      }
      if (["MP3", "M4A", "M4B", "OPUS"].includes(filterValue)) {
        filterValue = 'AUDIOBOOK';
      }
      this.navigateToFilteredBooks('file_type', filterValue);
    }
  }

  goToReadStatus(status: BookReadStatus): void {
    this.navigateToFilteredBooks('read_status', status);
  }

  goToPageCountRange(pageCount: number): void {
    const range = PAGE_COUNT_RANGES.find(r => pageCount >= r.min && (r.max == null || pageCount < r.max));
    const token = range && formatRangeToken(range);
    if (token) {
      this.navigateToFilteredBooks('page_count', token);
    }
  }

  goToMatchScoreRange(score: number): void {
    const band = findBookMatchScoreBand(score);
    const token = band && formatRangeToken(band);
    if (token) {
      this.navigateToFilteredBooks('match_score', token);
    }
  }

  goToAgeRating(ageRating: number): void {
    this.navigateToFilteredBooks('age_rating', ageRating.toString());
  }

  goToContentRating(contentRating: string): void {
    this.navigateToFilteredBooks('content_rating', contentRating);
  }

  getAgeRatingLabel(ageRating: number): string {
    const labelKey = bookAgeRatingLabelKey(ageRating);
    return labelKey ? this.t.translate(labelKey) : String(ageRating);
  }

  getContentRatingLabel(contentRating: string): string {
    const labelKey = bookContentRatingLabelKey(contentRating);
    return labelKey ? this.t.translate(labelKey) : contentRating;
  }

  private extractYear(dateString: string | null | undefined): string | null {
    if (!dateString) return null;
    const yearMatch = dateString.match(/\d{4}/);
    return yearMatch ? yearMatch[0] : null;
  }

  private navigateToFilteredBooks(filterKey: string, filterValue: string): void {
    this.router.navigate(['/all-books'], {
      queryParams: {
        facet: `${filterKey}:${filterValue}`,
      }
    });
  }

  isMetadataFullyLocked(metadata: BookDetailMetadata): boolean {
    const locks = Object.entries(metadata).filter(([key]) => key.endsWith('Locked'));
    return locks.length > 0 && locks.every(([, value]) => value === true);
  }

  getUniqueAlternativeFormatTypes(book: BookDetail): BookFileType[] {
    if (!book.alternativeFormats?.length) return [];
    const primaryType = book.primaryFile?.bookType;
    const uniqueTypes = new Set<BookFileType>();
    for (const format of book.alternativeFormats) {
      if (format.bookType && format.bookType !== primaryType) {
        uniqueTypes.add(format.bookType);
      }
    }
    return [...uniqueTypes];
  }

  getUniqueAlternativeFormats(book: BookDetail): string[] {
    if (!book.alternativeFormats?.length) return [];
    const primaryFormat = getDisplayFormat(book.primaryFile);
    const uniqueFormats = new Set<string>();
    for (const format of book.alternativeFormats) {
      const formatType = getDisplayFormat(format);
      if (formatType && formatType !== primaryFormat) {
        uniqueFormats.add(formatType);
      }
    }
    return [...uniqueFormats];
  }

  getStatusColor(status: string | null | undefined): TagColor {
    const normalized = status?.toUpperCase() ?? '';
    switch (normalized) {
      case 'UNREAD':
        return 'gray';
      case 'PAUSED':
        return 'zinc';
      case 'READING':
        return 'blue';
      case 'RE_READING':
        return 'indigo';
      case 'READ':
        return 'green';
      case 'PARTIALLY_READ':
        return 'yellow';
      case 'ABANDONED':
        return 'red';
      case 'WONT_READ':
        return 'pink';
      default:
        return 'gray';
    }
  }

  getProgressColor(progress: number | null | undefined): TagColor {
    if (progress == null) return 'gray';
    return 'blue';
  }

  getKoProgressColor(progress: number | null | undefined): TagColor {
    if (progress == null) return 'gray';
    return 'amber';
  }

  getKOReaderPercentage(book: BookDetail): number | null {
    const p = book?.koreaderProgress?.percentage;
    return p != null ? Math.round(p * 10) / 10 : null;
  }

  getRatingPercent(rating: number | null | undefined): number {
    if (rating == null) return 0;
    return Math.round((rating / 5) * 100);
  }

  readStatusMenuItems = this.readStatusOptions.map(option => ({
    label: this.t.translate(option.labelKey),
    command: () => this.updateReadStatus(option.value)
  }));

  getStatusLabel(status: BookReadStatus): string {
    return this.t.translate(bookReadStatusLabelKey(status) ?? BOOK_READ_STATUS_LABEL_KEYS[CLEAR_BOOK_READ_STATUS]);
  }


  formatDate(dateString: string | undefined): string {
    if (!dateString) return '';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  toggleDateFinishedEdit(book: BookDetail): void {
    if (this.isEditingDateFinished()) {
      this.isEditingDateFinished.set(false);
      this.editDateFinished = null;
    } else {
      this.isEditingDateFinished.set(true);
      this.editDateFinished = book.dateFinished ? new Date(book.dateFinished) : new Date();
    }
  }

  saveDateFinished(book: BookDetail): void {
    if (!book || !this.editDateFinished) return;

    this.setDateFinishedMutation.mutate({bookId: book.id, dateFinished: this.editDateFinished.toISOString()}, {
      onSuccess: () => {
        this.isEditingDateFinished.set(false);
        this.editDateFinished = null;
      },
    });
  }

  cancelDateFinishedEdit(): void {
    this.isEditingDateFinished.set(false);
    this.editDateFinished = null;
  }

  getBookCoverUrl(book: BookDetail): string | null {
    const isAudiobook = book.primaryFile?.bookType === 'AUDIOBOOK';
    return isAudiobook
      ? this.urlHelper.getAudiobookCoverUrl(book.id, book.metadata?.audiobookCoverUpdatedOn)
      : this.urlHelper.getCoverUrl(book.id, book.metadata?.coverUpdatedOn);
  }

  // Audiobook metadata helpers
  isAudiobook(book: BookDetail): boolean {
    return book?.primaryFile?.bookType === 'AUDIOBOOK';
  }

  hasAudiobookMetadata(book: BookDetail): boolean {
    const audio = book?.metadata?.audiobookMetadata;
    if (!audio) return false;
    return !!(
      audio.durationSeconds ||
      audio.bitrate ||
      audio.sampleRate ||
      audio.channels ||
      audio.codec ||
      audio.chapterCount ||
      book.metadata?.narrator ||
      book.metadata?.abridged != null
    );
  }

  formatDuration(seconds: number): string {
    if (!seconds) return '-';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  }

  formatSampleRate(sampleRate: number): string {
    if (!sampleRate) return '-';
    return `${(sampleRate / 1000).toFixed(1)} kHz`;
  }

  getChannelLabel(channels: number): string {
    switch (channels) {
      case 1:
        return this.t.translate('metadata.viewer.channelMono');
      case 2:
        return this.t.translate('metadata.viewer.channelStereo');
      default:
        return this.t.translate('metadata.viewer.channelMultiple', { count: channels });
    }
  }

  goToNarrator(narrator: string): void {
    this.navigateToFilteredBooks('narrator', narrator);
  }
}
