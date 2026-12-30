import {Component, computed, effect, inject, input, linkedSignal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {injectMutation, injectQuery} from '@tanstack/angular-query';
import {Button} from '@openng/optimus-ui/button';
import {Dialog} from '@openng/optimus-ui/dialog';
import {InputText} from '@openng/optimus-ui/inputtext';
import {Textarea} from '@openng/optimus-ui/textarea';
import {ConfirmDialog} from '@openng/optimus-ui/confirmdialog';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {ConfirmationService, MessageService} from '@openng/optimus-ui/api';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {AppButtonComponent} from '../../../../shared/ui/button/app-button.component';
import {ReadingCommandService} from '../../../reading/data/reading-command.service';
import type {BookNote} from '../../../reading/data/reading-query.models';
import {ReadingQueryService} from '../../../reading/data/reading-query.service';

@Component({
  selector: 'app-book-notes-component',
  standalone: true,
  imports: [
    FormsModule,
    Button,
    AppButtonComponent,
    Dialog,
    InputText,
    Textarea,
    ConfirmDialog,
    ProgressSpinner,
    Tooltip,
    TranslocoDirective,
    TranslocoPipe
  ],
  templateUrl: './book-notes-component.html',
  styleUrl: './book-notes-component.scss'
})
export class BookNotesComponent {
  private readonly readingQueries = inject(ReadingQueryService);
  private readonly readingCommands = inject(ReadingCommandService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly messageService = inject(MessageService);
  private readonly t = inject(TranslocoService);
  readonly bookId = input.required<number>();

  protected readonly notesQuery = injectQuery(() => this.readingQueries.bookNotes(this.bookId()));
  protected readonly createMutation = injectMutation(() => this.readingCommands.createBookNote());
  protected readonly updateMutation = injectMutation(() => this.readingCommands.updateBookNote());
  private readonly deleteMutation = injectMutation(() => this.readingCommands.deleteBookNote());

  protected readonly notes = computed(() => this.notesQuery.data() ?? []);
  readonly showCreateDialog = linkedSignal({source: this.bookId, computation: () => false});
  readonly showEditDialog = linkedSignal({source: this.bookId, computation: () => false});
  private readonly selectedNote = linkedSignal<number, BookNote | null>({source: this.bookId, computation: () => null});

  newNote = {title: '', content: ''};
  editNote = {title: '', content: ''};

  constructor() {
    effect(onCleanup => {
      this.bookId();
      onCleanup(() => this.confirmationService.close());
    });
  }

  openCreateDialog(): void {
    this.newNote = {title: '', content: ''};
    this.showCreateDialog.set(true);
  }

  openEditDialog(note: BookNote): void {
    this.selectedNote.set(note);
    this.editNote = {title: note.title ?? '', content: note.content};
    this.showEditDialog.set(true);
  }

  createNote(): void {
    if (!this.newNote.title.trim() || !this.newNote.content.trim()) {
      this.messageService.add({
        severity: 'warn',
        summary: this.t.translate('book.notes.toast.validationSummary'),
        detail: this.t.translate('book.notes.toast.validationDetail')
      });
      return;
    }

    const bookId = this.bookId();
    this.createMutation.mutate({bookId, ...this.newNote}, {
      onSuccess: () => {
        if (this.bookId() === bookId) this.showCreateDialog.set(false);
      },
    });
  }

  updateNote(): void {
    const selectedNote = this.selectedNote();
    if (!selectedNote) return;
    if (!this.editNote.title.trim() || !this.editNote.content.trim()) {
      this.messageService.add({
        severity: 'warn',
        summary: this.t.translate('book.notes.toast.validationSummary'),
        detail: this.t.translate('book.notes.toast.validationDetail')
      });
      return;
    }

    const {id: bookNoteId, bookId} = selectedNote;
    this.updateMutation.mutate({bookNoteId, bookId, ...this.editNote}, {
      onSuccess: () => {
        if (this.bookId() === bookId) this.cancelEdit();
      },
    });
  }

  deleteNote(note: BookNote): void {
    this.confirmationService.confirm({
      key: 'deleteNote',
      message: this.t.translate('book.notes.confirm.deleteMessage', {title: note.title ?? ''}),
      header: this.t.translate('book.notes.confirm.deleteHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      acceptButtonStyleClass: 'p-button-danger, p-button-outlined p-button-danger',
      rejectButtonStyleClass: 'p-button-danger, p-button-outlined p-button-info',
      accept: () => {
        this.deleteMutation.mutate({bookId: note.bookId, bookNoteId: note.id});
      }
    });
  }

  cancelCreate(): void {
    this.showCreateDialog.set(false);
    this.newNote = {title: '', content: ''};
  }

  cancelEdit(): void {
    this.showEditDialog.set(false);
    this.selectedNote.set(null);
    this.editNote = {title: '', content: ''};
  }

  formatDate(dateString: string): string {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }
}
