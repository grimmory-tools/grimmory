import {Component, computed, inject, signal} from '@angular/core';
import {Tab, TabList, TabPanel, TabPanels, Tabs} from '@openng/optimus-ui/tabs';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {bookActionPermissions} from '../../../book/data/book-actions';
import {BookQueryService} from '../../../book/data/book-query.service';
import {UserService} from '../../../settings/user-management/user.service';
import {MetadataEditorComponent} from '../book-metadata-center/metadata-editor/metadata-editor.component';
import {MetadataSearcherComponent} from '../book-metadata-center/metadata-searcher/metadata-searcher.component';
import {Button} from '@openng/optimus-ui/button';
import {injectQuery} from '@tanstack/angular-query';
import {TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';

@Component({
  selector: 'app-multi-book-metadata-editor-component',
  imports: [
    MetadataEditorComponent,
    MetadataSearcherComponent,
    Tab,
    TabList,
    TabPanel,
    TabPanels,
    Tabs,
    Button,
    TranslocoDirective,
    TranslocoPipe
  ],
  templateUrl: './multi-book-metadata-editor-component.html',
  standalone: true,
  styleUrl: './multi-book-metadata-editor-component.scss'
})
export class MultiBookMetadataEditorComponent {

  private readonly config = inject(DynamicDialogConfig);
  readonly ref = inject(DynamicDialogRef);
  private readonly bookQueryService = inject(BookQueryService);
  private readonly userService = inject(UserService);
  bookIds: number[] = this.config.data?.bookIds ?? [];
  loading = false;

  private readonly currentIndex = signal(0);
  private readonly currentBookId = computed(() => this.bookIds[this.currentIndex()] ?? null);
  private readonly bookDetailQuery = injectQuery(() => ({
    ...this.bookQueryService.detail(this.currentBookId() ?? -1, {withDescription: true}),
    enabled: this.currentBookId() != null,
    refetchOnWindowFocus: false,
  }));
  readonly currentBook = computed(() => this.bookDetailQuery.data() ?? null);
  readonly position = computed(() => ({current: this.currentIndex() + 1, total: this.bookIds.length}));

  protected readonly canEditMetadata = computed(() =>
    bookActionPermissions(this.userService.currentUser()?.permissions).canEditMetadata);

  handleNextBook() {
    const next = this.currentIndex() + 1;
    if (next < this.bookIds.length) {
      this.currentIndex.set(next);
    }
  }

  handlePreviousBook() {
    const prev = this.currentIndex() - 1;
    if (prev >= 0) {
      this.currentIndex.set(prev);
    }
  }
}
