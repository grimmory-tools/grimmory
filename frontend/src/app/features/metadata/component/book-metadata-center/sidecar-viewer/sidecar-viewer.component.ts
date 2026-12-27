import {Component, computed, inject, input} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {injectMutation, injectQuery, QueryClient} from '@tanstack/angular-query';
import type {BookDetail} from '../../../../book/data/book-response.models';
import {withLegacyBookCache} from '../../../../book/service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../../../../book/service/legacy-book-cache';
import {SidecarMetadata, SidecarSyncStatus} from '../../../sources/sidecar.models';
import {MetadataSourceCommandService} from '../../../sources/metadata-source-command.service';
import {metadataSourceQueryKeys} from '../../../sources/metadata-source-query-keys';
import {MetadataSourceQueryService} from '../../../sources/metadata-source-query.service';
import {Button} from '@openng/optimus-ui/button';
import {Tag} from '@openng/optimus-ui/tag';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {DatePipe, JsonPipe} from '@angular/common';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';

@Component({
  selector: 'app-sidecar-viewer',
  standalone: true,
  templateUrl: './sidecar-viewer.component.html',
  styleUrls: ['./sidecar-viewer.component.scss'],
  imports: [Button, Tag, Tooltip, JsonPipe, DatePipe, TranslocoDirective, TranslocoPipe]
})
export class SidecarViewerComponent {
  private readonly sourceCommands = inject(MetadataSourceCommandService);
  private readonly sources = inject(MetadataSourceQueryService);
  private readonly queryClient = inject(QueryClient);
  private readonly t = inject(TranslocoService);
  readonly book = input<BookDetail | null>(null);
  readonly currentBookId = computed(() => this.book()?.id ?? null);
  private readonly activeLang = toSignal(this.t.langChanges$, {initialValue: this.t.getActiveLang()});

  private readonly statusQuery = injectQuery(() => ({
    ...this.sources.sidecarStatus(this.currentBookId() ?? 0),
    enabled: this.currentBookId() !== null,
  }));

  readonly syncStatus = computed<SidecarSyncStatus | null>(() =>
    this.statusQuery.isError() ? null : this.statusQuery.data()?.status ?? null
  );
  readonly syncStatusSeverity = computed(() => {
    switch (this.syncStatus()) {
      case 'IN_SYNC':
        return 'success';
      case 'OUTDATED':
        return 'warn';
      case 'CONFLICT':
        return 'danger';
      case 'MISSING':
        return 'secondary';
      default:
        return 'info';
    }
  });
  readonly syncStatusLabel = computed(() => {
    const lang = this.activeLang();
    switch (this.syncStatus()) {
      case 'IN_SYNC':
        return this.t.translate('metadata.sidecar.syncStatusInSync', {}, lang);
      case 'OUTDATED':
        return this.t.translate('metadata.sidecar.syncStatusOutdated', {}, lang);
      case 'CONFLICT':
        return this.t.translate('metadata.sidecar.syncStatusConflict', {}, lang);
      case 'MISSING':
        return this.t.translate('metadata.sidecar.syncStatusMissing', {}, lang);
      case 'NOT_APPLICABLE':
        return this.t.translate('metadata.sidecar.syncStatusNA', {}, lang);
      default:
        return this.t.translate('metadata.sidecar.syncStatusUnknown', {}, lang);
    }
  });
  private readonly hasSidecar = computed(() => {
    const status = this.syncStatus();
    return status !== null && status !== 'MISSING' && status !== 'NOT_APPLICABLE';
  });

  private readonly contentQuery = injectQuery(() => ({
    ...this.sources.sidecar(this.currentBookId() ?? 0),
    enabled: this.currentBookId() !== null && this.hasSidecar(),
  }));

  readonly sidecarContent = computed<SidecarMetadata | null>(() =>
    this.hasSidecar() && !this.contentQuery.isError() ? this.contentQuery.data() ?? null : null
  );
  readonly loading = computed(() => this.statusQuery.isLoading() || this.contentQuery.isLoading());
  readonly failed = computed(() => this.statusQuery.isError() || (this.hasSidecar() && this.contentQuery.isError()));
  protected readonly exportMutation = injectMutation(() => this.sourceCommands.exportSidecar());
  protected readonly importMutation = injectMutation(() => withLegacyBookCache(
    this.sourceCommands.importSidecar(), invalidateAllLegacyBooks));

  retryRead(): void {
    const bookId = this.currentBookId();
    if (bookId !== null) {
      void this.queryClient.invalidateQueries({queryKey: metadataSourceQueryKeys.sidecarQueries(bookId)});
    }
  }

  exportToSidecar(): void {
    const bookId = this.currentBookId();
    if (!bookId) return;

    this.exportMutation.mutate({bookId});
  }

  importFromSidecar(): void {
    const bookId = this.currentBookId();
    if (!bookId) return;

    this.importMutation.mutate({bookId});
  }
}
