import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {type Confirmation, ConfirmationService} from '@openng/optimus-ui/api';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {signal, type WritableSignal} from '@angular/core';

import {createQueryClientHarness} from '../../../../core/testing/query-testing';
import {getTranslocoModule} from '../../../../core/testing/transloco-testing';
import {UserService} from '../../../settings/user-management/user.service';
import {MetadataSourceCommandService} from '../../../metadata/sources/metadata-source-command.service';
import {BookCommandService} from '../../data/book-command.service';
import {ShelfCommandService} from '../../../shelf/data/shelf-command.service';
import {ShelfQueryService} from '../../../shelf/data/shelf-query.service';
import {BookSummary} from '../../data/book-response.models';
import {BookDialogHelperService} from '../../service/book-dialog-helper.service';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {BookFileService} from '../../service/book-file.service';
import {BookNavigationService} from '../../service/book-navigation.service';
import {BookMenuComponent} from './book-menu.component';

type Permissions = Record<string, boolean>;

const NO_PERMISSIONS: Permissions = {};
const ALL_PERMISSIONS: Permissions = {
  canDownload: true,
  canEmailBook: true,
  canEditMetadata: true,
  canBulkLockUnlockMetadata: true,
  canDeleteBook: true,
  canMoveOrganizeFiles: true,
};

function makeBook(overrides: Partial<BookSummary> = {}): BookSummary {
  return {
    id: 1,
    libraryId: 1,
    libraryName: 'Library',
    metadata: {bookId: 1, title: 'The Warden', allMetadataLocked: false},
    primaryFile: {id: 10, bookId: 1, book: true, folderBased: false, fileName: 'book.epub', bookType: 'EPUB'},
    ...overrides,
  };
}

