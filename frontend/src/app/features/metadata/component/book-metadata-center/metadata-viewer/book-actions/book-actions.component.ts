import {computed, Component, inject, input, linkedSignal} from '@angular/core';
import {Router} from '@angular/router';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {ConfirmationService, MenuItem} from '@openng/optimus-ui/api';
import {Button} from '@openng/optimus-ui/button';
import {DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {SplitButton} from '@openng/optimus-ui/splitbutton';
import {TieredMenu} from '@openng/optimus-ui/tieredmenu';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {injectMutation} from '@tanstack/angular-query';
import {AppSettingsService} from '../../../../../../shared/service/app-settings.service';
import {
  bookActionPermissions,
  bookAllFiles,
  bookContentFiles,
  bookReadAction,
  canAttachToAnotherBook,
  exceedsEmailSizeLimit,
  isOnlyContentFile,
} from '../../../../../book/data/book-actions';
import {BookCommandService} from '../../../../../book/data/book-command.service';
import {type BookDetail} from '../../../../../book/data/book-response.models';
import {legacyBookCachePatches, withLegacyBookCache} from '../../../../../book/service/book-command-legacy-adapter';
import {BookDialogHelperService} from '../../../../../book/service/book-dialog-helper.service';
import {BookFileService} from '../../../../../book/service/book-file.service';
import {BookNavigationService, type ReadOptions} from '../../../../../book/service/book-navigation.service';
import {invalidateAllLegacyBooks} from '../../../../../book/service/legacy-book-cache';
import {LibraryService} from '../../../../../book/service/library.service';
import {UserService} from '../../../../../settings/user-management/user.service';
import {MetadataSourceCommandService} from '../../../../sources/metadata-source-command.service';
import {injectBookFileDeletion} from '../book-file-deletion';
import {formatFileSize, truncateFileName, getFileExtension, getDisplayFormat, getFileIcon} from '../book-file-display';

@Component({
  selector: 'app-book-actions',
  host: {class: 'action-buttons-container'},
  imports: [
    Button,
    SplitButton,
    TieredMenu,
    Tooltip,
    TranslocoDirective,
    TranslocoPipe,
  ],
  templateUrl: './book-actions.component.html',
  styleUrl: './book-actions.component.scss',
})
export class BookActionsComponent {
  private readonly bookCommands = inject(BookCommandService);
  private readonly metadataSourceCommands = inject(MetadataSourceCommandService);
  private readonly t = inject(TranslocoService);
  private readonly libraryService = inject(LibraryService);
  private readonly bookDialogHelperService = inject(BookDialogHelperService);
  private readonly bookFileService = inject(BookFileService);
  private readonly userService = inject(UserService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly router = inject(Router);
  private readonly dialogRef = inject(DynamicDialogRef, { optional: true });
  private readonly bookNavigationService = inject(BookNavigationService);

  readonly book = input.required<BookDetail>();
  private readonly deletion = injectBookFileDeletion();
  protected readonly getDisplayFormat = getDisplayFormat;
  protected readonly formatFileSize = formatFileSize;
  protected readonly isAutoFetching = linkedSignal({
    source: this.book,
    computation: () => false,
  });

  private readonly setPhysicalMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setPhysical(), invalidateAllLegacyBooks));
  private readonly deleteBooksMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.deleteBooks(), legacyBookCachePatches.deleteBooks));
  private readonly refreshMetadataMutation = injectMutation(() => this.metadataSourceCommands.refreshMetadata());
  private readonly quickSendMutation = injectMutation(() => this.bookCommands.quickSend());

  private readonly userState = this.userService.currentUser;
  private readonly appSettings = this.appSettingsService.appSettings;
  protected readonly actionPermissions = computed(() => bookActionPermissions(this.userState()?.permissions));
  protected readonly hasContentFiles = computed(() => {
    const book = this.book();
    return bookContentFiles(book).length > 0;
  });
  protected readonly readButton = computed(() => {
    const book = this.book();
    if (!book.primaryFile) {
      return null;
    }
    const action = bookReadAction(book);
    return {
      labelKey: `book.readAction.${action}.short`,
      icon: action === 'read' ? 'pi pi-book' : 'pi pi-play',
    };
  });
  readonly readMenuItems = computed<MenuItem[]>(() => {
    const book = this.book();
    const items: MenuItem[] = [];
    const primaryType = book.primaryFile?.bookType;
    if (primaryType === 'EPUB') {
      items.push({
        label: this.t.translate('metadata.viewer.menuStreamingReader'),
        icon: 'pi pi-play',
        command: () => this.bookNavigationService.readBook(book, {streaming: true})
      });
    }

    const readableAlternatives = book.alternativeFormats?.filter(f =>
      f.bookType && ['PDF', 'EPUB', 'FB2', 'MOBI', 'AZW3', 'CBX', 'AUDIOBOOK'].includes(f.bookType)
    ) ?? [];
    const uniqueAltTypes = [...new Set(readableAlternatives.map(f => f.bookType))];

    if (uniqueAltTypes.length > 0 && items.length > 0) {
      items.push({separator: true});
    }

    uniqueAltTypes.forEach(formatType => {
      if (formatType === 'EPUB') {
        items.push({
          label: formatType,
          icon: getFileIcon(formatType),
          items: [
            {
              label: this.t.translate('metadata.viewer.menuStandardReader'),
              icon: 'pi pi-book',
              command: () => this.bookNavigationService.readBook(book, {bookType: formatType})
            },
            {
              label: this.t.translate('metadata.viewer.menuStreamingReader'),
              icon: 'pi pi-play',
              command: () => this.bookNavigationService.readBook(book, {bookType: formatType, streaming: true})
            }
          ]
        });
        return;
      }

      items.push({
        label: formatType,
        icon: getFileIcon(formatType ?? null),
        command: () => this.bookNavigationService.readBook(book, {bookType: formatType})
      });
    });

    return items;
  });
  readonly downloadMenuItems = computed<MenuItem[]>(() => {
    const book = this.book();
    if (!book.alternativeFormats?.length && !book.supplementaryFiles?.length) {
      return [];
    }

    const items: MenuItem[] = [];

    if (book.alternativeFormats?.length) {
      book.alternativeFormats.forEach(format => {
        items.push({
          label: `${format.bookType ?? 'File'} · ${formatFileSize(format)}`,
          icon: getFileIcon(format.bookType ?? null),
          command: () => this.downloadAdditionalFile(book, format.id)
        });
      });
    }

    if (book.alternativeFormats?.length && book.supplementaryFiles?.length) {
      items.push({separator: true});
    }

    if (book.supplementaryFiles?.length) {
      book.supplementaryFiles.forEach(file => {
        const extension = getFileExtension(file.filePath);
        items.push({
          label: `${truncateFileName(file.fileName, 20)} · ${formatFileSize(file)}`,
          icon: getFileIcon(extension),
          tooltipOptions: {tooltipLabel: file.fileName, tooltipPosition: 'left'},
          command: () => this.downloadAdditionalFile(book, file.id)
        });
      });
    }

    return items;
  });
  readonly otherItems = computed<MenuItem[]>(() => {
    const book = this.book();
    const appSettings = this.appSettings();
    if (!this.userState()) {
      return [];
    }

    const permissions = this.actionPermissions();
    const items: MenuItem[] = [];

    items.push({
      label: this.t.translate('metadata.viewer.menuShelf'),
      icon: 'pi pi-folder',
      command: () => {
        void this.assignShelf(book).catch(() => undefined);
      }
    });

    if (permissions.canManageLibrary) {
      const isPhysical = book.isPhysical ?? false;
      items.push({
        label: isPhysical
          ? this.t.translate('metadata.viewer.menuUnmarkPhysical')
          : this.t.translate('metadata.viewer.menuMarkPhysical'),
        icon: isPhysical ? 'pi pi-times-circle' : 'pi pi-book',
        command: () => {
          this.setPhysicalMutation.mutate({bookId: book.id, physical: !isPhysical});
        }
      });
    }

    if (permissions.canUpload) {
      items.push({
        label: this.t.translate('metadata.viewer.menuUploadFile'),
        icon: 'pi pi-upload',
        command: () => {
          void this.bookDialogHelperService.openAdditionalFileUploaderDialog(book).catch(() => undefined);
        },
      });
    }

    if (permissions.canOrganizeFiles && appSettings?.diskType === 'LOCAL') {
      items.push({
        label: this.t.translate('metadata.viewer.menuOrganizeFiles'),
        icon: 'pi pi-arrows-h',
        command: () => {
          void this.openFileMoverDialog(book.id).catch(() => undefined);
        },
      });
    }

    const hasFiles = this.hasContentFiles();

    if (hasFiles && permissions.canEmailBook) {
      items.push({
        label: this.t.translate('metadata.viewer.menuSendBook'),
        icon: 'pi pi-send',
        items: [
          {
            label: this.t.translate('metadata.viewer.menuQuickSend'),
            icon: 'pi pi-bolt',
            command: () => this.quickSend(book)
          },
          {
            label: this.t.translate('metadata.viewer.menuCustomSend'),
            icon: 'pi pi-cog',
            command: () => {
              void this.bookDialogHelperService.openCustomSendDialog(book).catch(() => undefined);
            }
          }
        ]
      });
    }

    const library = this.libraryService.findLibraryById(book.libraryId);
    if (permissions.canManageLibrary && canAttachToAnotherBook(book, library)) {
      items.push({
        label: this.t.translate('metadata.viewer.menuAttachToAnotherBook'),
        icon: 'pi pi-link',
        command: () => {
          void this.bookDialogHelperService.openBookFileAttacherDialog(book).catch(() => undefined);
        },
      });
    }

    if (permissions.canDeleteBook) {
      const deleteFormatItems: MenuItem[] = [];

      if (book.primaryFile) {
        const extension = getFileExtension(book.primaryFile.filePath);
        const isPrimaryOnly = isOnlyContentFile(book, book.primaryFile.id);
        const truncatedName = truncateFileName(book.primaryFile.fileName, 25);
        deleteFormatItems.push({
          label: `${truncatedName} (${formatFileSize(book.primaryFile)}) [Primary]`,
          icon: getFileIcon(extension),
          tooltipOptions: {tooltipLabel: book.primaryFile.fileName, tooltipPosition: 'left'},
          command: () => this.deletion.deleteBookFile(book, book.primaryFile!.id, book.primaryFile!.fileName || 'file', true, isPrimaryOnly)
        });
      }

      if (book.alternativeFormats?.length) {
        book.alternativeFormats.forEach(format => {
          const extension = getFileExtension(format.filePath);
          const truncatedName = truncateFileName(format.fileName, 25);
          deleteFormatItems.push({
            label: `${truncatedName} (${formatFileSize(format)})`,
            icon: getFileIcon(extension),
            tooltipOptions: {tooltipLabel: format.fileName, tooltipPosition: 'left'},
            command: () => this.deletion.deleteBookFile(book, format.id, format.fileName || 'file', false, false)
          });
        });
      }

      if (deleteFormatItems.length > 0) {
        items.push({
          label: this.t.translate('metadata.viewer.menuDeleteFileFormats'),
          icon: 'pi pi-file',
          items: deleteFormatItems
        });
      }

      if (book.supplementaryFiles?.length) {
        const deleteSupplementaryItems: MenuItem[] = [];
        book.supplementaryFiles.forEach(file => {
          const extension = getFileExtension(file.filePath);
          const truncatedName = truncateFileName(file.fileName, 25);
          deleteSupplementaryItems.push({
            label: `${truncatedName} (${formatFileSize(file)})`,
            icon: getFileIcon(extension),
            tooltipOptions: {tooltipLabel: file.fileName, tooltipPosition: 'left'},
            command: () => this.deletion.deleteAdditionalFile(book.id, file.id, file.fileName || 'file')
          });
        });

        items.push({
          label: this.t.translate('metadata.viewer.menuDeleteSupplementaryFiles'),
          icon: 'pi pi-paperclip',
          items: deleteSupplementaryItems
        });
      }

      const allFileNames = bookAllFiles(book).flatMap(file => file.fileName ? [file.fileName] : []);

      const isPhysical = !hasFiles;
      const fileListMessage = allFileNames.length > 0
        ? `\n\nThe following files will be permanently deleted:\n• ${allFileNames.join('\n• ')}`
        : '';

      const deleteLabel = isPhysical ? this.t.translate('metadata.viewer.menuDeleteBook') : this.t.translate('metadata.viewer.menuDeleteBookAllFiles');
      const deleteMessage = isPhysical
        ? this.t.translate('metadata.viewer.confirm.deleteBookMessage', { title: book.metadata?.title })
        : this.t.translate('metadata.viewer.confirm.deleteBookAllFilesMessage', { title: book.metadata?.title, fileList: fileListMessage });
      const deleteAcceptLabel = isPhysical ? this.t.translate('common.delete') : this.t.translate('metadata.viewer.confirm.deleteEverythingBtn');

      items.push({
        label: deleteLabel,
        icon: 'pi pi-trash',
        command: () => {
          this.confirmationService.confirm({
            message: deleteMessage,
            header: deleteLabel,
            icon: 'pi pi-exclamation-triangle',
            acceptIcon: 'pi pi-trash',
            rejectIcon: 'pi pi-times',
            acceptLabel: deleteAcceptLabel,
            rejectLabel: this.t.translate('common.cancel'),
            acceptButtonStyleClass: 'p-button-danger',
            rejectButtonStyleClass: 'p-button-outlined',
            accept: () => {
              this.deleteBooksMutation.mutate({bookIds: [book.id]}, {
                onSuccess: () => {
                  if (this.dialogRef) {
                    this.dialogRef.close();
                  } else {
                    void this.router.navigate(['/dashboard']);
                  }
                },
              });
            }
          });
        },
      });
    }

    return items;
  });
  protected readBook(book: BookDetail, options?: ReadOptions): void {
    this.bookNavigationService.readBook(book, options);
  }

  download(book: BookDetail) {
    this.bookFileService.downloadFile(book);
  }

  downloadAdditionalFile(book: BookDetail, fileId: number) {
    this.bookFileService.downloadAdditionalFile(book, fileId);
  }

  quickRefresh(bookId: number) {
    this.isAutoFetching.set(true);

    this.refreshMetadataMutation.mutate({refreshType: 'BOOKS', bookIds: [bookId]});

    setTimeout(() => {
      this.isAutoFetching.set(false);
    }, 15000);
  }

  quickSend(book: BookDetail) {
    const doSend = () => this.quickSendMutation.mutate({bookId: book.id});

    if (exceedsEmailSizeLimit(book.primaryFile)) {
      this.confirmationService.confirm({
        message: this.t.translate('metadata.viewer.confirm.largeFileMessage'),
        header: this.t.translate('metadata.viewer.confirm.largeFileHeader'),
        icon: 'pi pi-exclamation-triangle',
        acceptLabel: this.t.translate('metadata.viewer.confirm.sendAnyway'),
        rejectLabel: this.t.translate('common.cancel'),
        acceptButtonProps: { severity: 'warn' },
        rejectButtonProps: { severity: 'secondary' },
        accept: doSend,
      });
    } else {
      doSend();
    }
  }

  async assignShelf(book: BookDetail) {
    await this.bookDialogHelperService.openShelfAssignerDialog(book, null);
  }

  async openFileMoverDialog(bookId: number) {
    await this.bookDialogHelperService.openFileMoverDialog(new Set([bookId]));
  }
}
