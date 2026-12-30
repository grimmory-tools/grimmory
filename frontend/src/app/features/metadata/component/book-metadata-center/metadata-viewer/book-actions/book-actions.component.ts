import {ChangeDetectionStrategy, Component, computed, inject, input} from '@angular/core';
import {Router} from '@angular/router';
import {TranslocoPipe} from '@jsverse/transloco';
import {LucideBookOpen, LucideDownload, LucideDynamicIcon, LucideEllipsis, LucidePlay, LucideZap} from '@lucide/angular';
import {DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {injectMutation} from '@tanstack/angular-query';

import {LayoutService} from '../../../../../../shared/layout/layout.service';
import {AppButtonComponent} from '../../../../../../shared/ui/button/app-button.component';
import {AppMenuComponent, contextMenuRequest} from '../../../../../../shared/ui/menu/app-menu.component';
import {AppMenuItemComponent} from '../../../../../../shared/ui/menu/app-menu-item.component';
import {AppMenuSectionComponent} from '../../../../../../shared/ui/menu/app-menu-section.component';
import {AppMenuSeparatorComponent} from '../../../../../../shared/ui/menu/app-menu-separator.component';
import {AppSplitButtonComponent} from '../../../../../../shared/ui/split-button/app-split-button.component';
import {BookFileLabelComponent} from '../../../../../book/components/book-file-label/book-file-label.component';
import {BookMenuComponent} from '../../../../../book/components/book-menu/book-menu.component';
import {
  bookActionPermissions,
  bookContentFiles,
  bookDownloadFiles,
  bookGrimmoryProgress,
  bookReadAction,
  canAttachToAnotherBook,
  progressText,
} from '../../../../../book/data/book-actions';
import {BookCommandService} from '../../../../../book/data/book-command.service';
import {type BookDetail} from '../../../../../book/data/book-response.models';
import {withLegacyBookCache} from '../../../../../book/service/book-command-legacy-adapter';
import {BookDialogHelperService} from '../../../../../book/service/book-dialog-helper.service';
import {BookFileService} from '../../../../../book/service/book-file.service';
import {BookNavigationService} from '../../../../../book/service/book-navigation.service';
import {invalidateAllLegacyBooks} from '../../../../../book/service/legacy-book-cache';
import {LibraryService} from '../../../../../book/service/library.service';
import {UserService} from '../../../../../settings/user-management/user.service';
import {MetadataSourceCommandService} from '../../../../sources/metadata-source-command.service';
import {formatFileSize, getDisplayFormat} from '../book-file-display';

@Component({
  selector: 'app-book-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {class: 'mt-auto border-t border-border pt-2.5'},
  imports: [
    TranslocoPipe,
    AppButtonComponent,
    AppMenuComponent,
    AppMenuItemComponent,
    AppMenuSectionComponent,
    AppMenuSeparatorComponent,
    AppSplitButtonComponent,
    BookFileLabelComponent,
    BookMenuComponent,
    LucideDownload,
    LucideDynamicIcon,
    LucideEllipsis,
    LucideZap,
  ],
  templateUrl: './book-actions.component.html',
})
export class BookActionsComponent {
  private readonly bookCommands = inject(BookCommandService);
  private readonly metadataSourceCommands = inject(MetadataSourceCommandService);
  private readonly libraryService = inject(LibraryService);
  private readonly userService = inject(UserService);
  private readonly router = inject(Router);
  private readonly dialogRef = inject(DynamicDialogRef, {optional: true});
  protected readonly isDesktop = inject(LayoutService).isDesktop;
  protected readonly navigation = inject(BookNavigationService);
  protected readonly files = inject(BookFileService);
  protected readonly dialogs = inject(BookDialogHelperService);

  readonly book = input.required<BookDetail>();

  protected readonly contextMenuRequest = contextMenuRequest;
  protected readonly getDisplayFormat = getDisplayFormat;
  protected readonly permissions = computed(() =>
    bookActionPermissions(this.userService.currentUser()?.permissions));
  protected readonly downloadFiles = computed(() => bookDownloadFiles(this.book(), this.permissions()));
  protected readonly readAction = computed(() => bookReadAction(this.book()));
  protected readonly readIcon = computed(() =>
    (this.readAction() === 'read' ? LucideBookOpen : LucidePlay).icon);
  protected readonly readProgress = computed(() => {
    const progress = bookGrimmoryProgress(this.book()) ?? 0;
    return progress < 100 ? progressText(progress) : '';
  });
  protected readonly readFormats = computed(() => {
    const files = bookContentFiles(this.book());
    return files.filter((file, index) => files.findIndex(({bookType}) => bookType === file.bookType) === index);
  });
  protected readonly downloadLabel = computed(() => {
    const [file] = this.downloadFiles();
    const format = getDisplayFormat(file);
    const size = formatFileSize(file);
    return format ? `${format} · ${size}` : size;
  });
  protected readonly attachable = computed(() =>
    canAttachToAnotherBook(this.book(), this.libraryService.findLibraryById(this.book().libraryId)));

  protected readonly setPhysicalMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setPhysical(), invalidateAllLegacyBooks));
  protected readonly refreshMetadataMutation = injectMutation(() => this.metadataSourceCommands.refreshMetadata());

  protected leaveIfShowing(removedBookIds: readonly number[]): void {
    if (!removedBookIds.includes(this.book().id)) return;
    if (this.dialogRef) {
      this.dialogRef.close();
    } else {
      void this.router.navigate(['/dashboard']);
    }
  }
}
