import {ChangeDetectionStrategy, computed, Component, inject, input, linkedSignal, output} from '@angular/core';
import {UpperCasePipe} from '@angular/common';
import {injectInfiniteQuery, injectQuery} from '@tanstack/angular-query';
import type {BookDetail, BookFileResponse} from '../../../../../book/data/book-response.models';
import {
  bookActionPermissions,
  bookAllFiles,
  bookContentFiles,
  canDetachBookFile,
  isOnlyContentFile,
} from '../../../../../book/data/book-actions';
import {UserService} from '../../../../../settings/user-management/user.service';
import {BookNavigationService, type ReadOptions} from '../../../../../book/service/book-navigation.service';
import {BookMenuComponent} from '../../../../../book/components/book-menu/book-menu.component';
import {BookRowComponent} from '../../../../../book/components/book-row/book-row.component';
import {type BookSortTerm} from '../../../../../book/data/book-query-params';
import {BookQueryService} from '../../../../../book/data/book-query.service';
import {createBrowseResults} from '../../../../../../shared/browse/results';
import {Tab, TabList, TabPanel, TabPanels, Tabs} from '@openng/optimus-ui/tabs';
import {BookReviewsComponent} from '../../../../../book/components/book-reviews/book-reviews.component';
import {BookNotesComponent} from '../../../../../book/components/book-notes/book-notes-component';
import {BookReadingSessionsComponent} from '../../book-reading-sessions/book-reading-sessions.component';
import {Button} from '@openng/optimus-ui/button';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {AppSettingsService} from '../../../../../../shared/service/app-settings.service';
import {UrlHelperService} from '../../../../../../shared/service/url-helper.service';
import {AppButtonComponent} from '../../../../../../shared/ui/button/app-button.component';
import {CoverComponent} from '../../../../../../shared/components/cover/cover.component';
import {BookMetadataManageService} from '../../../../../book/service/book-metadata-manage.service';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {ReadingQueryService} from '../../../../../reading/data/reading-query.service';

export interface DownloadEvent {
  book: BookDetail;
}

export interface DownloadAdditionalFileEvent {
  book: BookDetail;
  fileId: number;
}

export interface DownloadAllFilesEvent {
  book: BookDetail;
}

export interface DeleteBookFileEvent {
  book: BookDetail;
  fileId: number;
  fileName: string;
  isPrimary: boolean;
  isOnlyFormat: boolean;
}

export interface DeleteSupplementaryFileEvent {
  bookId: number;
  fileId: number;
  fileName: string;
}

export interface DetachBookFileEvent {
  book: BookDetail;
  fileId: number;
  fileName: string;
}

type MetadataTabValue = 'series' | 'similar' | 'covers' | 'chapters' | 'files' | 'notes' | 'sessions' | 'reviews';
interface MetadataTab {
  value: MetadataTabValue;
  icon: string;
  labelKey: string;
}

const metadataTab = (value: MetadataTabValue, icon: string, labelKey: string): MetadataTab => ({value, icon, labelKey});

const SERIES_SORT: readonly BookSortTerm[] = [{key: 'seriesNumber', direction: 'asc'}];
const ROW_SIZE = 24;

@Component({
  selector: 'app-metadata-tabs',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Tab,
    TabList,
    TabPanel,
    TabPanels,
    Tabs,
    BookMenuComponent,
    BookRowComponent,
    BookReviewsComponent,
    BookNotesComponent,
    BookReadingSessionsComponent,
    Button,
    AppButtonComponent,
    Tooltip,
    UpperCasePipe,
    TranslocoDirective,
    TranslocoPipe,
    CoverComponent
  ],
  templateUrl: './metadata-tabs.component.html',
  styleUrl: './metadata-tabs.component.scss'
})
export class MetadataTabsComponent {
  private readonly bookQuery = inject(BookQueryService);
  private readonly userService = inject(UserService);
  private readonly appSettingsService = inject(AppSettingsService);
  protected urlHelper = inject(UrlHelperService);
  private readonly bookNavigation = inject(BookNavigationService);
  private readonly bookMetadataManageService = inject(BookMetadataManageService);
  private readonly readingQueries = inject(ReadingQueryService);
  private readonly t = inject(TranslocoService);
  readonly book = input.required<BookDetail>();

  readonly openBook = output<number>();
  readonly downloadBook = output<DownloadEvent>();
  readonly downloadFile = output<DownloadAdditionalFileEvent>();
  readonly downloadAllFiles = output<DownloadAllFilesEvent>();
  readonly deleteBookFile = output<DeleteBookFileEvent>();
  readonly deleteSupplementaryFile = output<DeleteSupplementaryFileEvent>();
  readonly detachBookFile = output<DetachBookFileEvent>();

  private readonly seriesName = computed(() => this.book().metadata?.seriesName);
  private readonly similarEnabled = computed(() => this.appSettingsService.appSettings()?.similarBookRecommendation ?? false);

