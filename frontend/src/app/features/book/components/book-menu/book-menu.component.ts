import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  TemplateRef,
  viewChild,
} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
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
import {
  bookActionPermissions,
  bookAllFiles,
  bookCoverTargets,
  bookDownloadFiles,
  bookFurthestGrimmoryProgress,
  bookProgressPercentage,
  bookReadAction,
  exceedsEmailSizeLimit,
  isMetadataFullyLocked,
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
import {BookDetailsTabs} from '../../service/book-details-tabs';
import {BookFileService} from '../../service/book-file.service';
import {BookNavigationService} from '../../service/book-navigation.service';
import {injectBookFileDeletion} from '../book-file-deletion';
import {BookFileLabelComponent} from '../book-file-label/book-file-label.component';
import {injectBookProgressReset} from '../book-progress-reset';
import {BookReadStatusMenuComponent} from '../book-read-status-menu/book-read-status-menu.component';
import {injectBookShelfMembership} from '../shelf-membership-menu/book-shelf-membership';
import {ShelfMembershipMenuComponent} from '../shelf-membership-menu/shelf-membership-menu.component';

type MenuBook = BookSummary | BookDetail;

function progressText(percentage: number | null | undefined): string {
  return percentage ? `${Math.max(1, Math.round(percentage))}%` : '';
}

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
    BookFileLabelComponent,
    BookReadStatusMenuComponent,
    ShelfMembershipMenuComponent,
  ],
  templateUrl: './book-menu.component.html',
})
export class BookMenuComponent {
  private readonly userService = inject(UserService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly metadataSourceCommands = inject(MetadataSourceCommandService);
  private readonly bookCommands = inject(BookCommandService);
  private readonly shelfCommands = inject(ShelfCommandService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly transloco = inject(TranslocoService);
  protected readonly detailsTabs = inject(BookDetailsTabs);
  protected readonly bookFiles = inject(BookFileService);
  protected readonly navigation = inject(BookNavigationService);
  protected readonly dialogs = inject(BookDialogHelperService);

  readonly books = input<readonly MenuBook[]>([]);
  readonly openInNewTab = input(false, {transform: booleanAttribute});
  readonly deleted = output<readonly number[]>();
  protected readonly extraItems = contentChild<TemplateRef<unknown>>('extraItems');

  private readonly rootMenu = viewChild.required(AppMenuComponent);
  private readonly target = signal<{book: MenuBook; file?: BookFileResponse} | null>(null);
  protected readonly openMenuBookId = signal<number | null>(null);
  readonly openBookId = this.openMenuBookId.asReadonly();

  private readonly shelfMembershipMutation = injectMutation(() => {
    const options = withLegacyBookCache(
      this.shelfCommands.updateMembership(), legacyBookCachePatches.shelfMembership);
    return {
      ...options,
      onSuccess: async (books, ...rest) => {
        await options.onSuccess?.(books, ...rest);
        this.showConfirmedShelves(books);
      },
    } satisfies typeof options;
  });
  private readonly readStatusMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setReadStatus(), legacyBookCachePatches.readStatus));
  private readonly deleteBooksMutation = injectMutation(() => {
    const options = withLegacyBookCache(
      this.bookCommands.deleteBooks(), legacyBookCachePatches.deleteBooks);
    return {
      ...options,
      onSuccess: async (result, ...rest) => {
        await options.onSuccess?.(result, ...rest);
        this.deleted.emit(result.removedBookIds);
      },
    } satisfies typeof options;
  });
  private readonly quickSendMutation = injectMutation(() => this.bookCommands.quickSend());
  private readonly regenerateCoverMutation = injectMutation(() => this.bookCommands.regenerateCover());
  private readonly generateCoverMutation = injectMutation(() => this.bookCommands.generateCover());
  protected readonly refreshMetadataMutation = injectMutation(() => this.metadataSourceCommands.refreshMetadata());
  protected readonly metadataLocksMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setAllMetadataLocks(), legacyBookCachePatches.metadataAllLocks));
  protected readonly resetProgress = injectBookProgressReset();
  protected readonly deleteFile = injectBookFileDeletion();

  protected readonly progressText = progressText;
  protected readonly newTabIcon: LucideIconData = LucideSquareArrowUpRightExit.icon;
  protected readonly permissions = computed(() =>
    bookActionPermissions(this.userService.currentUser()?.permissions));
  protected readonly canOrganizeFile = computed(() =>
    this.permissions().canOrganizeFiles && this.appSettingsService.appSettings()?.diskType === 'LOCAL');

  protected readonly book = computed(() => {
    const opened = this.target()?.book;
    return this.books().find(book => book.id === opened?.id) ?? opened ?? null;
  });
  protected readonly files = computed(() => {
    const book = this.book();
    return book ? bookAllFiles(book) : [];
  });
  protected readonly downloadFiles = computed(() => {
    const book = this.book();
    return book ? bookDownloadFiles(book, this.permissions()) : [];
  });
  protected readonly shelves = injectBookShelfMembership(() => {
    const book = this.book();
    return book ? [book] : [];
  });
  protected readonly shownFile = computed(() => this.target()?.file ?? this.book()?.primaryFile);
  protected readonly readItem = computed(() => {
    const book = this.book();
    const file = this.shownFile();
    if (!book || !file) return null;
    const action = bookReadAction(book, file);
    const continuing = action === 'continueReading' || action === 'continueListening';
    return {
      labelKey: `book.readAction.${action}.long`,
      icon: continuing ? undefined : (action === 'read' ? LucideBookOpen : LucidePlay).icon,
      progress: continuing ? progressText(bookProgressPercentage(book, file)) : '',
    };
  });
  protected readonly grimmoryProgress = computed(() => {
    const book = this.book();
    return book ? progressText(bookFurthestGrimmoryProgress(book)) : '';
  });
  protected readonly metadataLocked = linkedSignal(() => isMetadataFullyLocked(this.book()?.metadata));

  openFor(book: MenuBook, request: ContextMenuRequest, file?: BookFileResponse): void {
    if (!request.contextmenu && this.openBookId() === book.id) {
      this.rootMenu().close();
      return;
    }
    this.target.set({book, file});
    this.openMenuBookId.set(book.id);
    this.rootMenu().openFrom(request);
  }

  protected updateShelves(change: Omit<UpdateShelfMembershipVariables, 'bookIds'>): void {
    this.shelfMembershipMutation.mutate({bookIds: [this.book()!.id], ...change});
  }

  protected setReadStatus(status: BookReadStatus): void {
    this.readStatusMutation.mutate({bookIds: [this.book()!.id], status});
  }

  protected setMetadataLock(book: MenuBook, locked: boolean): void {
    this.metadataLocksMutation.mutate({bookIds: [book.id], locked}, {
      onError: () => this.metadataLocked.set(isMetadataFullyLocked(this.book()?.metadata)),
    });
  }

  protected changeCovers(book: MenuBook, kind: 'regenerate' | 'generate'): void {
    const mutation = kind === 'regenerate' ? this.regenerateCoverMutation : this.generateCoverMutation;
    for (const target of bookCoverTargets(book, kind)) {
      mutation.mutate({bookId: book.id, target});
    }
  }

  protected quickSend(book: MenuBook): void {
    const send = () => this.quickSendMutation.mutate({bookId: book.id});
    if (!exceedsEmailSizeLimit(book.primaryFile)) {
      send();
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
      accept: send,
    });
  }

  protected deleteBook(book: MenuBook): void {
    this.confirmationService.confirm({
      header: this.transloco.translate('book.menu.confirmDelete.bookHeader'),
      message: this.transloco.translate('book.menu.confirmDelete.bookMessage', {title: book.metadata?.title}),
      acceptLabel: this.transloco.translate('common.delete'),
      rejectLabel: this.transloco.translate('common.cancel'),
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-outlined',
      accept: () => this.deleteBooksMutation.mutate({bookIds: [book.id]}),
    });
  }

  private showConfirmedShelves(books: readonly BookDetail[]): void {
    this.target.update(target => {
      const updated = books.find(book => book.id === target?.book.id);
      return target && updated ? {...target, book: {...target.book, shelves: updated.shelves}} : target;
    });
  }
}
