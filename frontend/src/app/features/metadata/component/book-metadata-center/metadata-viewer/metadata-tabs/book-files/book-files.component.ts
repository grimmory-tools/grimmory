import {UpperCasePipe} from '@angular/common';
import {Component, computed, inject, input, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';
import {Button} from '@openng/optimus-ui/button';
import {Checkbox} from '@openng/optimus-ui/checkbox';
import {Dialog} from '@openng/optimus-ui/dialog';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {injectMutation, injectQuery} from '@tanstack/angular-query';
import {bookActionPermissions, bookAllFiles, bookContentFiles} from '../../../../../../book/data/book-actions';
import {BookCommandService} from '../../../../../../book/data/book-command.service';
import {BookQueryService} from '../../../../../../book/data/book-query.service';
import {type BookFileResponse} from '../../../../../../book/data/book-response.models';
import {withLegacyBookCache} from '../../../../../../book/service/book-command-legacy-adapter';
import {BookFileService} from '../../../../../../book/service/book-file.service';
import {BookNavigationService} from '../../../../../../book/service/book-navigation.service';
import {invalidateAllLegacyBooks} from '../../../../../../book/service/legacy-book-cache';
import {UserService} from '../../../../../../settings/user-management/user.service';
import {AppSettingsService} from '../../../../../../../shared/service/app-settings.service';
import {BookSidecarComponent} from './book-sidecar/book-sidecar.component';
import {injectBookFileDeletion} from '../../../../../../book/components/book-file-deletion';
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
    BookSidecarComponent,
  ],
  templateUrl: './book-files.component.html',
  styleUrl: './book-files.component.scss',
})
export class BookFilesComponent {
  private readonly userService = inject(UserService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly bookQueries = inject(BookQueryService);
  private readonly bookCommands = inject(BookCommandService);
  protected readonly bookNavigation = inject(BookNavigationService);
  protected readonly bookFileService = inject(BookFileService);

  readonly bookId = input.required<number>();
  protected readonly bookQuery = injectQuery(() =>
    this.bookQueries.detail(this.bookId(), {withDescription: true}));
  protected readonly deleteFile = injectBookFileDeletion();
  protected readonly formatFileSize = formatFileSize;
  protected readonly getFileExtension = getFileExtension;
  protected readonly getFileIcon = getFileIcon;
  protected readonly getFileTypeBgColor = getFileTypeBgColor;
  private readonly detachFileMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.detachFile(), invalidateAllLegacyBooks));

  protected readonly actionPermissions = computed(() =>
    bookActionPermissions(this.userService.currentUser()?.permissions));
  protected readonly fileCount = computed(() => {
    const book = this.bookQuery.data();
    return book ? bookAllFiles(book).length : 0;
  });
  protected readonly showSidecar = computed(() => {
    const book = this.bookQuery.data();
    const settings = this.appSettingsService.appSettings();
    return this.actionPermissions().canEditMetadata
      && !!book?.primaryFile
      && !book.isPhysical
      && settings?.diskType === 'LOCAL'
      && (settings.metadataPersistenceSettings.sidecarSettings?.enabled ?? false);
  });
  protected readonly sections = computed(() => {
    const book = this.bookQuery.data();
    if (!book) return [];
    const {primaryFile, alternativeFormats, supplementaryFiles} = book;
    const {canManageLibrary} = this.actionPermissions();
    const canDetach = canManageLibrary && bookContentFiles(book).length > 1;
    return [
      {key: 'primaryFile', files: primaryFile ? [primaryFile] : [], canDetach},
      {key: 'alternativeFormats', files: alternativeFormats ?? [], canDetach},
      {key: 'supplementaryFiles', files: supplementaryFiles ?? [], canDetach: canManageLibrary && this.fileCount() > 1},
    ].filter(section => section.files.length);
  });

  protected readonly detachOpen = signal(false);
  protected readonly detachTarget = signal<BookFileResponse | null>(null);
  protected readonly copyMetadata = signal(true);

  protected requestDetach(file: BookFileResponse): void {
    this.detachTarget.set(file);
    this.copyMetadata.set(true);
    this.detachOpen.set(true);
  }

  protected confirmDetach(): void {
    const file = this.detachTarget();
    if (!file) return;
    this.detachOpen.set(false);
    this.detachFileMutation.mutate({
      bookId: file.bookId,
      fileId: file.id,
      copyMetadata: this.copyMetadata(),
    });
  }
}
