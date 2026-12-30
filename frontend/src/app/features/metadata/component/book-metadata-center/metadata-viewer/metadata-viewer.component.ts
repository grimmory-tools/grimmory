import {Component, computed, inject, input, linkedSignal, output, signal} from '@angular/core';
import {Button} from '@openng/optimus-ui/button';
import {DecimalPipe} from '@angular/common';
import {injectBookProgressReset} from '../../../../book/components/book-progress-reset';
import {BookReadStatusMenuComponent} from '../../../../book/components/book-read-status-menu/book-read-status-menu.component';
import {BookCommandService} from '../../../../book/data/book-command.service';
import {legacyBookCachePatches, withLegacyBookCache} from '../../../../book/service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../../../../book/service/legacy-book-cache';
import {FormsModule} from '@angular/forms';
import {UrlHelperService} from '../../../../../shared/service/url-helper.service';
import {CoverComponent} from '../../../../../shared/components/cover/cover.component';
import {formatMediumDate} from '../../../../../shared/util/date-format';
import {AppRatingComponent} from '../../../../../shared/ui/rating/app-rating.component';
import {UserService} from '../../../../settings/user-management/user.service';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {ProgressBar} from '@openng/optimus-ui/progressbar';
import {Router, RouterLink} from '@angular/router';
import {DatePicker} from '@openng/optimus-ui/datepicker';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {TagColor, TagComponent} from '../../../../../shared/components/tag/tag.component';
import {formatRangeToken} from '../../../../../shared/browse/facet-ranges';
import {bookFurthestGrimmoryProgress, bookProgressText, isMetadataFullyLocked} from '../../../../book/data/book-actions';
import {
  type BookDetail,
  type BookReadStatus,
} from '../../../../book/data/book-response.models';
import {
  BOOK_READ_STATUS_LABEL_KEYS,
  bookAgeRatingLabelKey,
  bookContentRatingLabelKey,
  CLEAR_BOOK_READ_STATUS,
  findBookMatchScoreBand,
} from '../../../../book/data/book-values';
import {LanguageResolverService} from '../../../../../shared/service/language-resolver.service';
import {OptimusBookStepperComponent} from '../optimus-book-stepper/optimus-book-stepper.component';
import {MetadataTabsComponent} from './metadata-tabs/metadata-tabs.component';
import {BookActionsComponent} from './book-actions/book-actions.component';
import {ComicMetadataComponent} from './comic-metadata/comic-metadata.component';
import {bookFormats, formatFileSize, getFileTypeBgColor} from './book-file-display';
import {TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';
import {injectMutation, QueryClient} from '@tanstack/angular-query';
import {AuthorQueryService} from '../../../../author/data/author-query.service';
import DOMPurify from 'dompurify';
import {MetadataCatalogService} from '../../../../../shared/metadata/metadata-catalog.service';
import {AppButtonComponent} from '../../../../../shared/ui/button/app-button.component';
import {AppMenuTriggerDirective} from '../../../../../shared/ui/menu/app-menu-trigger.directive';
import {METADATA_FIELDS, METADATA_PROVIDER_SCORE_FIELDS, METADATA_PROVIDER_URL_FIELDS} from '../../../../../shared/metadata/metadata-fields';

const READ_STATUS_COLORS = {
  UNREAD: 'gray',
  READING: 'blue',
  RE_READING: 'indigo',
  READ: 'green',
  PARTIALLY_READ: 'yellow',
  PAUSED: 'zinc',
  WONT_READ: 'pink',
  ABANDONED: 'red',
  UNSET: 'gray',
} as const satisfies Record<BookReadStatus, TagColor>;

const TAG_COLORS = {categories: 'red', moods: 'indigo', tags: 'green'} as const;

@Component({
  selector: 'app-metadata-viewer',
  templateUrl: './metadata-viewer.component.html',
  styleUrl: './metadata-viewer.component.scss',
  imports: [Button, AppRatingComponent, FormsModule, Tooltip, DecimalPipe, ProgressBar, AppMenuTriggerDirective, BookReadStatusMenuComponent, DatePicker, ProgressSpinner, RouterLink, TagComponent, BookActionsComponent, ComicMetadataComponent, MetadataTabsComponent, TranslocoDirective, TranslocoPipe, CoverComponent, AppButtonComponent, OptimusBookStepperComponent]
})
export class MetadataViewerComponent {
  private readonly bookCommands = inject(BookCommandService);
  private readonly authorQueries = inject(AuthorQueryService);
  private readonly queryClient = inject(QueryClient);
  private readonly urlHelper = inject(UrlHelperService);
  private readonly router = inject(Router);
  private readonly catalog = inject(MetadataCatalogService);
  protected readonly languageResolver = inject(LanguageResolverService);
  protected readonly currentUser = inject(UserService).currentUser;

  readonly book = input.required<BookDetail | null>();
  readonly position = input<{current: number; total: number} | null>(null);
  readonly previousBookClicked = output<void>();
  readonly nextBookClicked = output<void>();
  readonly openBook = output<number>();

  private readonly readStatusMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setReadStatus(), legacyBookCachePatches.readStatus));
  protected readonly resetProgress = injectBookProgressReset();
  private readonly setPersonalRatingMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setPersonalRating(), invalidateAllLegacyBooks));
  private readonly resetPersonalRatingMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.resetPersonalRating(), invalidateAllLegacyBooks));
  private readonly setDateFinishedMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setDateFinished(), invalidateAllLegacyBooks));

  private readonly bookId = computed(() => this.book()?.id);
  private readonly metadata = computed(() => this.book()?.metadata);

  protected readonly tagLimit = 6;
  protected readonly emptyValue = '—';
  protected readonly readStatusLabelKeys = BOOK_READ_STATUS_LABEL_KEYS;
  protected readonly readStatusColors = READ_STATUS_COLORS;
  protected readonly formatFileSize = formatFileSize;
  protected readonly formatMediumDate = formatMediumDate;
  protected readonly progressText = bookProgressText;
  protected readonly getFileTypeBgColor = getFileTypeBgColor;

  protected readonly coverUrl = computed(() => {
    const book = this.book();
    if (!book) return null;
    return book.primaryFile?.bookType === 'AUDIOBOOK'
      ? this.urlHelper.getAudiobookCoverUrl(book.id, book.metadata?.audiobookCoverUpdatedOn)
      : this.urlHelper.getCoverUrl(book.id, book.metadata?.coverUpdatedOn);
  });
  protected readonly grimmoryProgress = computed(() => {
    const book = this.book();
    return book ? bookFurthestGrimmoryProgress(book) : null;
  });
  protected readonly progressSources = computed(() => ([
    {source: 'GRIMMORY', styleSuffix: '', percentage: this.grimmoryProgress()},
    {source: 'KOREADER', label: 'koreaderProgressLabel', styleSuffix: '-ko', percentage: this.book()?.koreaderProgress?.percentage},
    {source: 'KOBO', label: 'koboProgressLabel', styleSuffix: '-kobo', percentage: this.book()?.koboProgress?.percentage},
  ] as const).filter(({percentage}) => percentage != null));

  protected readonly metadataLocked = computed(() => isMetadataFullyLocked(this.metadata()));
  protected readonly formats = computed(() => {
    const book = this.book();
    return book ? bookFormats(book) : [];
  });
  protected readonly providerBadges = computed(() => {
    const metadata = this.metadata();
    return this.catalog.providers().map(({id, labelKey}) => {
      const score = (role: 'rating' | 'reviewCount') => {
        const field = METADATA_PROVIDER_SCORE_FIELDS.find(({provider, providerRole}) => provider === id && providerRole === role);
        return (field && metadata?.[field.name]) ?? null;
      };
      const urlField = METADATA_PROVIDER_URL_FIELDS.find(({provider}) => provider === id);
      return {id, labelKey, rating: score('rating'), reviewCount: score('reviewCount'), url: (urlField && metadata?.[urlField.name]) ?? null};
    }).filter(({rating, url}) => rating !== null || url !== null);
  });
  protected readonly tagGroups = METADATA_FIELDS
    .filter(field => field.model === 'book' && field.kind === 'set')
    .map(({name, facet, labelKey}) => ({
      name, facet, labelKey, color: TAG_COLORS[name],
      expanded: linkedSignal({source: this.bookId, computation: () => false}),
    }));

  protected readonly matchScoreRange = computed(() => {
    const band = findBookMatchScoreBand(this.book()?.metadataMatchScore);
    return band && formatRangeToken(band);
  });
  protected readonly isbn = computed(() =>
    [this.metadata()?.isbn13, this.metadata()?.isbn10].filter(Boolean).join(' / '));
  protected readonly ageRatingLabelKey = computed(() => bookAgeRatingLabelKey(this.metadata()?.ageRating));
  protected readonly contentRatingLabelKey = computed(() => bookContentRatingLabelKey(this.metadata()?.contentRating));
  protected readonly audiobook = computed(() =>
    this.book()?.primaryFile?.bookType === 'AUDIOBOOK' ? this.metadata()?.audiobookMetadata : undefined);
  protected readonly description = computed(() => DOMPurify.sanitize(this.metadata()?.description ?? ''));

  protected readonly readStatus = computed(() => this.book()?.readStatus ?? CLEAR_BOOK_READ_STATUS);
  private readonly savedRating = computed(() => (this.book()?.personalRating ?? 0) / 2);
  protected readonly personalRating = linkedSignal({source: this.bookId, computation: this.savedRating});
  protected readonly isEditingDateFinished = linkedSignal({source: this.bookId, computation: () => false});
  protected readonly editDateFinished = signal<Date | null>(null);

  protected readonly isDescriptionExpanded = linkedSignal({source: this.bookId, computation: () => false});
  protected readonly isComicSectionExpanded = linkedSignal({source: this.bookId, computation: () => true});
  protected readonly isFilePathVisible = linkedSignal({source: this.bookId, computation: () => false});

  protected updateReadStatus(book: BookDetail, status: BookReadStatus): void {
    this.readStatusMutation.mutate({bookIds: [book.id], status});
  }

  protected updatePersonalRating(book: BookDetail, stars: number): void {
    this.personalRating.set(stars);
    const onError = () => {
      if (this.bookId() === book.id) this.personalRating.set(this.savedRating());
    };
    if (stars === 0) {
      this.resetPersonalRatingMutation.mutate({bookId: book.id}, {onError});
    } else {
      this.setPersonalRatingMutation.mutate({bookId: book.id, rating: stars * 2}, {onError});
    }
  }

  protected goToAuthor(author: string): void {
    this.queryClient.query(this.authorQueries.byName(author)).then(
      ({id}) => void this.router.navigate(['/author', id]),
      () => void this.router.navigate(['/all-books'], {queryParams: {facet: `author:${author}`}}),
    );
  }

  protected startDateFinishedEdit(dateFinished: string): void {
    this.editDateFinished.set(new Date(dateFinished));
    this.isEditingDateFinished.set(true);
  }

  protected saveDateFinished(book: BookDetail): void {
    const dateFinished = this.editDateFinished();
    if (!dateFinished) return;

    this.setDateFinishedMutation.mutate({bookId: book.id, dateFinished: dateFinished.toISOString()}, {
      onSuccess: () => {
        if (this.bookId() === book.id) this.isEditingDateFinished.set(false);
      },
    });
  }

  protected formatDuration(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
  }
}
