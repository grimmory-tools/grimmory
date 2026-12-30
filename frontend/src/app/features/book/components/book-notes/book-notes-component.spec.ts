import {HttpTestingController} from '@angular/common/http/testing';
import {inputBinding, signal, type WritableSignal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {ConfirmationService, MessageService} from '@openng/optimus-ui/api';
import {TranslocoService} from '@jsverse/transloco';

import {API_CONFIG} from '../../../../core/config/api-config';
import {createAuthServiceStub, createQueryClientHarness, flushQueryAsync} from '../../../../core/testing/query-testing';
import {AuthService} from '../../../../shared/service/auth.service';
import type {BookNote} from '../../../reading/data/reading-query.models';
import {BookNotesComponent} from './book-notes-component';

interface ConfirmationLike {
  key?: string;
  message?: string;
  header?: string;
  accept?: () => void;
}

function createNote(id: number, overrides: Partial<BookNote> = {}): BookNote {
  return {
    id,
    bookId: 42,
    title: `Note ${id}`,
    content: `Content ${id}`,
    createdAt: '2026-03-28T09:00:00.000Z',
    updatedAt: `2026-03-28T09:0${id}:00.000Z`,
    ...overrides,
  };
}

describe('BookNotesComponent', () => {
  let component: BookNotesComponent;
  let http: HttpTestingController;
  const notesUrl = `${API_CONFIG.BASE_URL}/api/v1/book-notes`;
  let messageService: {
    add: ReturnType<typeof vi.fn>;
  };
  let confirmationService: {
    confirm: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
  };
  let translate: ReturnType<typeof vi.fn>;
  let lastConfirmation: ConfirmationLike | null;
  let bookId: WritableSignal<number>;

  async function loadNotes(notes: BookNote[]): Promise<void> {
    await flushQueryAsync();
    http.expectOne({method: 'GET', url: `${notesUrl}/book/42`}).flush(notes);
    await flushQueryAsync();
  }

  beforeEach(() => {
    lastConfirmation = null;
    messageService = {
      add: vi.fn(),
    };
    confirmationService = {
      confirm: vi.fn((confirmation: ConfirmationLike) => {
        lastConfirmation = confirmation;
      }),
      close: vi.fn(),
    };
    translate = vi.fn((key: string, params?: Record<string, unknown>) => (
      params ? `${key}:${JSON.stringify(params)}` : key
    ));

    TestBed.configureTestingModule({
      providers: [
        ...createQueryClientHarness().providers,
        {provide: AuthService, useValue: createAuthServiceStub()},
        {provide: ConfirmationService, useValue: confirmationService},
        {provide: MessageService, useValue: messageService},
        {provide: TranslocoService, useValue: {translate}},
      ],
    });
    TestBed.overrideComponent(BookNotesComponent, {set: {template: '', imports: []}});

    http = TestBed.inject(HttpTestingController);
    bookId = signal(42);
    component = TestBed.createComponent(BookNotesComponent, {bindings: [inputBinding('bookId', bookId)]}).componentInstance;
    TestBed.tick();
  });

  it('blocks note creation when title or content is blank after trimming', async () => {
    component.newNote = {
      title: '  ',
      content: '  ',
    };

    component.createNote();
    await flushQueryAsync();

    http.expectNone({method: 'POST', url: notesUrl});
    expect(messageService.add).toHaveBeenCalledWith({
      severity: 'warn',
      summary: 'book.notes.toast.validationSummary',
      detail: 'book.notes.toast.validationDetail',
    });
  });

  it('creates a note and closes the create dialog on success', async () => {
    await loadNotes([]);
    component.openCreateDialog();
    component.newNote = {
      title: 'Created',
      content: 'Fresh content',
    };

    component.createNote();
    await flushQueryAsync();

    const request = http.expectOne({method: 'POST', url: notesUrl});
    expect(request.request.body).toEqual({bookId: 42, title: 'Created', content: 'Fresh content'});
    expect(component.showCreateDialog()).toBe(true);

    request.flush(createNote(9));
    await loadNotes([createNote(9)]);

    expect(component.showCreateDialog()).toBe(false);
  });

  it('keeps the create dialog open when note creation fails', async () => {
    await loadNotes([]);
    component.openCreateDialog();
    component.newNote = {
      title: 'Created',
      content: 'Fresh content',
    };

    component.createNote();
    await flushQueryAsync();
    http.expectOne({method: 'POST', url: notesUrl}).flush(null, {status: 500, statusText: 'Server Error'});
    await loadNotes([]);

    expect(component.showCreateDialog()).toBe(true);
    expect(component.newNote).toEqual({title: 'Created', content: 'Fresh content'});
  });

  it('blocks note updates when title or content is blank after trimming', async () => {
    component.openEditDialog(createNote(4));
    component.editNote = {
      title: '  ',
      content: '  ',
    };

    component.updateNote();
    await flushQueryAsync();

    http.expectNone({method: 'POST', url: notesUrl});
    expect(messageService.add).toHaveBeenCalledWith({
      severity: 'warn',
      summary: 'book.notes.toast.validationSummary',
      detail: 'book.notes.toast.validationDetail',
    });
  });

  it('updates an existing note and clears edit state on success', async () => {
    await loadNotes([]);
    component.openEditDialog(createNote(2, {title: 'Before edit'}));
    component.editNote = {
      title: 'After edit',
      content: 'Updated body',
    };

    component.updateNote();
    await flushQueryAsync();

    const request = http.expectOne({method: 'POST', url: notesUrl});
    expect(request.request.body).toEqual({id: 2, bookId: 42, title: 'After edit', content: 'Updated body'});

    request.flush(createNote(2));
    await loadNotes([createNote(2)]);

    expect(component.showEditDialog()).toBe(false);
    expect(component.editNote).toEqual({title: '', content: ''});
  });

  it('keeps the edit dialog open when updating a note fails', async () => {
    await loadNotes([]);
    component.openEditDialog(createNote(2, {title: 'Before edit'}));
    component.editNote = {
      title: 'After edit',
      content: 'Updated body',
    };

    component.updateNote();
    await flushQueryAsync();
    http.expectOne({method: 'POST', url: notesUrl}).flush(null, {status: 500, statusText: 'Server Error'});
    await loadNotes([]);

    expect(component.showEditDialog()).toBe(true);
    expect(component.editNote).toEqual({title: 'After edit', content: 'Updated body'});
  });

  it('confirms note deletion and deletes the note when the accept callback runs', async () => {
    component.deleteNote(createNote(2, {title: 'Delete me'}));
    await flushQueryAsync();
    http.expectNone({method: 'DELETE'});

    lastConfirmation?.accept?.();
    await flushQueryAsync();

    expect(confirmationService.confirm).toHaveBeenCalledOnce();
    expect(lastConfirmation).toMatchObject({
      key: 'deleteNote',
      header: 'book.notes.confirm.deleteHeader',
      message: 'book.notes.confirm.deleteMessage:{"title":"Delete me"}',
    });
    http.expectOne({method: 'DELETE', url: `${notesUrl}/2`});
  });

  it('resets create and edit state when dialogs are cancelled', () => {
    component.openCreateDialog();
    component.newNote = {
      title: 'Draft title',
      content: 'Draft content',
    };
    component.openEditDialog(createNote(4));
    component.editNote = {
      title: 'Edited title',
      content: 'Edited content',
    };

    component.cancelCreate();
    component.cancelEdit();

    expect(component.showCreateDialog()).toBe(false);
    expect(component.newNote).toEqual({
      title: '',
      content: '',
    });
    expect(component.showEditDialog()).toBe(false);
    expect(component.editNote).toEqual({
      title: '',
      content: '',
    });
  });

  it('closes open dialogs and delete confirmation when switching books', () => {
    component.openCreateDialog();
    component.openEditDialog(createNote(4));
    component.deleteNote(createNote(4));
    bookId.set(99);
    TestBed.tick();

    expect(component.showCreateDialog()).toBe(false);
    expect(component.showEditDialog()).toBe(false);
    expect(confirmationService.close).toHaveBeenCalledOnce();
  });
});
