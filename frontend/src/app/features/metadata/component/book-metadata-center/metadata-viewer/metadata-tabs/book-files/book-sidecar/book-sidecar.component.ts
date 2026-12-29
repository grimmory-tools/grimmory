import {DatePipe, JsonPipe} from '@angular/common';
import {Component, computed, inject, input} from '@angular/core';
import {TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';
import {Button} from '@openng/optimus-ui/button';
import {Tag} from '@openng/optimus-ui/tag';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {injectMutation, injectQuery, QueryClient} from '@tanstack/angular-query';
import {withLegacyBookCache} from '../../../../../../../book/service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../../../../../../../book/service/legacy-book-cache';
import {MetadataSourceCommandService} from '../../../../../../sources/metadata-source-command.service';
import {metadataSourceQueryKeys} from '../../../../../../sources/metadata-source-query-keys';
import {MetadataSourceQueryService} from '../../../../../../sources/metadata-source-query.service';
import {type SidecarSyncStatus} from '../../../../../../sources/sidecar.models';

const STATUS_TAGS = {
  IN_SYNC: {label: 'syncStatusInSync', severity: 'success'},
  OUTDATED: {label: 'syncStatusOutdated', severity: 'warn'},
  CONFLICT: {label: 'syncStatusConflict', severity: 'danger'},
  MISSING: {label: 'syncStatusMissing', severity: 'secondary'},
  NOT_APPLICABLE: {label: 'syncStatusNA', severity: 'info'},
} as const satisfies Record<SidecarSyncStatus, {label: string; severity: Tag['severity']}>;

@Component({
  selector: 'app-book-sidecar',
  templateUrl: './book-sidecar.component.html',
  styleUrl: './book-sidecar.component.scss',
  imports: [Button, Tag, Tooltip, JsonPipe, DatePipe, TranslocoDirective, TranslocoPipe],
})
export class BookSidecarComponent {
  private readonly sources = inject(MetadataSourceQueryService);
  private readonly sourceCommands = inject(MetadataSourceCommandService);
  private readonly queryClient = inject(QueryClient);

  readonly bookId = input.required<number>();

  private readonly statusQuery = injectQuery(() => this.sources.sidecarStatus(this.bookId()));
  protected readonly status = computed(() => this.statusQuery.isError() ? undefined : this.statusQuery.data()?.status);
  protected readonly statusTag = computed(() => {
    const status = this.status();
    return status && STATUS_TAGS[status];
  });
  private readonly hasSidecar = computed(() => {
    const status = this.status();
    return status !== undefined && status !== 'MISSING' && status !== 'NOT_APPLICABLE';
  });

  private readonly contentQuery = injectQuery(() => ({
    ...this.sources.sidecar(this.bookId()),
    enabled: this.hasSidecar(),
  }));
  protected readonly content = computed(() =>
    this.hasSidecar() && !this.contentQuery.isError() ? this.contentQuery.data() : undefined);

  protected readonly loading = computed(() => this.statusQuery.isLoading() || this.contentQuery.isLoading());
  protected readonly failed = computed(() =>
    this.statusQuery.isError() || (this.hasSidecar() && this.contentQuery.isError()));

  protected readonly exportMutation = injectMutation(() => this.sourceCommands.exportSidecar());
  protected readonly importMutation = injectMutation(() => withLegacyBookCache(
    this.sourceCommands.importSidecar(), invalidateAllLegacyBooks));

  protected retry(): void {
    void this.queryClient.invalidateQueries({queryKey: metadataSourceQueryKeys.sidecarQueries(this.bookId())});
  }
}
