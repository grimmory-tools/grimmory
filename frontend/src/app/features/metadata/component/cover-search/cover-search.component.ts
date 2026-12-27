import {Component, computed, inject, signal} from '@angular/core';
import {FormBuilder, ReactiveFormsModule, Validators} from '@angular/forms';
import {injectMutation, injectQuery, QueryClient} from '@tanstack/angular-query';
import {Button} from '@openng/optimus-ui/button';
import {InputText} from '@openng/optimus-ui/inputtext';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {BookQueryService} from '../../../book/data/book-query.service';
import {BookCommandService} from '../../../book/data/book-command.service';
import {withLegacyBookCache} from '../../../book/service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../../../book/service/legacy-book-cache';
import {MetadataSourceQueryService} from '../../sources/metadata-source-query.service';
import type {CoverImage, CoverSearchParams} from '../../sources/metadata-source-query.models';
import {Image} from '@openng/optimus-ui/image';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {TranslocoDirective} from '@jsverse/transloco';

const NO_SEARCH: CoverSearchParams = {bookId: 0, coverType: 'ebook'};

@Component({
  selector: 'app-cover-search',
  templateUrl: './cover-search.component.html',
  imports: [
    Button,
    ReactiveFormsModule,
    InputText,
    ProgressSpinner,
    Image,
    Tooltip,
    TranslocoDirective
  ],
  styleUrls: ['./cover-search.component.scss']
})
export class CoverSearchComponent {
  private readonly fb = inject(FormBuilder);
  private readonly dynamicDialogConfig = inject(DynamicDialogConfig);
  protected readonly dynamicDialogRef = inject(DynamicDialogRef);
  private readonly bookQueryService = inject(BookQueryService);
  private readonly bookCommands = inject(BookCommandService);
  private readonly sources = inject(MetadataSourceQueryService);
  private readonly queryClient = inject(QueryClient);

  private readonly setCoverFromUrl = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setCoverFromUrl(), invalidateAllLegacyBooks));

  private readonly bookId: number = this.dynamicDialogConfig.data.bookId;
  readonly searchForm = this.fb.nonNullable.group({
    title: ['', Validators.required],
    author: ['']
  });
  coverType: 'ebook' | 'audiobook' = this.dynamicDialogConfig.data.coverType ?? 'ebook';
  private readonly search = signal<CoverSearchParams | null>(null);
  private readonly query = injectQuery(() => ({
    ...this.sources.coverSearch(this.search() ?? NO_SEARCH),
    enabled: this.search() !== null,
  }));

  readonly coverImages = computed(() => [...(this.query.data() ?? [])].sort((a, b) => a.index - b.index));
  readonly loading = this.query.isFetching;
  readonly failed = computed(() => this.query.isError());
  readonly hasSearched = computed(() => this.search() !== null);

  constructor() {
    const explicitCoverType = this.dynamicDialogConfig.data.coverType;
    this.queryClient.query({
      ...this.bookQueryService.detail(this.bookId, {withDescription: true}),
      staleTime: 'static',
    }).then(book => {
      if (!explicitCoverType && book.primaryFile?.bookType === 'AUDIOBOOK') {
        this.coverType = 'audiobook';
      }
      this.searchForm.patchValue({
        title: book.metadata?.title || '',
        author: book.metadata?.authors?.[0] ?? ''
      });

      if (this.searchForm.valid) {
        this.onSearch();
      }
    });
  }

  onSearch() {
    if (!this.searchForm.valid) return;

    const params: CoverSearchParams = {
      bookId: this.bookId,
      title: this.searchForm.value.title,
      author: this.searchForm.value.author,
      coverType: this.coverType,
    };
    void this.queryClient.resetQueries({queryKey: this.sources.coverSearch(params).queryKey, exact: true});
    this.search.set(params);
  }

  selectAndSave(image: CoverImage) {
    this.setCoverFromUrl.mutate({bookId: this.bookId, target: this.coverType, url: image.url}, {
      onSuccess: () => this.dynamicDialogRef.close(true),
    });
  }

  onClear() {
    this.searchForm.reset();
    this.search.set(null);
  }
}
