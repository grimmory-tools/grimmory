import {MetadataCatalogService} from '../../../../../shared/metadata/metadata-catalog.service';
import {METADATA_PROVIDER_LIST} from '../../../../../shared/metadata/metadata-providers';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {BehaviorSubject} from 'rxjs';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ConfirmationService, MenuItem} from '@openng/optimus-ui/api';
import {TranslocoService} from '@jsverse/transloco';

import {API_CONFIG} from '../../../../../core/config/api-config';
import {flushQueryAsync} from '../../../../../core/testing/query-testing';
import type {BookDetail, BookDetailMetadata, BookFileResponse} from '../../../../book/data/book-response.models';
import {BookFileService} from '../../../../book/service/book-file.service';
import {BOOKS_QUERY_KEY} from '../../../../book/service/book-query-keys';
import {AppSettings} from '../../../../../shared/model/app-settings.model';
import {AppSettingsService} from '../../../../../shared/service/app-settings.service';
import {UrlHelperService} from '../../../../../shared/service/url-helper.service';
import {UserService} from '../../../../settings/user-management/user.service';
import {BookDialogHelperService} from '../../../../book/service/book-dialog-helper.service';
import {LibraryService} from '../../../../book/service/library.service';
import {provideTanStackQuery, QueryClient} from '@tanstack/angular-query';
import {AuthorQueryService} from '../../../../author/data/author-query.service';
import {Router} from '@angular/router';
import {BookNavigationService} from '../../../../book/service/book-navigation.service';
import {MetadataViewerComponent} from './metadata-viewer.component';

interface CurrentUser {
  permissions?: {
    canManageLibrary?: boolean;
    canUpload?: boolean;
    canEmailBook?: boolean;
    canDeleteBook?: boolean;
    canMoveOrganizeFiles?: boolean;
    admin?: boolean;
  };
  userSettings?: {
    metadataCenterViewMode?: 'route' | 'dialog';
  };
}

interface ConfirmationLike {
  message?: string;
  header?: string;
  accept?: () => void;
}

