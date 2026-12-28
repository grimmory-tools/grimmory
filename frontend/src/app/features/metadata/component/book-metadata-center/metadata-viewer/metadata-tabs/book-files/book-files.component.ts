import {UpperCasePipe} from '@angular/common';
import {computed, Component, inject, input} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';
import {Button} from '@openng/optimus-ui/button';
import {Checkbox} from '@openng/optimus-ui/checkbox';
import {Dialog} from '@openng/optimus-ui/dialog';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {injectMutation} from '@tanstack/angular-query';
import {bookActionPermissions, bookAllFiles, canDetachBookFile, isOnlyContentFile} from '../../../../../../book/data/book-actions';
import {BookCommandService} from '../../../../../../book/data/book-command.service';
import {type BookDetail, type BookFileResponse} from '../../../../../../book/data/book-response.models';
import {withLegacyBookCache} from '../../../../../../book/service/book-command-legacy-adapter';
import {BookFileService} from '../../../../../../book/service/book-file.service';
import {BookNavigationService, type ReadOptions} from '../../../../../../book/service/book-navigation.service';
import {invalidateAllLegacyBooks} from '../../../../../../book/service/legacy-book-cache';
import {UserService} from '../../../../../../settings/user-management/user.service';
import {injectBookFileDeletion} from '../../book-file-deletion';
import {getFileExtension, getFileIcon, getFileTypeBgColor} from '../../book-file-display';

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
  private readonly bookNavigation = inject(BookNavigationService);
  private readonly bookFileService = inject(BookFileService);
  private readonly bookCommands = inject(BookCommandService);

  readonly book = input.required<BookDetail>();
  private readonly deletion = injectBookFileDeletion();
  protected readonly getFileExtension = getFileExtension;
  protected readonly getFileIcon = getFileIcon;
  protected readonly getFileTypeBgColor = getFileTypeBgColor;
  private readonly detachFileMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.detachFile(), invalidateAllLegacyBooks));

  protected readonly actionPermissions = computed(() =>
    bookActionPermissions(this.userService.currentUser()?.permissions));
  private readonly allFiles = computed(() => bookAllFiles(this.book()));
  protected readonly fileCount = computed(() => this.allFiles().length);
  protected readonly detachableFileIds = computed(() => new Set(this.actionPermissions().canManageLibrary
    ? this.allFiles().map(file => file.id).filter(fileId => canDetachBookFile(this.book(), fileId))
    : []));

  showDetachDialog = false;
  detachCopyMetadata = true;
  private detachBookId = 0;
  private detachFileId = 0;
  detachFileName = '';

  protected readBook(book: BookDetail, options?: ReadOptions): void {
    this.bookNavigation.readBook(book, options);
  }

  download(book: BookDetail): void {
    this.bookFileService.downloadFile(book);
  }

  downloadAdditionalFile(book: BookDetail, fileId: number): void {
    this.bookFileService.downloadAdditionalFile(book, fileId);
  }

  downloadAll(book: BookDetail): void {
    this.bookFileService.downloadAllFiles(book);
  }

  deleteFile(book: BookDetail, fileId: number, fileName: string, isPrimary: boolean): void {
    this.deletion.deleteBookFile(book, fileId, fileName, isPrimary, isOnlyContentFile(book, fileId));
  }

  deleteSupplementary(bookId: number, fileId: number, fileName: string): void {
    this.deletion.deleteAdditionalFile(bookId, fileId, fileName);
  }

  detachFile(book: BookDetail, fileId: number, fileName: string): void {
    this.detachBookId = book.id;
    this.detachFileId = fileId;
    this.detachFileName = fileName;
    this.detachCopyMetadata = true;
    this.showDetachDialog = true;
  }

  confirmDetach(): void {
    this.showDetachDialog = false;
    this.detachFileMutation.mutate({
      bookId: this.detachBookId,
      fileId: this.detachFileId,
      copyMetadata: this.detachCopyMetadata,
    });
  }

  getFileSizeInMB(fileInfo: Pick<BookFileResponse, 'fileSizeKb'> | null | undefined): string {
    const sizeKb = fileInfo?.fileSizeKb;
    return sizeKb != null ? `${(sizeKb / 1024).toFixed(2)} MB` : '-';
  }
}
