import {Component, computed, inject, input, linkedSignal, output, untracked} from '@angular/core';
import {injectMutation} from '@tanstack/angular-query';
import {FormControl, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {Button} from '@openng/optimus-ui/button';
import {InputText} from '@openng/optimus-ui/inputtext';
import {Textarea} from '@openng/optimus-ui/textarea';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {Image} from '@openng/optimus-ui/image';
import {FileUpload, FileUploadHandlerEvent} from '@openng/optimus-ui/fileupload';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {Divider} from '@openng/optimus-ui/divider';
import {MessageService} from '@openng/optimus-ui/api';
import {DialogService} from '@openng/optimus-ui/dynamicdialog';
import {UrlHelperService} from '../../../../shared/service/url-helper.service';
import {AuthorCommandService} from '../../data/author-command.service';
import {type AuthorDetail} from '../../data/author-query.models';
import {AuthorPhotoSearchComponent} from '../author-photo-search/author-photo-search.component';

@Component({
  selector: 'app-author-editor',
  standalone: true,
  templateUrl: './author-editor.component.html',
  styleUrls: ['./author-editor.component.scss'],
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    TranslocoPipe,
    Button,
    InputText,
    Textarea,
    Tooltip,
    Image,
    FileUpload,
    ProgressSpinner,
    Divider
  ],
  providers: [DialogService]
})
export class AuthorEditorComponent {
  private readonly urlHelper = inject(UrlHelperService);
  private readonly authorCommands = inject(AuthorCommandService);
  private readonly messageService = inject(MessageService);
  private readonly dialogService = inject(DialogService);
  private readonly t = inject(TranslocoService);

  readonly authorId = input.required<number>();
  readonly author = input.required<AuthorDetail>();
  readonly photoTimestamp = input.required<number>();
  readonly authorUpdated = output<void>();

  private readonly formAuthorId = computed(() => this.author().id);
  readonly form = computed(() => {
    this.formAuthorId();
    const author = untracked(this.author);
    return new FormGroup({
      name: new FormControl(author.name || '', {nonNullable: true}),
      nameLocked: new FormControl(author.nameLocked || false, {nonNullable: true}),
      description: new FormControl(author.description || '', {nonNullable: true}),
      descriptionLocked: new FormControl(author.descriptionLocked || false, {nonNullable: true}),
      asin: new FormControl(author.asin || '', {nonNullable: true}),
      asinLocked: new FormControl(author.asinLocked || false, {nonNullable: true}),
      photoLocked: new FormControl(author.photoLocked || false, {nonNullable: true}),
    });
  });
  protected readonly updateMutation = injectMutation(() => this.authorCommands.update());
  protected readonly uploadMutation = injectMutation(() => this.authorCommands.uploadPhoto());
  readonly hasPhoto = linkedSignal({
    source: () => [this.authorId(), this.photoTimestamp()],
    computation: () => true,
  });

  get photoUrl(): string {
    return this.urlHelper.getAuthorPhotoUrl(this.authorId(), this.photoTimestamp());
  }

  toggleLock(field: string): void {
    const lockedControl = this.form().get(field + 'Locked');
    if (!lockedControl) return;
    const isLocked = !lockedControl.value;
    lockedControl.setValue(isLocked);

    this.saveMetadata();
  }

  togglePhotoLock(): void {
    const lockedControl = this.form().controls.photoLocked;
    lockedControl.setValue(!lockedControl.value);
    this.saveMetadata();
  }

  onSave(): void {
    this.saveMetadata();
  }

  lockAll(): void {
    const form = this.form();
    for (const field of ['name', 'description', 'asin']) {
      form.get(field + 'Locked')?.setValue(true);
    }
    form.controls.photoLocked.setValue(true);
    this.saveMetadata();
  }

  unlockAll(): void {
    const form = this.form();
    for (const field of ['name', 'description', 'asin']) {
      form.get(field + 'Locked')?.setValue(false);
    }
    form.controls.photoLocked.setValue(false);
    this.saveMetadata();
  }

  openPhotoSearch(): void {
    const ref = this.dialogService.open(AuthorPhotoSearchComponent, {
      data: {authorId: this.authorId(), authorName: this.author().name},
      header: this.t.translate('authorBrowser.editor.searchPhotoTitle'),
      width: '70vw',
      height: '80vh',
      modal: true,
      closable: true,
      dismissableMask: true,
      contentStyle: {'overflow': 'hidden', 'padding': '0', 'display': 'flex', 'flex-direction': 'column'}
    });
    ref?.onClose.subscribe((result: boolean) => {
      if (result) {
        this.authorUpdated.emit();
      }
    });
  }

  onPhotoError(): void {
    this.hasPhoto.set(false);
  }

  onUpload({files}: FileUploadHandlerEvent): void {
    const [file] = files;
    this.uploadMutation.mutate({authorId: this.authorId(), file}, {
      onSuccess: () => {
        this.authorUpdated.emit();
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('authorBrowser.editor.toast.photoUploadedSummary'),
          detail: this.t.translate('authorBrowser.editor.toast.photoUploadedDetail')
        });
      },
    });
  }

  private saveMetadata(): void {
    const formValue = this.form().getRawValue();
    const request = {
      name: formValue.name.trim() || undefined,
      description: formValue.description.trim(),
      asin: formValue.asin.trim(),
      nameLocked: formValue.nameLocked,
      descriptionLocked: formValue.descriptionLocked,
      asinLocked: formValue.asinLocked,
      photoLocked: formValue.photoLocked
    };

    this.updateMutation.mutate({authorId: this.authorId(), request}, {
      onSuccess: () => {
        this.authorUpdated.emit();
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('authorBrowser.editor.toast.successSummary'),
          detail: this.t.translate('authorBrowser.editor.toast.successDetail')
        });
      },
    });
  }
}
