import {Component, computed, inject, input, output, signal} from '@angular/core';
import {translateSignal, TranslocoPipe} from '@jsverse/transloco';
import {
  LucideBookmark, LucideClock, LucideFolderOpen, LucideHeadphones,
  LucideImages, LucideLibrary, LucideMessagesSquare, LucideSquarePen, type LucideIconData,
} from '@lucide/angular';
import {AppSettingsService} from '../../../../../../shared/service/app-settings.service';
import {AppTabListComponent} from '../../../../../../shared/ui/tabs/app-tab-list.component';
import {AppTabContentDirective, AppTabPanelDirective, AppTabsDirective} from '../../../../../../shared/ui/tabs/app-tabs.directives';
import {BookMenuComponent} from '../../../../../book/components/book-menu/book-menu.component';
import {BookNotesComponent} from '../../../../../book/components/book-notes/book-notes-component';
import {BookReviewsComponent} from '../../../../../book/components/book-reviews/book-reviews.component';
import {bookContentFiles} from '../../../../../book/data/book-actions';
import type {BookDetail} from '../../../../../book/data/book-response.models';
import {BookMetadataManageService} from '../../../../../book/service/book-metadata-manage.service';
import {BookReadingSessionsComponent} from '../../book-reading-sessions/book-reading-sessions.component';
import {BookChaptersComponent} from './book-chapters/book-chapters.component';
import {BookCoversComponent} from './book-covers/book-covers.component';
import {BookFilesComponent} from './book-files/book-files.component';
import {BookSeriesComponent} from './book-series/book-series.component';
import {SimilarBooksComponent} from './similar-books/similar-books.component';

type MetadataTabId = 'series' | 'similar' | 'covers' | 'chapters' | 'files' | 'notes' | 'sessions' | 'reviews';

@Component({
  selector: 'app-metadata-tabs',
  imports: [
    AppTabListComponent,
    AppTabsDirective,
    AppTabPanelDirective,
    AppTabContentDirective,
    TranslocoPipe,
    BookMenuComponent,
    BookSeriesComponent,
    SimilarBooksComponent,
    BookCoversComponent,
    BookChaptersComponent,
    BookFilesComponent,
    BookNotesComponent,
    BookReadingSessionsComponent,
    BookReviewsComponent,
  ],
  templateUrl: './metadata-tabs.component.html',
})
export class MetadataTabsComponent {
  private readonly settings = inject(AppSettingsService);
  private readonly metadata = inject(BookMetadataManageService);

  readonly book = input.required<BookDetail>();
  readonly openBook = output<number>();

  private readonly tabConfigs: readonly {id: MetadataTabId; label: () => string; icon: LucideIconData; available?: () => boolean}[] = [
    {id: 'series', label: translateSignal('metadata.tabs.moreInSeries'), icon: LucideLibrary.icon,
      available: () => !!this.book().metadata?.seriesName},
    {id: 'similar', label: translateSignal('metadata.tabs.similarBooks'), icon: LucideBookmark.icon,
      available: () => this.settings.appSettings()?.similarBookRecommendation ?? false},
    {id: 'covers', label: translateSignal('metadata.tabs.covers'), icon: LucideImages.icon,
      available: () => this.metadata.supportsDualCovers(this.book())},
    {id: 'chapters', label: translateSignal('metadata.tabs.chapters'), icon: LucideHeadphones.icon,
      available: () => bookContentFiles(this.book()).some(file => file.bookType === 'AUDIOBOOK')},
    {id: 'files', label: translateSignal('metadata.tabs.files'), icon: LucideFolderOpen.icon},
    {id: 'notes', label: translateSignal('metadata.tabs.notes'), icon: LucideSquarePen.icon},
    {id: 'sessions', label: translateSignal('metadata.tabs.readingSessions'), icon: LucideClock.icon},
    {id: 'reviews', label: translateSignal('metadata.tabs.reviews'), icon: LucideMessagesSquare.icon},
  ];

  protected readonly tabs = computed(() => this.tabConfigs
    .filter(tab => tab.available?.() ?? true)
    .map(({id, label, icon}) => ({id, label: label(), icon})));

  protected readonly selectedTabId = signal<string | undefined>(undefined);
}
