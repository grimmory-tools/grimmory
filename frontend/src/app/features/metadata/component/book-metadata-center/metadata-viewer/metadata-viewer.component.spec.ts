import {MetadataCatalogService} from '../../../../../shared/metadata/metadata-catalog.service';
import {METADATA_PROVIDER_LIST} from '../../../../../shared/metadata/metadata-providers';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {BehaviorSubject} from 'rxjs';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {TranslocoService} from '@jsverse/transloco';

import {createBook, createFile, createMetadata} from './metadata-viewer.testing';
import {UrlHelperService} from '../../../../../shared/service/url-helper.service';
import {UserService} from '../../../../settings/user-management/user.service';
import {provideTanStackQuery, QueryClient} from '@tanstack/angular-query';
import {AuthorQueryService} from '../../../../author/data/author-query.service';
import {Router} from '@angular/router';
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

describe('MetadataViewerComponent', () => {
  let http: HttpTestingController;
  let queryClient: QueryClient;
  let langChanges: BehaviorSubject<string>;
  const providers = signal(METADATA_PROVIDER_LIST);
  const currentUser = signal<CurrentUser | null>(null);

  const routerNavigate = vi.fn(() => Promise.resolve(true));

  const confirm = vi.fn();
  const translate = vi.fn((key: string, params?: Record<string, unknown>) => {
    const translatedKey = langChanges.value === 'en' ? key : `${langChanges.value}:${key}`;
    if (!params) {
      return translatedKey;
    }
    return `${translatedKey}:${Object.entries(params).map(([paramKey, value]) => `${paramKey}=${String(value)}`).join(',')}`;
  });
  const getCoverUrl = vi.fn((bookId: number, updatedOn?: string) => `cover:${bookId}:${updatedOn ?? 'none'}`);
  const getAudiobookCoverUrl = vi.fn((bookId: number, updatedOn?: string) => `audio:${bookId}:${updatedOn ?? 'none'}`);
  const getThumbnailUrl = vi.fn((bookId: number, updatedOn?: string) => `thumb:${bookId}:${updatedOn ?? 'none'}`);

  function createComponent(): MetadataViewerComponent {
    return TestBed.runInInjectionContext(() => new MetadataViewerComponent());
  }

  beforeEach(() => {
    langChanges = new BehaviorSubject('en');
    providers.set(METADATA_PROVIDER_LIST);
    currentUser.set(null);

    routerNavigate.mockClear();

    confirm.mockClear();
    translate.mockClear();
    getCoverUrl.mockClear();
    getAudiobookCoverUrl.mockClear();
    getThumbnailUrl.mockClear();

    TestBed.configureTestingModule({
      providers: [
        {provide: MetadataCatalogService, useValue: {providers: providers.asReadonly()}},
        {provide: TranslocoService, useValue: {translate, getActiveLang: () => langChanges.value, langChanges$: langChanges}},
        {provide: AuthorQueryService, useValue: {byName: vi.fn()}},
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTanStackQuery(() => new QueryClient()),
        {provide: UrlHelperService, useValue: {getCoverUrl, getAudiobookCoverUrl, getThumbnailUrl}},
        {provide: UserService, useValue: {currentUser}},
        {provide: ConfirmationService, useValue: {confirm}},
        {provide: Router, useValue: {navigate: routerNavigate}},
      ],
    });
    http = TestBed.inject(HttpTestingController);
    queryClient = TestBed.inject(QueryClient);
  });

  afterEach(() => {
    http.verify();
    queryClient.clear();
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
    expect(component.getFileTypeBgColor('PDF')).toBe('var(--book-type-pdf-color, var(--p-gray-500))');
    expect(component.getRatingPercent(4.5)).toBe(90);
    expect(component.getStatusLabel('READING')).toBe('book.filter.readStatus.reading');
    expect(component.getStatusLabel('UNSET')).toBe('book.filter.readStatus.unset');
    expect(component.getBookCoverUrl(createBook())).toBe('cover:21:2026-03-26');
    expect(component.getBookCoverUrl(createBook({primaryFile: createFile(1, {bookType: 'AUDIOBOOK'})}))).toBe('audio:21:2026-03-26');
    expect(component.isMetadataFullyLocked(createMetadata({titleLocked: true, subtitleLocked: false}))).toBe(false);
    expect(component.isMetadataFullyLocked(createMetadata({titleLocked: true, subtitleLocked: true}))).toBe(true);
    expect(component.getChannelLabel(1)).toBe('metadata.viewer.channelMono');
    expect(component.getChannelLabel(2)).toBe('metadata.viewer.channelStereo');
    expect(component.getChannelLabel(6)).toBe('metadata.viewer.channelMultiple:count=6');
  });

});