describe('BookMenuComponent row gating', () => {
  let fixture: ComponentFixture<BookMenuComponent>;
  let element: HTMLElement;
  let permissions: WritableSignal<Permissions>;
  let diskType: WritableSignal<string>;
  let regenerateCover: ReturnType<typeof vi.fn>;
  let generateCover: ReturnType<typeof vi.fn>;
  let questions: Confirmation[];
  let setLocks: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    permissions = signal(NO_PERMISSIONS);
    diskType = signal('LOCAL');
    regenerateCover = vi.fn(() => Promise.resolve());
    generateCover = vi.fn(() => Promise.resolve());
    questions = [];
    setLocks = vi.fn(() => Promise.reject(new Error('failed')));
    const harness = createQueryClientHarness();

    TestBed.configureTestingModule({
      imports: [BookMenuComponent, getTranslocoModule()],
      providers: [
        ...harness.providers,
        provideRouter([{path: '**', children: []}]),
        {provide: UserService, useValue: {currentUser: () => ({id: 1, permissions: permissions(), userSettings: {}})}},
        {provide: ShelfQueryService, useValue: {shelves: () => ({queryKey: ['shelves'], queryFn: () => []})}},
        {provide: MetadataSourceCommandService, useValue: {refreshMetadata: () => ({mutationFn: () => Promise.resolve()})}},
        {provide: BookCommandService, useValue: {
          setReadStatus: () => ({mutationFn: () => Promise.resolve([])}),
          deleteBooks: () => ({mutationFn: () => Promise.resolve({removedBookIds: []})}),
          deleteAdditionalFile: () => ({mutationFn: () => Promise.resolve({bookId: 1, fileId: 10})}),
          setAllMetadataLocks: () => ({mutationFn: setLocks}),
          resetProgress: () => ({mutationFn: () => Promise.resolve([])}),
          regenerateCover: () => ({mutationFn: regenerateCover}),
          generateCover: () => ({mutationFn: generateCover}),
          quickSend: () => ({mutationFn: () => Promise.resolve()}),
        }},
        {provide: ShelfCommandService, useValue: {
          updateMembership: () => ({
            mutationKey: ['test', 'shelf-membership'],
            mutationFn: () => Promise.resolve([{id: 1, shelves: []}]),
          }),
        }},
        {provide: BookDialogHelperService, useValue: {}},
        {provide: AppSettingsService, useValue: {appSettings: () => ({diskType: diskType()})}},
        {provide: BookFileService, useValue: {downloadFile: () => undefined}},
        {provide: BookNavigationService, useValue: {readBook: () => undefined}},
        {provide: ConfirmationService, useValue: {confirm: (question: Confirmation) => questions.push(question)}},
      ],
    });

    fixture = TestBed.createComponent(BookMenuComponent);
    element = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('openInNewTab', true);
    showBook(makeBook());
  });

  function showBook(book: BookSummary): void {
    fixture.componentInstance['target'].set({book});
  }

  function rowLabels(): string[] {
    fixture.detectChanges();
    const root = element.querySelector('app-menu') as HTMLElement;
    return Array.from(root.querySelectorAll(':scope > app-menu-item, :scope > div > app-menu-item')).map(
      el => el.textContent?.trim() ?? '',
    );
  }

  function row(label: string): HTMLElement {
    fixture.detectChanges();
    const root = element.querySelector('app-menu') as HTMLElement;
    return Array.from(root.querySelectorAll('app-menu-item'))
      .find(el => el.textContent?.trim() === label) as HTMLElement;
  }

  function hasSubmenu(label: string): boolean {
    return row(label).getAttribute('aria-haspopup') === 'true';
  }

  function submenuLabels(label: string): string[] {
    fixture.detectChanges();
    const panel = element.querySelector(`app-menu[aria-label="${label}"]`) as HTMLElement;
    return Array.from(panel.querySelectorAll('app-menu-item')).map(el => el.textContent?.trim() ?? '');
  }

  it('gates each row on permissions', () => {
    expect(rowLabels()).toEqual(['Read Book', 'Open Details in New Tab', 'Add to Shelf', 'Mark as', 'Reset Progress']);

    permissions.set(ALL_PERMISSIONS);
    expect(rowLabels()).toEqual([
      'Read Book',
      'Open Details in New Tab',
      'Add to Shelf',
      'Mark as',
      'Send',
      'Download',
      'Metadata',
      'Organize File',
      'Reset Progress',
      'Delete',
    ]);

    permissions.set({...ALL_PERMISSIONS, canMoveOrganizeFiles: false});
    fixture.componentRef.setInput('openInNewTab', false);
    expect(rowLabels()).toEqual(['Read Book', 'Add to Shelf', 'Mark as', 'Send', 'Download', 'Metadata', 'Reset Progress', 'Delete']);
  });

  it('uses single-book cover commands matching the book formats', async () => {
    permissions.set({canEditMetadata: true});

    fixture.componentInstance['changeCovers'](fixture.componentInstance['book']()!, 'regenerate');
    await vi.waitFor(() => expect(regenerateCover).toHaveBeenCalledWith({bookId: 1, target: 'ebook'}, expect.anything()));

    regenerateCover.mockClear();
    showBook(makeBook({
      primaryFile: {id: 10, bookId: 1, book: true, folderBased: false, fileName: 'book.epub', bookType: 'EPUB'},
      alternativeFormats: [{id: 11, bookId: 1, book: true, folderBased: false, fileName: 'book.epub', bookType: 'AUDIOBOOK'}],
    }));
    fixture.componentInstance['changeCovers'](fixture.componentInstance['book']()!, 'generate');
    await vi.waitFor(() => expect(generateCover).toHaveBeenCalledTimes(2));
    expect(generateCover.mock.calls.map(call => call[0])).toEqual([
      {bookId: 1, target: 'ebook'},
      {bookId: 1, target: 'audiobook'},
    ]);

    generateCover.mockClear();
    showBook(makeBook({primaryFile: undefined, alternativeFormats: []}));
    expect(submenuLabels('Metadata')).not.toContain('Restore Cover from File');
    expect(submenuLabels('Metadata')).toContain('Generate Cover from Title');
    fixture.componentInstance['changeCovers'](fixture.componentInstance['book']()!, 'generate');
    await vi.waitFor(() => expect(generateCover).toHaveBeenCalledWith({bookId: 1, target: 'ebook'}, expect.anything()));
  });

  it('drops Send and Download for a book without a file', () => {
    permissions.set(ALL_PERMISSIONS);

    showBook(makeBook({primaryFile: undefined}));
    expect(rowLabels()).toEqual(['Open Details in New Tab', 'Add to Shelf', 'Mark as', 'Metadata', 'Organize File', 'Reset Progress', 'Delete']);
  });

  it('shows how much progress each reset would clear', async () => {
    showBook(makeBook({
      primaryFile: {id: 10, bookId: 1, book: true, folderBased: false, fileName: 'book.epub', bookType: 'PDF'},
      pdfProgress: {page: 42, percentage: 42.4},
      cbxProgress: {page: 64, percentage: 64},
    }));
    await fixture.whenStable();
    expect(submenuLabels('Reset Progress')).toEqual(['Grimmory64%']);

    showBook(makeBook({koboProgress: {percentage: 12}}));
    await fixture.whenStable();
    expect(submenuLabels('Reset Progress')).toEqual(['Grimmory', 'Kobo12%']);

    showBook(makeBook({koboProgress: {percentage: 0}}));
    await fixture.whenStable();
    expect(submenuLabels('Reset Progress')).toEqual(['Grimmory', 'Kobo']);
  });

  it('hides Organize File on a non-local disk', () => {
    permissions.set(ALL_PERMISSIONS);
    expect(rowLabels()).toContain('Organize File');

    diskType.set('REMOTE');
    expect(rowLabels()).not.toContain('Organize File');
  });

  it('keeps confirmed shelf state while the menu stays open', async () => {
    showBook(makeBook({
      shelves: [{id: 7, name: 'Reading List', userId: 1, publicShelf: false}],
    }));

    fixture.componentInstance['updateShelves']({assignShelfIds: [], unassignShelfIds: [7]});

    await vi.waitFor(() => expect(fixture.componentInstance['book']()?.shelves).toEqual([]));
  });

  it('follows the page\'s book while the menu is open', () => {
    const books = (book: BookSummary) => {
      fixture.componentRef.setInput('books', [book]);
      fixture.detectChanges();
    };
    const pending = makeBook({readStatus: 'READ'});
    books(pending);
    showBook(pending);
    const ticked = () => Array.from(element.querySelectorAll('app-menu-radio[aria-checked="true"]')).map(el => el.textContent?.trim());
    fixture.detectChanges();
    expect(ticked()).toEqual(['Read']);

    books(makeBook({readStatus: 'READING', alternativeFormats: []}));
    expect(ticked()).toEqual(['Reading']);
  });

  it('keeps the metadata lock right when the menu is reopened before the change finishes', async () => {
    permissions.set({canBulkLockUnlockMetadata: true});
    const book = makeBook();
    showBook(book);
    fixture.detectChanges();
    const lock = () => element.querySelector('app-menu-checkbox') as HTMLElement;

    let finish: (() => void) | undefined;
    setLocks.mockReturnValue(new Promise(resolve => {
      finish = () => { resolve([]); };
    }));
    lock().click();
    await vi.waitFor(() => expect(setLocks).toHaveBeenCalledOnce());
    showBook(book);
    fixture.detectChanges();
    finish?.();
    await vi.waitFor(() => expect(fixture.componentInstance['metadataLocksMutation'].isSuccess()).toBe(true));
    fixture.detectChanges();
    expect(lock().getAttribute('aria-checked')).toBe('true');

    lock().click();
    await vi.waitFor(() => expect(setLocks).toHaveBeenLastCalledWith({bookIds: [1], locked: false}, expect.anything()));
  });

  it('puts the metadata lock back after a failed change', async () => {
    permissions.set({canBulkLockUnlockMetadata: true});
    showBook(makeBook());
    fixture.detectChanges();
    const lock = element.querySelector('app-menu-checkbox') as HTMLElement;
    lock.click();
    fixture.detectChanges();
    expect(lock.getAttribute('aria-checked')).toBe('true');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(lock.getAttribute('aria-checked')).toBe('false');
    });
  });

  it('lists files to download when there are several, and to delete when there are any', () => {
    permissions.set(ALL_PERMISSIONS);

    showBook(makeBook({primaryFile: undefined}));
    expect(hasSubmenu('Delete')).toBe(false);

    showBook(makeBook({
      primaryFile: undefined,
      supplementaryFiles: [{id: 12, bookId: 1, book: false, folderBased: false, fileName: 'warden.opf'}],
    }));
    expect(hasSubmenu('Download')).toBe(false);
    expect(rowLabels()).toContain('Download');

    showBook(makeBook());
    expect(hasSubmenu('Download')).toBe(false);
    expect(hasSubmenu('Delete')).toBe(true);

    showBook(makeBook({
      primaryFile: {id: 10, bookId: 1, book: true, folderBased: false, fileName: 'warden.epub', fileSizeKb: 2048},
      alternativeFormats: [
        {id: 11, bookId: 1, book: true, folderBased: false, fileName: 'warden.pdf', extension: 'pdf', fileSizeKb: 30720},
        {id: 13, bookId: 1, book: true, folderBased: true, fileName: 'The Warden', extension: 'mp3', fileSizeKb: 30720},
      ],
      supplementaryFiles: [
        {id: 12, bookId: 1, book: false, folderBased: false, fileName: 'warden.opf'},
      ],
    }));

    expect(hasSubmenu('Download')).toBe(true);
    expect(submenuLabels('Download')).toEqual(['warden.epub (2.00 MB)', 'warden.pdf (30.0 MB)', 'The Warden (30.0 MB)', 'warden.opf']);
    expect(submenuLabels('Delete')).toEqual(['Book & all files', 'warden.epub (2.00 MB)', 'warden.pdf (30.0 MB)', 'The Warden (30.0 MB)', 'warden.opf']);
  });

  it('asks before deleting the book and its files', () => {
    permissions.set(ALL_PERMISSIONS);
    fixture.detectChanges();
    row('Delete');
    const item = Array.from(element.querySelectorAll('app-menu-item')).find(el => el.textContent?.trim() === 'Book & all files') as HTMLElement;
    item.click();
    expect(questions.map(question => question.header)).toEqual(['Delete Book']);
  });
});
