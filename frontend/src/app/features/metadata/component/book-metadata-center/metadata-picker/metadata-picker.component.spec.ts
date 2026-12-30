import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {API_CONFIG} from '../../../../../core/config/api-config';
import {createQueryClientHarness, flushQueryAsync} from '../../../../../core/testing/query-testing';

import type {BookDetail, BookDetailMetadata} from '../../../../book/data/book-response.models';
import {AppSettings} from '../../../../../shared/model/app-settings.model';
import {AppSettingsService} from '../../../../../shared/service/app-settings.service';
import {UrlHelperService} from '../../../../../shared/service/url-helper.service';
import {getTranslocoModule} from '../../../../../core/testing/transloco-testing';
import {MetadataPickerComponent} from './metadata-picker.component';

describe('MetadataPickerComponent', () => {
  const appSettings = signal<AppSettings | null>(null);
  const metadataUrl = `${API_CONFIG.BASE_URL}/api/v1/books/21/metadata?mergeCategories=false&replaceMode=REPLACE_WHEN_PROVIDED`;
  const getThumbnailUrl = vi.fn((bookId: number, updatedOn?: string) => `thumb:${bookId}:${updatedOn ?? 'none'}`);
  const getCoverUrl = vi.fn((bookId: number, updatedOn?: string) => `cover:${bookId}:${updatedOn ?? 'none'}`);
  const getAudiobookCoverUrl = vi.fn((bookId: number, updatedOn?: string) => `audio-cover:${bookId}:${updatedOn ?? 'none'}`);

  function createMetadata(overrides: Partial<BookDetailMetadata> = {}) {
    return {
      bookId: 21,
      title: 'Original Title',
      subtitle: 'Original Subtitle',
      authors: ['Alice'],
      categories: ['Fantasy'],
      description: 'Original description',
      provider: 'Google',
      coverUpdatedOn: '2026-03-26',
      titleLocked: true,
      comicMetadata: {
        issueNumber: '1',
      },
      ...overrides,
    };
  }

  function createBook(metadata: Partial<BookDetailMetadata> = {}, overrides: Partial<BookDetail> = {}): BookDetail {
    return {
      id: 21,
      libraryId: 1,
      libraryName: 'Library',
      metadata: createMetadata(metadata),
      primaryFile: {id: 1, bookId: 21, book: true, folderBased: false, fileName: 'book.epub', bookType: 'EPUB'},
      alternativeFormats: [],
      supplementaryFiles: [],
      isPhysical: false,
      ...overrides,
    };
  }

  beforeEach(async () => {
    appSettings.set(null);
    getThumbnailUrl.mockClear();
    getCoverUrl.mockClear();
    getAudiobookCoverUrl.mockClear();

    await TestBed.configureTestingModule({
      imports: [getTranslocoModule({preloadLangs: true})],
      providers: [
        {provide: AppSettingsService, useValue: {appSettings}},
        ...createQueryClientHarness().providers,
        {
          provide: UrlHelperService,
          useValue: {getThumbnailUrl, getCoverUrl, getAudiobookCoverUrl},
        },
      ]
    }).compileComponents();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('syncs provider field visibility from app settings', () => {
    appSettings.set({
      metadataProviderSpecificFields: {
        googleId: true,
        audibleId: true,
        amazonRating: false,
      },
    } as AppSettings);

    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    const providerFields = component.sections().find(section => section.key === 'providers')?.fields ?? [];

    expect(providerFields.map(field => field.name)).toContain('googleId');
    expect(providerFields.map(field => field.name)).toContain('audibleId');
    expect(providerFields.map(field => field.name)).not.toContain('amazonRating');
  });

  it('patches book metadata into the form and resets review state when a new book arrives', () => {
    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    component.reviewMode = true;
    component.copiedFields = {title: true};
    component.savedFields.set({title: true});
    component.hoveredFields = {title: true};
    component.fetchedMetadata = createMetadata({provider: 'Comicvine'});

    component.book = createBook();

    expect(component.currentBookId).toBe(21);
    expect(component.metadataForm.get('title')?.value).toBe('Original Title');
    expect(component.metadataForm.get('authors')?.value).toEqual(['Alice']);
    expect(component.metadataForm.get('title')?.disabled).toBe(false);
    expect(component.sections().find(section => section.key === 'comicDetails')?.hasData).toBe(true);
    expect(component.copiedFields).toEqual({});
    expect(component.savedFields()).toEqual({});
    expect(component.hoveredFields).toEqual({});
  });

  it('copies fetched values and resets fields back to the original metadata', () => {
    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    component.fetchedMetadata = createMetadata({
      title: 'Fetched Title',
      provider: 'Audible',
      thumbnailUrl: 'https://covers.example/audiobook.jpg',
      comicMetadata: {issueNumber: '7'},
    });
    component.book = createBook();

    component.copyFetchedToCurrent('title');
    expect(component.metadataForm.get('title')?.value).toBe('Fetched Title');
    expect(component.isValueCopied('title')).toBe(true);

    component.copyFetchedToCurrent('audiobookThumbnailUrl');
    expect(component.metadataForm.get('audiobookThumbnailUrl')?.value).toBe('https://covers.example/audiobook.jpg');
    expect(component.isValueCopied('audiobookThumbnailUrl')).toBe(true);

    component.resetField('title');
    expect(component.metadataForm.get('title')?.value).toBe('Original Title');
    expect(component.isValueCopied('title')).toBe(false);
  });

  it('saves metadata and marks copied fields as saved', async () => {
    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    component.fetchedMetadata = createMetadata();
    component.book = createBook();
    component.copiedFields = {title: true};
    component.metadataForm.get('titleLocked')?.setValue(false);
    component.metadataForm.get('title')?.enable();
    component.metadataForm.get('title')?.setValue('Updated Title');

    const saving = component.onSave();
    await flushQueryAsync();
    const request = TestBed.inject(HttpTestingController).expectOne({method: 'PUT', url: metadataUrl});
    expect(request.request.body).toMatchObject({metadata: {title: 'Updated Title'}, clearFlags: {title: false}});
    request.flush({bookId: 21});

    await saving;
    expect(component.isSaving()).toBe(false);
    expect(component.isValueSaved('title')).toBe(true);
  });

  it('passes non-empty numeric text through on save instead of clearing it', async () => {
    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    component.fetchedMetadata = createMetadata();
    component.book = createBook({pageCount: 250, seriesNumber: 2});
    component.metadataForm.get('pageCount')?.setValue('250x');
    component.metadataForm.get('seriesNumber')?.setValue('');

    const saving = component.onSave();
    await flushQueryAsync();
    const request = TestBed.inject(HttpTestingController).expectOne(metadataUrl);
    expect(request.request.body).toMatchObject({
      metadata: {pageCount: '250x', seriesNumber: undefined},
      clearFlags: {pageCount: false, seriesNumber: true},
    });
    request.flush(null, {status: 400, statusText: 'Bad Request'});
    await saving;
    expect(component.isSaving()).toBe(false);
  });

  it('uploads an Audible cover when its fetched cover was copied', async () => {
    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    component.fetchedMetadata = createMetadata({
      provider: 'Audible',
      thumbnailUrl: 'https://covers.example/audiobook.jpg',
    });
    component.book = createBook();
    component.copiedFields = {audiobookThumbnailUrl: true};

    const http = TestBed.inject(HttpTestingController);
    const saving = component.onSave();
    await flushQueryAsync();
    http.expectOne(metadataUrl).flush({bookId: 21});
    component.reviewMode = true;
    component.book = createBook();
    component.fetchedMetadata = createMetadata();
    await flushQueryAsync();
    const cover = http.expectOne({method: 'POST', url: `${API_CONFIG.BASE_URL}/api/v1/books/21/metadata/audiobook-cover/from-url`});
    expect(cover.request.body).toEqual({url: 'https://covers.example/audiobook.jpg'});
    expect(component.isSaving()).toBe(true);
    cover.flush(null);

    await saving;
    expect(component.isValueSaved('audiobookThumbnailUrl')).toBe(true);
  });

  it('toggles individual and all lock states', async () => {
    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    component.fetchedMetadata = createMetadata();
    component.book = createBook();

    component.toggleLock('coverLocked');
    expect(component.metadataForm.get('coverLocked')?.value).toBe(true);
    expect(component.metadataForm.get('thumbnailUrl')?.disabled).toBe(false);
    expect(component.metadataForm.get('reviewsLocked')).toBeNull();

    component.lockAll();
    component.unlockAll();

    for (const locks of [
      {coverLocked: true, subtitleLocked: false},
      {coverLocked: true, subtitleLocked: true},
      {coverLocked: false, subtitleLocked: false},
    ]) {
      await flushQueryAsync();
      const request = TestBed.inject(HttpTestingController).expectOne(metadataUrl);
      expect(request.request.body).toMatchObject({metadata: locks});
      request.flush({bookId: 21});
    }
    await flushQueryAsync();
  });

  it('tracks hover state for copied fields that are not saved', () => {
    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    component.copiedFields = {title: true};
    component.savedFields.set({title: false});

    component.onMouseEnter('title');
    expect(component.hoveredFields['title']).toBe(true);

    component.onMouseLeave('title');
    expect(component.hoveredFields['title']).toBe(false);
  });

  it('emits when navigating back', () => {
    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    const goBackEmit = vi.spyOn(component.goBack, 'emit');

    component.goBackClick();

    expect(goBackEmit).toHaveBeenCalledWith(true);
  });

  it('reports audiobook provider values and dual-cover support', () => {
    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    const book = createBook({}, {
      isPhysical: true,
      primaryFile: undefined,
      alternativeFormats: [{id: 2, bookId: 21, book: true, folderBased: false, fileName: 'book.epub', bookType: 'AUDIOBOOK'}],
    });
    component.fetchedMetadata = createMetadata({provider: 'Comicvine'});

    expect(component.isAudibleProvider()).toBe(false);
    component.fetchedMetadata = createMetadata({provider: 'Audible', narrator: 'Narrator'});
    expect(component.isAudibleProvider()).toBe(true);
    expect(component.hasEbookFormat(book)).toBe(true);
    expect(component.hasAudiobookFormat(book)).toBe(true);
    expect(component.supportsDualCovers(book)).toBe(true);
  });

  it('derives comic sections and data flags from the shared registry', () => {
    const component = TestBed.runInInjectionContext(() => new MetadataPickerComponent());
    component.fetchedMetadata = createMetadata({
      provider: 'Comicvine',
      comicMetadata: {issueNumber: '7'},
    });
    component.book = createBook();

    const comicSections = component.sections().filter(section => section.comic);
    expect(comicSections.map(section => section.key)).toEqual(['comicDetails', 'comicCreators', 'comicUniverse']);
    expect(comicSections.find(section => section.key === 'comicDetails')?.hasData).toBe(true);
    expect(comicSections.find(section => section.key === 'comicUniverse')?.hasData).toBe(false);
  });

  it('renders registry sections and prefixed shared field controls without duplicate labels or locks', async () => {
    const fixture = TestBed.createComponent(MetadataPickerComponent);
    fixture.componentRef.setInput('fetchedMetadata', createMetadata({ageRating: 0, comicMetadata: undefined}));
    fixture.componentRef.setInput('book', createBook({comicMetadata: undefined}));
    await fixture.whenStable();

    const root: HTMLElement = fixture.nativeElement;
    const headings = Array.from(root.querySelectorAll('.section-header span:first-of-type'), el => el.textContent.trim());
    expect(headings).toEqual(['Cover Image', 'Details', 'Series', 'Publishing', 'Categorization', 'Metadata Providers']);

    const titleLabel = root.querySelector<HTMLLabelElement>('label[for$="-title"]');
    const prefix = titleLabel?.htmlFor.slice(0, -'title'.length) ?? '';
    const titleRow = root.querySelector(`.field-row:has(#${prefix}titleLabel)`);
    expect(prefix).toMatch(/^picker-\d+-$/);
    expect(titleRow?.querySelectorAll('label')).toHaveLength(1);
    expect(titleRow?.querySelectorAll('.lock-btn')).toHaveLength(1);
    expect(titleRow?.querySelector('app-metadata-field p-button')).toBeNull();
    expect(titleRow?.querySelector<HTMLInputElement>(`input#${prefix}title`)?.value).toBe('Original Title');
    const ageRating = root.querySelector<HTMLElement>(`#${prefix}ageRating[aria-labelledby="${prefix}ageRatingLabel"]`);
    expect(ageRating).toBeTruthy();
    root.querySelector<HTMLLabelElement>(`label[for="${prefix}ageRating"]`)?.click();
    expect(document.activeElement).toBe(ageRating);
  });
});
