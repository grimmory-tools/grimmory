import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {Router} from '@angular/router';
import {TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {
  LucideBookOpen,
  LucidePlay,
  LucideSquareArrowUpRightExit,
  type LucideIconData,
} from '@lucide/angular';
import {injectMutation} from '@tanstack/angular-query';

import {AppMenuComponent, type ContextMenuRequest} from '../../../../shared/ui/menu/app-menu.component';
import {AppMenuCheckboxComponent} from '../../../../shared/ui/menu/app-menu-checkbox.component';
import {AppMenuItemComponent} from '../../../../shared/ui/menu/app-menu-item.component';
import {AppMenuSeparatorComponent} from '../../../../shared/ui/menu/app-menu-separator.component';
import {UserService} from '../../../settings/user-management/user.service';
import {MetadataSourceCommandService} from '../../../metadata/sources/metadata-source-command.service';
import {BookCommandService} from '../../data/book-command.service';
import {type UpdateShelfMembershipVariables} from '../../../shelf/data/shelf-command.models';
import {ShelfCommandService} from '../../../shelf/data/shelf-command.service';
import {type BookProgressSource} from '../../data/book-command.models';
import {
  bookActionPermissions,
  bookContentFiles,
  bookCoverTargets,
  bookProgressPercentage,
  bookReadAction,
  type BookReadAction,
  exceedsEmailSizeLimit,
} from '../../data/book-actions';
import {
  type BookDetail,
  type BookFileResponse,
  type BookSummary,
  type BookReadStatus,
} from '../../data/book-response.models';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {legacyBookCachePatches, withLegacyBookCache} from '../../service/book-command-legacy-adapter';
import {BookDialogHelperService} from '../../service/book-dialog-helper.service';
import {BookFileService} from '../../service/book-file.service';
import {BookNavigationService} from '../../service/book-navigation.service';
import {injectBookFileDeletion} from '../book-file-deletion';
import {injectBookProgressReset} from '../book-progress-reset';
import {BookReadStatusMenuComponent} from '../book-read-status-menu/book-read-status-menu.component';
import {injectBookShelfMembership} from '../shelf-membership-menu/book-shelf-membership';
import {ShelfMembershipMenuComponent} from '../shelf-membership-menu/shelf-membership-menu.component';
import {
  bookFileLabelParts,
  type BookFileLabelParts,
} from './book-menu-file-label';

const BOOK_MENU_READ_ACTION_LABEL_KEYS: Readonly<Record<BookReadAction, string>> = {
  read: 'book.readAction.read.long',
  continueReading: 'book.readAction.continueReading.long',
  play: 'book.readAction.play.long',
  continueListening: 'book.readAction.continueListening.long',
};

@Component({
  selector: 'app-book-menu',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {class: 'contents'},
  imports: [
    NgTemplateOutlet,
    TranslocoPipe,
    AppMenuComponent,
    AppMenuCheckboxComponent,
    AppMenuItemComponent,
    AppMenuSeparatorComponent,
    BookReadStatusMenuComponent,
    ShelfMembershipMenuComponent,
  ],
  templateUrl: './book-menu.component.html',
})
export class BookMenuComponent {
  private readonly userService = inject(UserService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly bookFiles = inject(BookFileService);
  private readonly bookNavigation = inject(BookNavigationService);
  private readonly dialogHelper = inject(BookDialogHelperService);
  private readonly metadataSourceCommands = inject(MetadataSourceCommandService);
  private readonly bookCommands = inject(BookCommandService);
  private readonly shelfCommands = inject(ShelfCommandService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  readonly books = input<readonly BookSummary[]>([]);
  readonly openInNewTab = input(false, {transform: booleanAttribute});

  readonly deleted = output<readonly number[]>();

  private readonly rootMenu = viewChild.required(AppMenuComponent);
  private readonly bookSnapshot = signal<BookSummary | null>(null);
  private readonly fileSnapshot = signal<BookFileResponse | undefined>(undefined);
  private readonly openMenuBookId = signal<number | null>(null);
  readonly openBookId = this.openMenuBookId.asReadonly();

  private readonly shelfMembershipMutation = injectMutation(() => {
    const options = withLegacyBookCache(
      this.shelfCommands.updateMembership(), legacyBookCachePatches.shelfMembership);
    return {
      ...options,
      onSuccess: async (data, variables, onMutateResult, context) => {
        await options.onSuccess?.(data, variables, onMutateResult, context);
        this.updateShelfSnapshot(data);
      },
    } satisfies typeof options;
  });
  private readonly readStatusMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setReadStatus(), legacyBookCachePatches.readStatus));
  private readonly refreshMetadataMutation = injectMutation(() => this.metadataSourceCommands.refreshMetadata());
  private readonly deleteBooksMutation = injectMutation(() => {
    const options = withLegacyBookCache(
      this.bookCommands.deleteBooks(), legacyBookCachePatches.deleteBooks);
    return {
      ...options,
      onSuccess: async (data, variables, onMutateResult, context) => {
        await options.onSuccess?.(data, variables, onMutateResult, context);
        this.deleted.emit(data.removedBookIds);
      },
    } satisfies typeof options;
  });
  private readonly deleteFile = injectBookFileDeletion();
  private readonly quickSendMutation = injectMutation(() => this.bookCommands.quickSend());
  private readonly metadataLocksMutation = injectMutation(() => {
    const options = withLegacyBookCache(
      this.bookCommands.setAllMetadataLocks(), legacyBookCachePatches.metadataAllLocks);
    return {
      ...options,
      onError: async (error, variables, onMutateResult, context) => {
        await options.onError?.(error, variables, onMutateResult, context);
        this.metadataLocked.set(this.book()?.metadata?.allMetadataLocked ?? false);
      },
    } satisfies typeof options;
  });
  private readonly resetProgress = injectBookProgressReset();
  private readonly regenerateCoverMutation = injectMutation(() => this.bookCommands.regenerateCover());
  private readonly generateCoverMutation = injectMutation(() => this.bookCommands.generateCover());

  protected readonly book = computed<BookSummary | null>(() => {
    const snapshot = this.bookSnapshot();
    if (!snapshot) {
      return null;
    }
    return this.books().find(book => book.id === snapshot.id) ?? snapshot;
  });
  protected readonly actionPermissions = computed(() =>
    bookActionPermissions(this.userService.currentUser()?.permissions));
  protected readonly shelves = injectBookShelfMembership(() => {
    const book = this.book();
    return book ? [book] : [];
  });
  private readonly shownFile = computed(() => this.fileSnapshot() ?? this.book()?.primaryFile);
  protected readonly readable = computed(() => this.shownFile() != null);
  private readonly readAction = computed(() => {
    const book = this.book();
    return book ? bookReadAction(book, this.shownFile()) : null;
  });
  protected readonly readLabelKey = computed(() => {
    const action = this.readAction();
    return action ? BOOK_MENU_READ_ACTION_LABEL_KEYS[action] : null;
  });
  protected readonly readProgress = computed(() => {
    const book = this.book();
    const action = this.readAction();
    if (!book || (action !== 'continueReading' && action !== 'continueListening')) {
      return '';
    }
    return `${Math.max(1, Math.round(bookProgressPercentage(book, this.shownFile()) ?? 0))}%`;
  });
  protected readonly readIcon = computed<LucideIconData | undefined>(() => {
    switch (this.readAction()) {
      case 'read':
        return LucideBookOpen.icon;
      case 'play':
        return LucidePlay.icon;
      case 'continueReading':
      case 'continueListening':
      case null:
        return undefined;
    }
  });
  protected readonly newTabIcon: LucideIconData = LucideSquareArrowUpRightExit.icon;
  protected readonly digital = computed(() => {
    const book = this.book();
    return book != null && bookContentFiles(book).length > 0;
  });
  protected readonly quickSendAvailable = computed(() => this.book()?.primaryFile != null);
  protected readonly additionalFiles = computed(() => {
    const book = this.book();
    return book
      ? [...(book.alternativeFormats ?? []), ...(book.supplementaryFiles ?? [])]
      : [];
  });
  protected readonly canOrganizeFile = computed(() =>
    this.actionPermissions().canOrganizeFiles
      && this.appSettingsService.appSettings()?.diskType === 'LOCAL');
  protected readonly hasMetadataActions = computed(() => {
    const permissions = this.actionPermissions();
    return permissions.canEditMetadata || permissions.canLockUnlockMetadata;
  });
  protected readonly metadataLocked = linkedSignal(
    () => this.book()?.metadata?.allMetadataLocked ?? false,
  );
  protected readonly metadataLockPending = computed(() => this.metadataLocksMutation.isPending());

  openFor(book: BookSummary, request: ContextMenuRequest, file?: BookFileResponse): void {
    if (!request.contextmenu && this.openMenuBookId() === book.id) {
      this.rootMenu().close();
      return;
    }
    this.bookSnapshot.set(book);
    this.fileSnapshot.set(file);
    this.openMenuBookId.set(book.id);
    this.rootMenu().openFrom(request);
  }

  close(): void {
    this.rootMenu().close();
  }

  protected fileLabelParts(file: BookFileResponse): BookFileLabelParts {
    return bookFileLabelParts(file);
  }

  protected clearOpenBook(): void {
    this.openMenuBookId.set(null);
  }

  protected onRead(): void {
    this.bookNavigation.readBook(this.book()!, {bookType: this.shownFile()?.bookType});
  }

  protected onShelvesChange(change: Omit<UpdateShelfMembershipVariables, 'bookIds'>): void {
    this.shelfMembershipMutation.mutate({bookIds: [this.book()!.id], ...change});
  }

  protected onSetReadStatus(status: BookReadStatus): void {
    this.readStatusMutation.mutate({bookIds: [this.book()!.id], status});
  }

  protected onResetProgress(source: BookProgressSource): void {
    this.resetProgress(this.book()!, source);
  }

  protected onOrganizeFile(): void {
    void this.dialogHelper.openFileMoverDialog(new Set([this.book()!.id]));
  }

  protected onSearchMetadata(): void {
    this.router.navigate(['/book', this.book()!.id], {queryParams: {tab: 'match'}});
  }

  protected onFetchMetadata(): void {
    this.refreshMetadataMutation.mutate({refreshType: 'BOOKS', bookIds: [this.book()!.id]});
  }

  protected onFetchMetadataWithOptions(): void {
    void this.dialogHelper.openMetadataRefreshDialog(new Set([this.book()!.id]));
  }

  protected onEditMetadata(): void {
    this.router.navigate(['/book', this.book()!.id], {queryParams: {tab: 'edit'}});
  }

  protected onChangeCovers(kind: 'regenerate' | 'generate'): void {
    const book = this.book()!;
    const mutation = kind === 'regenerate' ? this.regenerateCoverMutation : this.generateCoverMutation;
    for (const target of bookCoverTargets(book, kind)) {
      mutation.mutate({bookId: book.id, target});
    }
  }

  protected onMetadataLockChange(locked: boolean): void {
    this.metadataLocksMutation.mutate({bookIds: [this.book()!.id], locked});
  }

  protected onDownload(file?: BookFileResponse): void {
    this.bookFiles.downloadFile(this.book()!, file);
  }

  protected onQuickSend(): void {
    const book = this.book()!;
    if (!exceedsEmailSizeLimit(book.primaryFile)) {
      this.quickSend(book.id);
      return;
    }
    this.confirmationService.confirm({
      message: this.transloco.translate('book.menu.confirm.largeFileMessage'),
      header: this.transloco.translate('book.menu.confirm.largeFileHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.transloco.translate('book.menu.confirm.sendAnyway'),
      rejectLabel: this.transloco.translate('common.cancel'),
      acceptButtonProps: {severity: 'warn'},
      rejectButtonProps: {severity: 'secondary'},
      accept: () => this.quickSend(book.id),
    });
  }

  protected onCustomSend(): void {
    void this.dialogHelper.openCustomSendDialog(this.book()!);
  }

  protected onDeleteRequested(): void {
    const book = this.book()!;
    this.confirmationService.confirm({
      message: this.transloco.translate('book.menu.confirm.deleteBookMessage', {title: book.metadata?.title}),
      header: this.transloco.translate('book.menu.confirm.deleteBookHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      acceptLabel: this.transloco.translate('common.delete'),
      rejectLabel: this.transloco.translate('common.cancel'),
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-outlined',
      accept: () => this.deleteBooksMutation.mutate({bookIds: [book.id]}),
    });
  }

  protected onDeleteFileRequested(file: BookFileResponse): void {
    this.deleteFile(file);
  }

  private quickSend(bookId: number): void {
    this.quickSendMutation.mutate({bookId});
  }

  private updateShelfSnapshot(books: readonly BookDetail[]): void {
    const snapshot = this.bookSnapshot();
    const updated = books.find(book => book.id === snapshot?.id);
    if (snapshot && updated) {
      this.bookSnapshot.set({...snapshot, shelves: updated.shelves});
    }
  }
}
