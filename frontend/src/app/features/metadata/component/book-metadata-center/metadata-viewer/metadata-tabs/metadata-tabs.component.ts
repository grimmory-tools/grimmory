import {ChangeDetectionStrategy, computed, Component, inject, input, linkedSignal, output} from '@angular/core';
import type {BookDetail} from '../../../../../book/data/book-response.models';
import {bookContentFiles} from '../../../../../book/data/book-actions';
import {BookMenuComponent} from '../../../../../book/components/book-menu/book-menu.component';
import {Tab, TabList, TabPanel, TabPanels, Tabs} from '@openng/optimus-ui/tabs';
import {BookReviewsComponent} from '../../../../../book/components/book-reviews/book-reviews.component';
import {BookNotesComponent} from '../../../../../book/components/book-notes/book-notes-component';
import {BookReadingSessionsComponent} from '../../book-reading-sessions/book-reading-sessions.component';
import {AppSettingsService} from '../../../../../../shared/service/app-settings.service';
import {BookMetadataManageService} from '../../../../../book/service/book-metadata-manage.service';
import {TranslocoDirective} from '@jsverse/transloco';
import {BookChaptersComponent} from './book-chapters/book-chapters.component';
import {BookCoversComponent} from './book-covers/book-covers.component';
import {BookFilesComponent} from './book-files/book-files.component';
import {BookSeriesComponent} from './book-series/book-series.component';
import {SimilarBooksComponent} from './similar-books/similar-books.component';

type MetadataTabValue = 'series' | 'similar' | 'covers' | 'chapters' | 'files' | 'notes' | 'sessions' | 'reviews';
interface MetadataTab {
  value: MetadataTabValue;
  icon: string;
  labelKey: string;
}

const metadataTab = (value: MetadataTabValue, icon: string, labelKey: string): MetadataTab => ({value, icon, labelKey});

@Component({
  selector: 'app-metadata-tabs',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Tab,
    TabList,
    TabPanel,
    TabPanels,
    Tabs,
    BookMenuComponent,
    BookReviewsComponent,
    BookNotesComponent,
    BookReadingSessionsComponent,
    TranslocoDirective,
    BookSeriesComponent,
    SimilarBooksComponent,
    BookCoversComponent,
    BookChaptersComponent,
    BookFilesComponent
  ],
  templateUrl: './metadata-tabs.component.html',
  styleUrl: './metadata-tabs.component.scss'
})
export class MetadataTabsComponent {
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly bookMetadataManageService = inject(BookMetadataManageService);
  readonly book = input.required<BookDetail>();

  readonly openBook = output<number>();

  protected readonly seriesName = computed(() => this.book().metadata?.seriesName);
  private readonly similarEnabled = computed(() => this.appSettingsService.appSettings()?.similarBookRecommendation ?? false);

  readonly supportsDualCovers = computed(() => this.bookMetadataManageService.supportsDualCovers(this.book()));
  private readonly hasAudiobookFormat = computed(() =>
    bookContentFiles(this.book()).some(file => file.bookType === 'AUDIOBOOK'));
  readonly availableTabs = computed<MetadataTab[]>(() => [
    ...(this.seriesName() ? [metadataTab('series', 'pi pi-ethereum', 'moreInSeries')] : []),
    ...(this.similarEnabled() ? [metadataTab('similar', 'pi pi-bookmark', 'similarBooks')] : []),
    ...(this.supportsDualCovers() ? [metadataTab('covers', 'pi pi-images', 'covers')] : []),
    ...(this.hasAudiobookFormat() ? [metadataTab('chapters', 'pi pi-headphones', 'chapters')] : []),
    metadataTab('files', 'pi pi-folder-open', 'files'),
    metadataTab('notes', 'pi pi-pen-to-square', 'notes'),
    metadataTab('sessions', 'pi pi-clock', 'readingSessions'),
    metadataTab('reviews', 'pi pi-comments', 'reviews'),
  ]);
  readonly activeTab = linkedSignal<MetadataTab[], MetadataTabValue>({
    source: this.availableTabs,
    computation: (availableTabs, previous) =>
      previous && availableTabs.some(tab => tab.value === previous.value)
        ? previous.value
        : availableTabs[0]?.value ?? 'similar',
  });

  onTabChange(value: string | number | undefined): void {
    if (typeof value === 'string' && this.availableTabs().some(tab => tab.value === value)) {
      this.activeTab.set(value as MetadataTabValue);
    }
  }
}
