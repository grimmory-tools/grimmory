import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ConfirmationService, MenuItem} from '@openng/optimus-ui/api';
import {TranslocoService} from '@jsverse/transloco';

import {API_CONFIG} from '../../../../../../core/config/api-config';
import {flushQueryAsync} from '../../../../../../core/testing/query-testing';
import type {BookDetail} from '../../../../../book/data/book-response.models';
import {createBook, createFile} from '../metadata-viewer.testing';
import {injectBookFileDeletion} from '../book-file-deletion';
import {BookFileService} from '../../../../../book/service/book-file.service';
import {BOOKS_QUERY_KEY} from '../../../../../book/service/book-query-keys';
import {AppSettings} from '../../../../../../shared/model/app-settings.model';
import {AppSettingsService} from '../../../../../../shared/service/app-settings.service';
import {UserService} from '../../../../../settings/user-management/user.service';
import {BookDialogHelperService} from '../../../../../book/service/book-dialog-helper.service';
import {LibraryService} from '../../../../../book/service/library.service';
import {provideTanStackQuery, QueryClient} from '@tanstack/angular-query';
import {Router} from '@angular/router';
import {BookNavigationService} from '../../../../../book/service/book-navigation.service';
import {BookActionsComponent} from './book-actions.component';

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

describe('BookActionsComponent', () => {
  const api = `${API_CONFIG.BASE_URL}/api/v1`;
  let http: HttpTestingController;
  let queryClient: QueryClient;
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
    if (!params) {
      return key;
    }
    return `${key}:${Object.entries(params).map(([paramKey, value]) => `${paramKey}=${String(value)}`).join(',')}`;
  });

  function createComponent(book: BookDetail): BookActionsComponent {
    const fixture = TestBed.createComponent(BookActionsComponent);
    fixture.componentRef.setInput('book', book);
    return fixture.componentInstance;
  }

  function runMenuCommand(command: MenuItem['command'] | undefined): void {
    (command as (() => void) | undefined)?.();
  }

  beforeEach(() => {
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
    lastConfirmation = null;

    TestBed.configureTestingModule({
      providers: [
        {provide: TranslocoService, useValue: {translate}},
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
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTanStackQuery(() => new QueryClient()),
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
    TestBed.overrideComponent(BookActionsComponent, {set: {template: '', imports: []}});
    http = TestBed.inject(HttpTestingController);
    queryClient = TestBed.inject(QueryClient);
  });

  afterEach(() => {
    http.verify();
    queryClient.clear();
  });

  it('builds the read, download, and other menus from the current book', async () => {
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

    const component = createComponent(richBook);

    const readItems = component.readMenuItems();
    expect(readItems.map(item => item.separator ? 'separator' : item.label)).toEqual([
      'metadata.viewer.menuStreamingReader',
      'separator',
      'EPUB',
      'PDF',
    ]);
    expect(readItems[0].command).toBeDefined();
    runMenuCommand(readItems[0].command);
    expect(readBook).toHaveBeenCalledWith(richBook, {streaming: true});
    runMenuCommand(readItems[2].items?.[0].command);
    expect(readBook).toHaveBeenLastCalledWith(richBook, {bookType: 'EPUB'});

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
    const deletion = TestBed.runInInjectionContext(injectBookFileDeletion);
    const book = createBook({
      alternativeFormats: [createFile(3)],
      supplementaryFiles: [createFile(9, {book: false})],
    });
    queryClient.setQueryData(BOOKS_QUERY_KEY, [book]);

    deletion.deleteBookFile(book, 1, 'primary.epub', true, true);
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deleteOnlyFormatMessage:fileName=primary.epub',
      header: 'metadata.viewer.confirm.deleteOnlyFormatHeader',
    });

    deletion.deleteBookFile(book, 2, 'primary.epub', true, false);
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deletePrimaryFormatMessage:fileName=primary.epub',
      header: 'metadata.viewer.confirm.deletePrimaryFormatHeader',
    });

    deletion.deleteBookFile(book, 3, 'alt.pdf', false, false);
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deleteAltFormatMessage:fileName=alt.pdf',
      header: 'metadata.viewer.confirm.deleteAltFormatHeader',
    });
    lastConfirmation?.accept?.();
    await flushQueryAsync(1);
    http.expectOne({method: 'DELETE', url: `${api}/books/21/files/3`}).flush(null);
    await flushQueryAsync(1);

    deletion.deleteAdditionalFile(21, 9, 'appendix.txt');
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deleteSupplementaryMessage:fileName=appendix.txt',
      header: 'metadata.viewer.confirm.deleteSupplementaryHeader',
    });
    lastConfirmation?.accept?.();
    await flushQueryAsync(1);
    http.expectOne({method: 'DELETE', url: `${api}/books/21/files/9`}).flush(null);
    await expect.poll(() => queryClient.getQueryState(BOOKS_QUERY_KEY)?.isInvalidated).toBe(true);
  });
});
