import {HttpTestingController} from '@angular/common/http/testing';
import {inputBinding, signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {Router, provideRouter} from '@angular/router';
import {type Confirmation, ConfirmationService, MessageService} from '@openng/optimus-ui/api';
import {describe, expect, it, vi} from 'vitest';

import {API_CONFIG} from '../../../../../../core/config/api-config';
import {createQueryClientHarness, flushQueryAsync} from '../../../../../../core/testing/query-testing';
import {getTranslocoModule} from '../../../../../../core/testing/transloco-testing';
import {AppSettingsService} from '../../../../../../shared/service/app-settings.service';
import {FileDownloadService} from '../../../../../../shared/service/file-download.service';
import {type BookDetail} from '../../../../../book/data/book-response.models';
import {BOOKS_QUERY_KEY} from '../../../../../book/service/book-query-keys';
import {BookDetailsTabs} from '../../../../../book/service/book-details-tabs';
import {BookDialogHelperService} from '../../../../../book/service/book-dialog-helper.service';
import {BookNavigationService} from '../../../../../book/service/book-navigation.service';
import {LibraryService} from '../../../../../book/service/library.service';
import {UserService} from '../../../../../settings/user-management/user.service';
import {createBook, createFile} from '../metadata-viewer.testing';
import {BookActionsComponent} from './book-actions.component';

const booksUrl = `${API_CONFIG.BASE_URL}/api/v1/books`;

const everyFormat = createBook({
  primaryFile: createFile(1, {bookType: 'EPUB', extension: 'epub', fileName: 'main.epub', fileSizeKb: 2048}),
  alternativeFormats: [
    createFile(2, {bookType: 'EPUB', extension: 'epub', fileName: 'alt.epub'}),
    createFile(3, {bookType: 'PDF', extension: 'pdf', fileName: 'art.pdf'}),
  ],
  supplementaryFiles: [createFile(4, {book: false, extension: 'txt', fileName: 'notes.txt'})],
});

async function mountBookActions(initialBook: BookDetail, permissions: Record<string, boolean> = {admin: true}) {
  const harness = createQueryClientHarness();
  const readBook = vi.fn();
  const downloadFile = vi.fn();
  const openAdditionalFileUploaderDialog = vi.fn();
  const questions: Confirmation[] = [];
  const metadataTabs: string[] = [];
  const book = signal(initialBook);

  TestBed.configureTestingModule({
    imports: [getTranslocoModule({preloadLangs: true})],
    providers: [
      ...harness.providers,
      provideRouter([]),
      MessageService,
      {provide: ConfirmationService, useValue: {confirm: (question: Confirmation) => questions.push(question)}},
      {provide: UserService, useValue: {currentUser: signal({id: 1, permissions, userSettings: {}})}},
      {provide: AppSettingsService, useValue: {appSettings: signal({diskType: 'LOCAL'})}},
      {provide: LibraryService, useValue: {findLibraryById: () => ({allowedFormats: []})}},
      {provide: BookDialogHelperService, useValue: {openAdditionalFileUploaderDialog}},
      {provide: BookNavigationService, useValue: {readBook}},
      {provide: FileDownloadService, useValue: {downloadFile}},
      {provide: BookDetailsTabs, useValue: {open: (_bookId: number, tab: string) => metadataTabs.push(tab)}},
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const http = TestBed.inject(HttpTestingController);
  const element = TestBed.createComponent(BookActionsComponent, {
    bindings: [
      inputBinding('book', book),
    ],
  }).nativeElement as HTMLElement;

  await flushQueryAsync(1);
  http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/shelves`).flush([
    {id: 7, name: 'Favourites', userId: 1, publicShelf: false},
  ]);
  await flushQueryAsync(1);

  const items = (menu: string) => Array.from(
    document.querySelectorAll<HTMLElement>(`app-menu[aria-label="${menu}"]:not(.hidden) app-menu-item`));
  const text = (item: HTMLElement) => item.textContent.replace(/\s+/g, ' ').trim();

  return {
    book, readBook, downloadFile, openAdditionalFileUploaderDialog,
    questions, metadataTabs, navigate, http, queryClient: harness.queryClient,
    buttons: () => Array.from(element.querySelectorAll('button')).map(button => button.getAttribute('aria-label') ?? text(button)),
    itemLabels: (menu: string) => items(menu).map(text),
    openMenu: async (button = 'More Actions') => {
      element.querySelector<HTMLButtonElement>(`button[aria-label="${button}"]`)?.click();
      await flushQueryAsync(1);
    },
    choose: async (menu: string, item: string) => {
      items(menu).find(candidate => text(candidate) === item)?.click();
      await flushQueryAsync(1);
    },
  };
}

describe(BookActionsComponent, () => {
  it('reads the book in any of its other formats', async () => {
    const {itemLabels, openMenu, choose, readBook} = await mountBookActions(everyFormat);

    await openMenu('Reading Options');
    expect(itemLabels('Reading Options')).toEqual(['Streaming Reader', 'PDF']);
    await choose('Reading Options', 'Streaming Reader');
    await openMenu('Reading Options');
    await choose('Reading Options', 'PDF');

    expect(readBook.mock.calls.map(([, options]) => options as unknown)).toEqual([
      {streaming: true}, {bookType: 'PDF'},
    ]);
  });

  it('offers both readers for an alternative EPUB', async () => {
    const {openMenu, choose, readBook} = await mountBookActions(createBook({
      primaryFile: createFile(1, {bookType: 'PDF'}),
      alternativeFormats: [createFile(2, {bookType: 'EPUB'})],
    }));

    for (const reader of ['Standard Reader', 'Streaming Reader']) {
      await openMenu('Reading Options');
      await choose('Reading Options', 'EPUB');
      await choose('EPUB', reader);
    }

    expect(readBook.mock.calls.map(([, options]) => options as unknown)).toEqual([
      {bookType: 'EPUB'}, {bookType: 'EPUB', streaming: true},
    ]);
  });

  it('names an alternative audiobook rather than showing its format code', async () => {
    const {itemLabels, openMenu} = await mountBookActions(createBook({
      primaryFile: createFile(1, {bookType: 'PDF'}),
      alternativeFormats: [createFile(2, {bookType: 'AUDIOBOOK'})],
    }));

    await openMenu('Reading Options');
    expect(itemLabels('Reading Options')).toEqual(['Audiobook']);
  });

  it('keeps the open menu in step with the refreshed book', async () => {
    const {book, choose, itemLabels, openMenu} = await mountBookActions(everyFormat);
    await openMenu();
    await choose('Book actions', 'Delete');
    expect(itemLabels('Delete')).toContain('art.pdf (100 KB)');

    book.set({...everyFormat, alternativeFormats: []});
    await flushQueryAsync(1);
    expect(itemLabels('Delete')).toEqual(['Book & all files', 'main.epub (2.00 MB)', 'notes.txt (100 KB)']);
  });

  it('downloads the chosen file', async () => {
    const {itemLabels, openMenu, choose, downloadFile} = await mountBookActions(everyFormat);

    await openMenu('Files');
    expect(itemLabels('Files')).toEqual(['alt.epub (100 KB)', 'art.pdf (100 KB)', 'notes.txt (100 KB)']);
    await choose('Files', 'notes.txt (100 KB)');

    expect(downloadFile).toHaveBeenCalledExactlyOnceWith(`${booksUrl}/21/files/4/download`, 'notes.txt');
  });

  it('offers the extra files of a book without a main file', async () => {
    const {buttons, openMenu, downloadFile} = await mountBookActions(createBook({
      primaryFile: undefined,
      supplementaryFiles: [createFile(4, {book: false, extension: 'pdf', fileName: 'notes.pdf'})],
    }), {canDownload: true});

    expect(buttons()).toEqual(['Download PDF · 100 KB', 'More Actions']);
    await openMenu('Download PDF · 100 KB');
    expect(downloadFile).toHaveBeenCalledExactlyOnceWith(`${booksUrl}/21/files/4/download`, 'notes.pdf');
  });

  it('offers only what the user may do', async () => {
    const {buttons, itemLabels, openMenu} = await mountBookActions(everyFormat, {});
    await openMenu();

    expect(buttons()).toEqual(['Read', 'Reading Options', 'More Actions']);
    expect(itemLabels('Book actions')).toEqual(['Read Book', 'Add to Shelf', 'Mark as', 'Reset Progress']);
  });

  it('adds its own actions to the shared book menu', async () => {
    const {buttons, itemLabels, openMenu} = await mountBookActions(createBook());
    await openMenu();

    expect(buttons()).toEqual([
      'Read', 'Reading Options', 'Download EPUB · 100 KB', 'Refresh Metadata', 'More Actions',
    ]);
    expect(itemLabels('Book actions')).toEqual([
      'Read Book', 'Add to Shelf', 'Mark as',
      'Send', 'Download', 'Metadata', 'Organize File',
      'Upload File', 'Attach to Another Book', 'Mark as Physical',
      'Reset Progress', 'Delete',
    ]);
  });

  it('opens the upload dialog for the book', async () => {
    const book = createBook();
    const {choose, openMenu, openAdditionalFileUploaderDialog} = await mountBookActions(book);

    await openMenu();
    await choose('Book actions', 'Upload File');

    expect(openAdditionalFileUploaderDialog).toHaveBeenCalledExactlyOnceWith(book);
  });

  it('switches to the page\'s own metadata tabs instead of navigating', async () => {
    const {choose, openMenu, metadataTabs, navigate} = await mountBookActions(createBook());

    for (const item of ['Edit Metadata', 'Search Providers']) {
      await openMenu();
      await choose('Book actions', 'Metadata');
      await choose('Metadata', item);
    }

    expect(metadataTabs).toEqual(['edit', 'match']);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('marks the book as physical', async () => {
    const {choose, openMenu, http, queryClient} = await mountBookActions(createBook());
    queryClient.setQueryData(BOOKS_QUERY_KEY, []);

    await openMenu();
    await choose('Book actions', 'Mark as Physical');

    http.expectOne({method: 'PATCH', url: `${booksUrl}/21/physical?physical=true`}).flush(createBook({isPhysical: true}));
    await vi.waitFor(() => expect(queryClient.getQueryState(BOOKS_QUERY_KEY)?.isInvalidated).toBe(true));
  });

  it('warns before quick sending a large file', async () => {
    const {choose, openMenu, questions, http} = await mountBookActions(createBook({
      primaryFile: createFile(1, {bookType: 'PDF', fileSizeKb: 26 * 1024}),
    }));

    await openMenu();
    await choose('Book actions', 'Send');
    await choose('Send', 'Quick Send');
    expect(questions.map(question => question.header)).toEqual(['Large File Warning']);
    http.expectNone({method: 'POST'});

    questions[0].accept?.();
    await flushQueryAsync(1);
    http.expectOne({method: 'POST', url: `${API_CONFIG.BASE_URL}/api/v1/email/book/21`}).flush(null);
  });

  it('asks before deleting, then leaves the page', async () => {
    const {choose, questions, http, navigate, openMenu} = await mountBookActions(everyFormat);
    await openMenu();

    await choose('Book actions', 'Delete');
    await choose('Delete', 'Book & all files');
    expect(questions.map(question => question.header)).toEqual(['Delete Book']);
    questions[0].accept?.();
    await flushQueryAsync(1);
    http.expectOne(`${booksUrl}?ids=21`).flush({deleted: [21], failedFileDeletions: []});

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(['/dashboard']));
  });

  it('stays put when another book is showing by the time the delete finishes', async () => {
    const {book, choose, questions, http, navigate, openMenu} = await mountBookActions(everyFormat);
    await openMenu();

    await choose('Book actions', 'Delete');
    await choose('Delete', 'Book & all files');
    questions[0].accept?.();
    await flushQueryAsync(1);
    book.set(createBook({id: 22}));
    http.expectOne(`${booksUrl}?ids=21`).flush({deleted: [21], failedFileDeletions: []});
    await flushQueryAsync();

    expect(navigate).not.toHaveBeenCalled();
  });
});