  readonly supportsDualCovers = computed(() => this.bookMetadataManageService.supportsDualCovers(this.book()));
  protected readonly actionPermissions = computed(() =>
    bookActionPermissions(this.userService.currentUser()?.permissions));
  private readonly hasAudiobookFormat = computed(() =>
    bookContentFiles(this.book()).some(file => file.bookType === 'AUDIOBOOK'));
  private readonly allFiles = computed(() => bookAllFiles(this.book()));
  protected readonly fileCount = computed(() => this.allFiles().length);
  protected readonly detachableFileIds = computed(() => new Set(this.actionPermissions().canManageLibrary
    ? this.allFiles().map(file => file.id).filter(fileId => canDetachBookFile(this.book(), fileId))
    : []));
  readonly availableTabs = computed<MetadataTab[]>(() => [
    ...(this.seriesName() ? [metadataTab('series', 'pi pi-ethereum', 'moreInSeries')] : []),
    ...(this.similarEnabled() ? [metadataTab('similar', 'pi pi-bookmark', 'similarBooks')] : []),
    ...(this.supportsDualCovers() ? [metadataTab('covers', 'pi pi-images', 'covers')] : []),
    ...(this.hasAudiobookFormat() ? [metadataTab('chapters', 'pi pi-headphones', 'chapters')] : []),
    metadataTab('files', 'pi pi-folder-open', 'files'),
    metadataTab('notes', 'pi pi-pen-to-square', 'notes'),
    metadataTab('sessions', 'pi pi-clock', 'readingSessions'),
    metadataTab('reviews', 'pi pi-comments', 'reviews'),
  ]);
  readonly activeTab = linkedSignal<MetadataTab[], MetadataTabValue>({
    source: this.availableTabs,
    computation: (availableTabs, previous) =>
      previous && availableTabs.some(tab => tab.value === previous.value)
        ? previous.value
        : availableTabs[0]?.value ?? 'similar',
  });

  protected readonly seriesQuery = injectInfiniteQuery(() => ({
    ...this.bookQuery.infinitePage({facets: {series: {include: [this.seriesName() ?? ''], exclude: []}}, sort: SERIES_SORT, size: ROW_SIZE}),
    enabled: this.activeTab() === 'series',
  }));
  protected readonly seriesResults = createBrowseResults({
    query: this.seriesQuery,
    listKey: computed(() => this.seriesName() ?? ''),
    artworkUrls: () => [],
    scrollToTop: () => undefined,
  });
  protected readonly seriesCards = computed(() => {
    const bookId = this.book().id;
    return this.seriesResults.items().filter(book => book.id !== bookId).map(book => ({book}));
  });
  protected readonly similarQuery = injectQuery(() => ({
    ...this.bookQuery.recommendations(this.book().id, ROW_SIZE),
    enabled: this.activeTab() === 'similar',
  }));
  protected readonly similarCards = computed(() => (this.similarQuery.data() ?? []).map(book => ({book})));

  protected readonly audiobookInfoQuery = injectQuery(() => ({
    ...this.readingQueries.audiobookInfo(this.book().id, null),
    enabled: this.activeTab() === 'chapters',
  }));

  protected readBook(book: BookDetail, options?: ReadOptions): void {
    this.bookNavigation.readBook(book, options);
  }

  download(book: BookDetail): void {
    this.downloadBook.emit({ book });
  }

  downloadAdditionalFile(book: BookDetail, fileId: number): void {
    this.downloadFile.emit({ book, fileId });
  }

  downloadAll(book: BookDetail): void {
    this.downloadAllFiles.emit({ book });
  }

  deleteFile(book: BookDetail, fileId: number, fileName: string, isPrimary: boolean): void {
    this.deleteBookFile.emit({ book, fileId, fileName, isPrimary, isOnlyFormat: isOnlyContentFile(book, fileId) });
  }

  deleteSupplementary(bookId: number, fileId: number, fileName: string): void {
    this.deleteSupplementaryFile.emit({ bookId, fileId, fileName });
  }

  detachFile(book: BookDetail, fileId: number, fileName: string): void {
    this.detachBookFile.emit({ book, fileId, fileName });
  }

  getFileSizeInMB(fileInfo: Pick<BookFileResponse, 'fileSizeKb'> | null | undefined): string {
    const sizeKb = fileInfo?.fileSizeKb;
    return sizeKb != null ? `${(sizeKb / 1024).toFixed(2)} MB` : '-';
  }

  getFileExtension(filePath?: string): string | null {
    if (!filePath) return null;
    const parts = filePath.split('.');
    if (parts.length < 2) return null;
    return parts.pop()?.toUpperCase() || null;
  }

  getFileIcon(fileType: string | null): string {
    if (!fileType) return 'pi pi-file';
    switch (fileType.toLowerCase()) {
      case 'pdf':
        return 'pi pi-file-pdf';
      case 'epub':
      case 'mobi':
      case 'azw3':
        return 'pi pi-book';
      case 'cbz':
      case 'cbr':
      case 'cbx':
        return 'pi pi-image';
      case 'audiobook':
      case 'm4b':
      case 'm4a':
      case 'mp3':
      case 'opus':
        return 'pi pi-headphones';
      default:
        return 'pi pi-file';
    }
  }

  getFileTypeBgColor(fileType: string | null | undefined): string {
    if (!fileType) return 'var(--p-gray-500)';
    const type = fileType.toLowerCase();
    return `var(--book-type-${type}-color, var(--p-gray-500))`;
  }

  onTabChange(value: string | number | undefined): void {
    if (typeof value === 'string' && this.availableTabs().some(tab => tab.value === value)) {
      this.activeTab.set(value as MetadataTabValue);
    }
  }

  formatDuration(ms: number): string {
    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (n: number) => n.toString().padStart(2, '0');
    return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
  }

  formatSampleRate(sampleRate: number): string {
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
}
