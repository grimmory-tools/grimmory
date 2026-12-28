import {UpperCasePipe} from '@angular/common';
import {Component, computed, inject, input, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';
import {Button} from '@openng/optimus-ui/button';
import {Checkbox} from '@openng/optimus-ui/checkbox';
import {Dialog} from '@openng/optimus-ui/dialog';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {injectMutation} from '@tanstack/angular-query';
import {bookActionPermissions, bookFileCounts} from '../../../../../../book/data/book-actions';
import {BookCommandService} from '../../../../../../book/data/book-command.service';
import {type BookDetail, type BookFileResponse} from '../../../../../../book/data/book-response.models';
import {withLegacyBookCache} from '../../../../../../book/service/book-command-legacy-adapter';
import {BookFileService} from '../../../../../../book/service/book-file.service';
import {BookNavigationService} from '../../../../../../book/service/book-navigation.service';
import {invalidateAllLegacyBooks} from '../../../../../../book/service/legacy-book-cache';
import {UserService} from '../../../../../../settings/user-management/user.service';
import {injectBookFileDeletion} from '../../book-file-deletion';
import {formatFileSize, getFileExtension, getFileIcon, getFileTypeBgColor} from '../../book-file-display';

@Component({
  selector: 'app-book-files',
  imports: [
    Button,
    Tooltip,
    UpperCasePipe,
    TranslocoDirective,
    TranslocoPipe,
    Dialog,
    Checkbox,
    FormsModule,
  ],
  templateUrl: './book-files.component.html',
  styleUrl: './book-files.component.scss',
})
export class BookFilesComponent {
  private readonly userService = inject(UserService);
  private readonly bookCommands = inject(BookCommandService);
  protected readonly bookNavigation = inject(BookNavigationService);
  protected readonly bookFileService = inject(BookFileService);

  readonly book = input.required<BookDetail>();
  protected readonly deleteFile = injectBookFileDeletion();
  protected readonly formatFileSize = formatFileSize;
  protected readonly getFileExtension = getFileExtension;
  protected readonly getFileIcon = getFileIcon;
  protected readonly getFileTypeBgColor = getFileTypeBgColor;
  private readonly detachFileMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.detachFile(), invalidateAllLegacyBooks));

  protected readonly actionPermissions = computed(() =>
    bookActionPermissions(this.userService.currentUser()?.permissions));
  protected readonly counts = computed(() => bookFileCounts(this.book()));
  protected readonly sections = computed(() => {
    const {primaryFile, alternativeFormats, supplementaryFiles} = this.book();
    const {formats, total} = this.counts();
    const {canManageLibrary} = this.actionPermissions();
    const canDetach = canManageLibrary && formats > 1;
    return [
      {key: 'primaryFile', files: primaryFile ? [primaryFile] : [], canDetach},
      {key: 'alternativeFormats', files: alternativeFormats ?? [], canDetach},
      {key: 'supplementaryFiles', files: supplementaryFiles ?? [], canDetach: canManageLibrary && total > 1},
    ].filter(section => section.files.length);
  });

  protected readonly detachTarget = signal<BookFileResponse | null>(null);
  protected readonly copyMetadata = signal(true);

  protected requestDetach(file: BookFileResponse): void {
    this.copyMetadata.set(true);
    this.detachTarget.set(file);
  }

  protected confirmDetach(): void {
    const file = this.detachTarget();
    if (!file) return;
    this.detachTarget.set(null);
    this.detachFileMutation.mutate({
      bookId: file.bookId,
      fileId: file.id,
      copyMetadata: this.copyMetadata(),
    });
  }
}
