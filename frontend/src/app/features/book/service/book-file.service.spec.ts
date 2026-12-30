import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {TranslocoService} from '@jsverse/transloco';
import {QueryClient} from '@tanstack/angular-query';
import {firstValueFrom} from 'rxjs';
import {MessageService} from '@openng/optimus-ui/api';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import type {BookDetail} from '../data/book-response.models';
import type {AdditionalFile, Book, BookMetadata} from '../model/book.model';
import {AdditionalFileType} from '../model/book.model';
import {BOOKS_QUERY_KEY} from './book-query-keys';
import {BookFileService} from './book-file.service';
import {FileDownloadService} from '../../../shared/service/file-download.service';
import {LocalSettingsService} from '../../../shared/service/local-settings.service';

type BuildBookOverrides = Omit<Partial<Book>, 'metadata'> & {
  metadata?: Partial<BookMetadata>;
};

function buildAdditionalFile(id: number, overrides: Partial<AdditionalFile> = {}): AdditionalFile {
  const bookId = overrides.bookId ?? 1;

  return {
    id,
    bookId,
    fileName: `file-${id}.epub`,
    additionalFileType: AdditionalFileType.ALTERNATIVE_FORMAT,
    ...overrides,
  };
}

function buildBook(id: number, overrides: BuildBookOverrides = {}): Book {
  const {metadata, ...bookOverrides} = overrides;

  return {
    id,
    libraryId: 1,
    libraryName: 'Library',
    metadata: {
      bookId: id,
      title: `Book ${id}`,
      ...metadata,
    },
    ...bookOverrides,
  };
}

describe('BookFileService', () => {
  let service: BookFileService;
  let httpTestingController: HttpTestingController;
  let queryClient: QueryClient;
  let messageService: {add: ReturnType<typeof vi.fn>};
  let fileDownloadService: {downloadFile: ReturnType<typeof vi.fn>};
  let localSettingsService: {get: ReturnType<typeof vi.fn>};
  let translate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    queryClient = new QueryClient();
    vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
    messageService = {
      add: vi.fn(),
    };
    fileDownloadService = {
      downloadFile: vi.fn(),
    };
    localSettingsService = {
      get: vi.fn().mockReturnValue({cacheStorageEnabled: false}),
    };
    translate = vi.fn((key: string, params?: Record<string, unknown>) => (
      params ? `${key}:${JSON.stringify(params)}` : key
    ));

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        BookFileService,
        {provide: QueryClient, useValue: queryClient},
        {provide: MessageService, useValue: messageService},
        {provide: FileDownloadService, useValue: fileDownloadService},
        {provide: TranslocoService, useValue: {translate}},
        {provide: LocalSettingsService, useValue: localSettingsService},
      ],
    });

    service = TestBed.inject(BookFileService);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTestingController.verify();
    queryClient.clear();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('requests blob content with the optional bookType query param', async () => {
    const responseBlob = new Blob(['book-content']);
    const requestPromise = firstValueFrom(service.getFileContent(7, 'EPUB'));

    const request = httpTestingController.expectOne(req => req.urlWithParams.endsWith('/api/v1/books/7/content?bookType=EPUB'));
    expect(request.request.method).toBe('GET');
    expect(request.request.urlWithParams).toBe(`${window.location.origin}/api/v1/books/7/content?bookType=EPUB`);
    expect(request.request.responseType).toBe('blob');

    request.flush(responseBlob);

    await expect(requestPromise).resolves.toEqual(responseBlob);
  });

  it('delegates direct, aggregate, and additional file downloads with derived filenames', () => {
    const book = {
      id: 5,
      libraryId: 1,
      libraryName: 'Library',
      metadata: {bookId: 5, title: 'Title: Volume 1'},
      primaryFile: {id: 51, bookId: 5, book: true, folderBased: false, fileName: 'main.epub'},
      alternativeFormats: [{id: 52, bookId: 5, book: true, folderBased: false, fileName: 'alt.epub'}],
      supplementaryFiles: [{id: 53, bookId: 5, book: false, folderBased: false, fileName: 'notes.pdf'}],
    } satisfies BookDetail;

    service.downloadFile(book, book.primaryFile);
    service.downloadAllFiles(book);
    service.downloadFile(book, book.supplementaryFiles[0]);

    expect(fileDownloadService.downloadFile).toHaveBeenNthCalledWith(
      1,
      `${window.location.origin}/api/v1/books/5/download`,
      'main.epub',
    );
    expect(fileDownloadService.downloadFile).toHaveBeenNthCalledWith(
      2,
      `${window.location.origin}/api/v1/books/5/download-all`,
      'Title__Volume_1.zip',
    );
    expect(fileDownloadService.downloadFile).toHaveBeenNthCalledWith(
      3,
      `${window.location.origin}/api/v1/books/5/files/53/download`,
      'notes.pdf',
    );
  });

  it('uploads alternative-format files with inferred bookType and patches cached formats', () => {
    const upload = new File(['epub'], 'edition.epub', {type: 'application/epub+zip'});
    const uploadedFile = buildAdditionalFile(121, {
      bookId: 12,
      fileName: 'edition.epub',
      bookType: 'EPUB',
      additionalFileType: AdditionalFileType.ALTERNATIVE_FORMAT,
    });

    queryClient.setQueryData<Book[]>(BOOKS_QUERY_KEY, [buildBook(12)]);

    service.uploadAdditionalFile(12, upload, AdditionalFileType.ALTERNATIVE_FORMAT).subscribe(result => {
      expect(result).toEqual(uploadedFile);
    });

    const request = httpTestingController.expectOne(req => req.url.endsWith('/api/v1/books/12/files'));
    expect(request.request.method).toBe('POST');

    const formData = request.request.body as FormData;
    expect(formData.get('file')).not.toBeNull();
    expect(formData.get('isBook')).toBe('true');
    expect(formData.get('bookType')).toBe('EPUB');

    request.flush(uploadedFile);

    expect(queryClient.getQueryData<Book[]>(BOOKS_QUERY_KEY)).toEqual([
      buildBook(12, {
        alternativeFormats: [uploadedFile],
      }),
    ]);
    expect(messageService.add).toHaveBeenCalledWith({
      severity: 'success',
      summary: 'book.bookService.toast.fileUploadedSummary',
      detail: 'book.bookService.toast.fileUploadedDetail',
    });
  });
});