describe('MetadataViewerComponent', () => {
  const api = `${API_CONFIG.BASE_URL}/api/v1`;
  let http: HttpTestingController;
  let queryClient: QueryClient;
  let langChanges: BehaviorSubject<string>;
  const providers = signal(METADATA_PROVIDER_LIST);
  const currentUser = signal<CurrentUser | null>(null);
  const appSettings = signal<AppSettings | null>(null);

  const readBook = vi.fn();

  const downloadFile = vi.fn();
  const downloadAdditionalFile = vi.fn();
  const downloadAllFiles = vi.fn();

  const openAdditionalFileUploaderDialog = vi.fn(() => Promise.resolve(null));
  const openCustomSendDialog = vi.fn(() => Promise.resolve(null));
  const openBookFileAttacherDialog = vi.fn(() => Promise.resolve(null));
  const openFileMoverDialog = vi.fn(() => Promise.resolve(null));
  const openShelfAssignerDialog = vi.fn(() => Promise.resolve(null));

  const findLibraryById = vi.fn(() => ({allowedFormats: ['PDF', 'EPUB']}));
  const routerNavigate = vi.fn(() => Promise.resolve(true));

  let lastConfirmation: ConfirmationLike | null = null;
  const confirm = vi.fn((confirmation: ConfirmationLike) => {
    lastConfirmation = confirmation;
  });
  const translate = vi.fn((key: string, params?: Record<string, unknown>) => {
    const translatedKey = langChanges.value === 'en' ? key : `${langChanges.value}:${key}`;
    if (!params || Object.keys(params).length === 0) {
      return translatedKey;
    }
    return `${translatedKey}:${Object.entries(params).map(([paramKey, value]) => `${paramKey}=${String(value)}`).join(',')}`;
  });
  const getCoverUrl = vi.fn((bookId: number, updatedOn?: string) => `cover:${bookId}:${updatedOn ?? 'none'}`);
  const getAudiobookCoverUrl = vi.fn((bookId: number, updatedOn?: string) => `audio:${bookId}:${updatedOn ?? 'none'}`);
  const getThumbnailUrl = vi.fn((bookId: number, updatedOn?: string) => `thumb:${bookId}:${updatedOn ?? 'none'}`);

  function createFile(
    id: number,
    overrides: Partial<BookFileResponse> = {},
  ): BookFileResponse {
    return {
      id,
      bookId: 21,
      book: true,
      folderBased: false,
      fileName: `file-${id}.epub`,
      filePath: `/books/file-${id}.epub`,
      fileSizeKb: 100,
      ...overrides,
    };
  }

  function createMetadata(overrides: Partial<BookDetailMetadata> = {}): BookDetailMetadata {
    return {
      bookId: 21,
      title: 'Original Title',
      authors: ['Alice'],
      coverUpdatedOn: '2026-03-26',
      audiobookCoverUpdatedOn: '2026-03-26',
      ...overrides,
    };
  }

  function createBook(
    overrides: Partial<BookDetail> = {},
    metadataOverrides: Partial<BookDetailMetadata> = {},
  ): BookDetail {
    return {
      id: 21,
      libraryId: 1,
      libraryName: 'Library',
      metadata: createMetadata(metadataOverrides),
      primaryFile: createFile(1, {bookId: 21, bookType: 'EPUB'}),
      alternativeFormats: [],
      supplementaryFiles: [],
      isPhysical: false,
      ...overrides,
    };
  }

  function createComponent(): MetadataViewerComponent {
    return TestBed.runInInjectionContext(() => new MetadataViewerComponent());
  }

  function runMenuCommand(command: MenuItem['command'] | undefined): void {
    (command as (() => void) | undefined)?.();
  }

  beforeEach(() => {
    langChanges = new BehaviorSubject('en');
    providers.set(METADATA_PROVIDER_LIST);
    currentUser.set(null);
    appSettings.set(null);

    readBook.mockClear();

    downloadFile.mockClear();
    downloadAdditionalFile.mockClear();
    downloadAllFiles.mockClear();

    openAdditionalFileUploaderDialog.mockClear();
    openCustomSendDialog.mockClear();
    openBookFileAttacherDialog.mockClear();
    openFileMoverDialog.mockClear();
    openShelfAssignerDialog.mockClear();

    findLibraryById.mockClear();
    routerNavigate.mockClear();

    confirm.mockClear();
    translate.mockClear();
    getCoverUrl.mockClear();
    getAudiobookCoverUrl.mockClear();
    getThumbnailUrl.mockClear();
    lastConfirmation = null;

    TestBed.configureTestingModule({
      providers: [
        {provide: MetadataCatalogService, useValue: {providers: providers.asReadonly()}},
        {provide: TranslocoService, useValue: {translate, getActiveLang: () => langChanges.value, langChanges$: langChanges}},
        {provide: LibraryService, useValue: {findLibraryById}},
        {
          provide: BookDialogHelperService,
          useValue: {
            openAdditionalFileUploaderDialog,
            openCustomSendDialog,
            openBookFileAttacherDialog,
            openFileMoverDialog,
            openShelfAssignerDialog,
          },
        },
        {provide: BookFileService, useValue: {downloadFile, downloadAdditionalFile, downloadAllFiles}},
        {provide: AuthorQueryService, useValue: {byName: vi.fn()}},
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTanStackQuery(() => new QueryClient()),
        {provide: UrlHelperService, useValue: {getCoverUrl, getAudiobookCoverUrl, getThumbnailUrl}},
        {provide: UserService, useValue: {currentUser}},
        {provide: AppSettingsService, useValue: {appSettings}},
        {provide: ConfirmationService, useValue: {confirm}},
        {provide: Router, useValue: {navigate: routerNavigate}},
        {
          provide: BookNavigationService,
          useValue: {
            readBook,
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    queryClient = TestBed.inject(QueryClient);
  });

  afterEach(() => {
    http.verify();
    queryClient.clear();
  });

  it('builds the read, download, and other menus from the current book', async () => {
    const component = createComponent();
    const richBook = createBook(
      {
        id: 21,
        primaryFile: createFile(1, {bookId: 21, bookType: 'EPUB', fileName: 'main.epub', filePath: '/books/main.epub', fileSizeKb: 2048}),
        alternativeFormats: [
          createFile(2, {bookId: 21, bookType: 'EPUB', fileName: 'alt.epub', filePath: '/books/alt.epub', fileSizeKb: 1024}),
          createFile(3, {bookId: 21, bookType: 'PDF', fileName: 'art.pdf', filePath: '/books/art.pdf', fileSizeKb: 5120}),
        ],
        supplementaryFiles: [
          createFile(4, {bookId: 21, book: false, fileName: 'appendix.txt', filePath: '/books/appendix.txt', fileSizeKb: 12}),
        ],
      },
      {
        bookId: 21,
        seriesName: 'Series One',
        seriesNumber: 3,
      }
    );

    currentUser.set({
      permissions: {
        canManageLibrary: true,
        canUpload: true,
        canEmailBook: true,
        canDeleteBook: true,
        canMoveOrganizeFiles: true,
      },
      userSettings: {
        metadataCenterViewMode: 'route',
      },
    });
    appSettings.set({
      diskType: 'LOCAL',
      metadataProviderSettings: {
        amazon: {domain: 'co.uk'},
      },
    } as AppSettings);

    component.book = richBook;

    const readItems = component.readMenuItems();
    expect(readItems.map(item => item.separator ? 'separator' : item.label)).toEqual([
      'book.menu.readIncognito',
      'metadata.viewer.menuStreamingReader',
      'separator',
      'EPUB',
      'PDF',
    ]);
    expect(readItems[0].command).toBeDefined();
    runMenuCommand(readItems[0].command);
    expect(readBook).toHaveBeenCalledWith(richBook, {peek: true});
    runMenuCommand(readItems[1].command);
    expect(readBook).toHaveBeenLastCalledWith(richBook, {streaming: true});
    runMenuCommand(readItems[3].items?.[0].command);
    expect(readBook).toHaveBeenLastCalledWith(richBook, {bookType: 'EPUB'});

    langChanges.next('fr');
    const translatedReadItems = component.readMenuItems();
    expect(translatedReadItems[0].label).toBe('fr:book.menu.readIncognito');
    expect(translatedReadItems[1].label).toBe('fr:metadata.viewer.menuStreamingReader');
    expect(translatedReadItems[3].items?.map(item => item.label)).toEqual([
      'fr:metadata.viewer.menuStandardReader',
      'fr:metadata.viewer.menuStreamingReader',
    ]);
    langChanges.next('en');

    const downloadItems = component.downloadMenuItems();
    expect(downloadItems.some(item => item.separator)).toBe(true);
    expect(downloadItems[0].label).toContain('EPUB ·');
    expect(downloadItems[3].label).toContain('appendix.txt');
    runMenuCommand(downloadItems[0].command);
    expect(downloadAdditionalFile).toHaveBeenCalledWith(richBook, 2);
    runMenuCommand(downloadItems[3].command);
    expect(downloadAdditionalFile).toHaveBeenCalledWith(richBook, 4);

    const otherItems = component.otherItems();
    expect(otherItems.map(item => item.separator ? 'separator' : item.label)).toEqual([
      'metadata.viewer.menuShelf',
      'metadata.viewer.menuMarkPhysical',
      'metadata.viewer.menuUploadFile',
      'metadata.viewer.menuOrganizeFiles',
      'metadata.viewer.menuSendBook',
      'metadata.viewer.menuDeleteFileFormats',
      'metadata.viewer.menuDeleteSupplementaryFiles',
      'metadata.viewer.menuDeleteBookAllFiles',
    ]);

    runMenuCommand(otherItems[0].command);
    expect(openShelfAssignerDialog).toHaveBeenCalledWith(richBook, null);

    queryClient.setQueryData(BOOKS_QUERY_KEY, [richBook]);
    runMenuCommand(otherItems[1].command);
    await flushQueryAsync(1);
    http.expectOne({method: 'PATCH', url: `${api}/books/21/physical?physical=true`}).flush({...richBook, isPhysical: true});
    await expect.poll(() => queryClient.getQueryState(BOOKS_QUERY_KEY)?.isInvalidated).toBe(true);

    runMenuCommand(otherItems[2].command);
    expect(openAdditionalFileUploaderDialog).toHaveBeenCalledWith(richBook);

    runMenuCommand(otherItems[3].command);
    expect(openFileMoverDialog).toHaveBeenCalledWith(new Set([21]));

    const sendBookItem = otherItems[4];
    runMenuCommand(sendBookItem.items?.[0].command);
    await flushQueryAsync(1);
    http.expectOne({method: 'POST', url: `${api}/email/book/21`}).flush(null);
    await flushQueryAsync(1);
    runMenuCommand(sendBookItem.items?.[1].command);
    expect(openCustomSendDialog).toHaveBeenCalledWith(richBook);

    const deleteFormatItems = otherItems[5].items ?? [];
    runMenuCommand(deleteFormatItems[0].command);
    expect(confirm).toHaveBeenCalled();

    const deleteSupplementaryItems = otherItems[6].items ?? [];
    runMenuCommand(deleteSupplementaryItems[0].command);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('chooses confirmation copy for file deletion branches and runs the accept callbacks', async () => {
    const component = createComponent();
    const book = createBook({
      alternativeFormats: [createFile(3)],
      supplementaryFiles: [createFile(9, {book: false})],
    });
    queryClient.setQueryData(BOOKS_QUERY_KEY, [book]);

    component.deleteBookFile(book, 1, 'primary.epub', true, true);
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deleteOnlyFormatMessage:fileName=primary.epub',
      header: 'metadata.viewer.confirm.deleteOnlyFormatHeader',
    });

    component.deleteBookFile(book, 2, 'primary.epub', true, false);
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deletePrimaryFormatMessage:fileName=primary.epub',
      header: 'metadata.viewer.confirm.deletePrimaryFormatHeader',
    });

    component.deleteBookFile(book, 3, 'alt.pdf', false, false);
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deleteAltFormatMessage:fileName=alt.pdf',
      header: 'metadata.viewer.confirm.deleteAltFormatHeader',
    });
    lastConfirmation?.accept?.();
    await flushQueryAsync(1);
    http.expectOne({method: 'DELETE', url: `${api}/books/21/files/3`}).flush(null);
    await flushQueryAsync(1);

    component.deleteAdditionalFile(21, 9, 'appendix.txt');
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deleteSupplementaryMessage:fileName=appendix.txt',
      header: 'metadata.viewer.confirm.deleteSupplementaryHeader',
    });
    lastConfirmation?.accept?.();
    await flushQueryAsync(1);
    http.expectOne({method: 'DELETE', url: `${api}/books/21/files/9`}).flush(null);
    await expect.poll(() => queryClient.getQueryState(BOOKS_QUERY_KEY)?.isInvalidated).toBe(true);
  });

  it('links provider badges to the provider page sent by the server, including providers with only a link', () => {
    const component = createComponent();
    component.book = createBook({}, {
      goodreadsRating: 4.2,
      amazonRating: 4.5,
      hardcoverRating: 3,
      providerLinks: {
        Amazon: 'https://www.amazon.co.uk/dp/B000',
        GoodReads: 'https://www.goodreads.com/book/show/123',
        Audible: 'https://www.audible.de/pd/B001',
      },
    });

    const badges = component.providerBadges().map(({id, rating, url}) => ({id, rating, url}));
    expect(badges).toEqual([
      {id: 'Amazon', rating: 4.5, url: 'https://www.amazon.co.uk/dp/B000'},
      {id: 'GoodReads', rating: 4.2, url: 'https://www.goodreads.com/book/show/123'},
      {id: 'Hardcover', rating: 3, url: null},
      {id: 'Audible', rating: null, url: 'https://www.audible.de/pd/B001'},
    ]);
  });

  it('formats helper branches for read states, file metadata, and location helpers', () => {
    const component = createComponent();

    expect(component.formatFileSize(null)).toBe('-');
    expect(component.formatFileSize({fileSizeKb: 1536})).toBe('1.50 MB');
    expect(component.truncateFileName('plain-name-without-extension', 12)).toBe('plain-nam...');
    expect(component.truncateFileName('very-long-name.epub', 12)).toBe('very....epub');
    expect(component.getDisplayFormat(createFile(9, {extension: 'pdf'}))).toBe('PDF');
    expect(component.getDisplayFormat(createFile(10, {filePath: '/books/chapter.cbx'}))).toBe('CBX');
    expect(component.getUniqueAlternativeFormats(createBook({
      primaryFile: createFile(1, {bookType: 'EPUB', extension: 'epub'}),
      alternativeFormats: [
        createFile(2, {bookType: 'EPUB', extension: 'epub'}),
        createFile(3, {bookType: 'PDF', extension: 'pdf'}),
        createFile(4, {bookType: 'PDF', extension: 'pdf'}),
      ],
    }))).toEqual(['PDF']);
    expect(component.getFileIcon(null)).toBe('pi pi-file');
    expect(component.getFileIcon('pdf')).toBe('pi pi-file-pdf');
    expect(component.getFileIcon('audiobook')).toBe('pi pi-headphones');
    expect(component.getFileTypeBgColor('PDF')).toBe('var(--book-type-pdf-color, var(--p-gray-500))');
    expect(component.getRatingPercent(4.5)).toBe(90);
    expect(component.getStatusLabel('READING')).toBe('book.filter.readStatus.reading');
    expect(component.getStatusLabel('UNSET')).toBe('book.filter.readStatus.unset');
    expect(component.getBookCoverUrl(createBook())).toBe('cover:21:2026-03-26');
    expect(component.getBookCoverUrl(createBook({primaryFile: createFile(1, {bookType: 'AUDIOBOOK'})}))).toBe('audio:21:2026-03-26');
    expect(component.isMetadataFullyLocked(createMetadata({titleLocked: true, subtitleLocked: false}))).toBe(false);
    expect(component.isMetadataFullyLocked(createMetadata({titleLocked: true, subtitleLocked: true}))).toBe(true);
    expect(component.hasComicMetadata(createBook({metadata: createMetadata({comicMetadata: {issueNumber: '7'}})}))).toBe(true);
    expect(component.hasAnyCreators({pencillers: ['A']})).toBe(true);
    expect(component.formatWebLink('https://example.com/books/very/long/path/segment/that/exceeds/limit')).toContain('example.com');
    expect(component.getChannelLabel(1)).toBe('metadata.viewer.channelMono');
    expect(component.getChannelLabel(2)).toBe('metadata.viewer.channelStereo');
    expect(component.getChannelLabel(6)).toBe('metadata.viewer.channelMultiple:count=6');
  });

});
