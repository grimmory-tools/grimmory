import {Component, computed, effect, inject, OnInit, signal, untracked, ViewChild} from '@angular/core';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {FetchedProposal, MetadataTaskService} from '../../../book/service/metadata-task';
import {BookService} from '../../../book/service/book.service';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {Button} from '@openng/optimus-ui/button';
import {Divider} from '@openng/optimus-ui/divider';
import {ProgressBar} from '@openng/optimus-ui/progressbar';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {metadataSourceQueryKeys} from '../../sources/metadata-source-query-keys';
import {MetadataPickerComponent} from '../book-metadata-center/metadata-picker/metadata-picker.component';
import {DecimalPipe} from '@angular/common';
import {TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';
import {injectQuery, QueryClient} from '@tanstack/angular-query';
import {retryTransientQueryError} from '../../../../core/data/query-transport';

@Component({
  selector: 'app-metadata-review-dialog-component',
  standalone: true,
  templateUrl: './metadata-review-dialog-component.html',
  styleUrls: ['./metadata-review-dialog-component.scss'],
  imports: [
    DecimalPipe,MetadataPickerComponent, ProgressSpinner, Button, Divider, ProgressBar, Tooltip, TranslocoDirective, TranslocoPipe],
})
export class MetadataReviewDialogComponent implements OnInit {
  private readonly config = inject(DynamicDialogConfig);
  private readonly dialogRef = inject(DynamicDialogRef);
  private readonly metadataTaskService = inject(MetadataTaskService);
  private readonly bookService = inject(BookService);
  private readonly queryClient = inject(QueryClient);

  @ViewChild(MetadataPickerComponent)
  pickerComponent!: MetadataPickerComponent;

  readonly proposals = signal<FetchedProposal[]>([]);
  readonly currentIndex = signal(0);
  private readonly currentBookId = computed(() => this.proposals()[this.currentIndex()]?.bookId ?? null);
  private readonly bookDetailQuery = injectQuery(() => ({
    ...this.bookService.bookDetailQueryOptions(this.currentBookId() ?? -1, true),
    enabled: this.currentBookId() != null,
    retry: retryTransientQueryError,
  }));
  readonly currentBook = computed(() => this.bookDetailQuery.data() ?? null);
  readonly loading = computed(() => this.currentBook() === null);

  constructor() {
    // A proposal can outlive its book, so skip any whose book cannot be loaded.
    effect(() => {
      if (this.bookDetailQuery.isError()) {
        untracked(() => this.onNext());
      }
    });
  }

  ngOnInit() {
    const taskId = this.config.data?.taskId;
    if (!taskId) {
      this.dialogRef.close();
      return;
    }

    this.metadataTaskService.getTaskWithProposals(taskId).subscribe({
      next: (task) => {
        this.proposals.set(task.proposals || []);
        this.currentIndex.set(0);
      },
      error: () => {
        this.dialogRef.close();
      },
    });
  }

  get currentProposal(): FetchedProposal | null {
    return this.proposals()[this.currentIndex()] ?? null;
  }

  onSave(): void {
    const currentProposal = this.currentProposal;
    if (!currentProposal) return;
    this.pickerComponent.onSave();
    this.metadataTaskService.updateProposalStatus(currentProposal.taskId, currentProposal.proposalId, 'ACCEPTED').subscribe({
      next: () => {
        if (this.isLast) {
          this.metadataTaskService.deleteTask(currentProposal.taskId).subscribe(() => this.refreshActiveReviews());
        } else {
          this.refreshActiveReviews();
        }
      }
    });
  }

  private refreshActiveReviews(): void {
    void this.queryClient.invalidateQueries({queryKey: metadataSourceQueryKeys.activeReviewTasks()});
  }

  onNext(): void {
    const nextIndex = this.currentIndex() + 1;
    if (nextIndex >= this.proposals().length) {
      this.dialogRef.close();
    } else {
      this.currentIndex.set(nextIndex);
    }
  }

  lockAllMetadata(): void {
    this.pickerComponent?.lockAll();
  }

  unlockAllMetadata(): void {
    this.pickerComponent?.unlockAll();
  }

  get isLast(): boolean {
    return this.currentIndex() === this.proposals().length - 1;
  }

  close(): void {
    this.dialogRef.close();
  }
}
