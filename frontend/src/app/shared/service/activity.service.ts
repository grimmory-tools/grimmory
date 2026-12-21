import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Service, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from '@openng/optimus-ui/api';
import { injectMutation, injectQuery, QueryClient } from '@tanstack/angular-query';
import { lastValueFrom } from 'rxjs';
import { MetadataSourceCommandService } from '../../features/metadata/sources/metadata-source-command.service';
import { MetadataSourceQueryService } from '../../features/metadata/sources/metadata-source-query.service';
import { TaskService } from '../../features/settings/task-management/task.service';
import { UserService } from '../../features/settings/user-management/user.service';
import { MetadataBatchStatus, type MetadataBatchProgressNotification } from '../model/metadata-batch-progress.model';

export interface ActivityTask extends MetadataBatchProgressNotification {
  readonly kind: 'fetch' | 'import' | 'review';
  readonly libraryId?: number;
}

const CLEAR_FINISHED_AFTER_MS = 4_000;

@Service()
export class ActivityService {
  private readonly metadataQueries = inject(MetadataSourceQueryService);
  private readonly metadataCommands = inject(MetadataSourceCommandService);
  private readonly taskService = inject(TaskService);
  private readonly queryClient = inject(QueryClient);
  private readonly userService = inject(UserService);
  private readonly messageService = inject(MessageService);
  private readonly transloco = inject(TranslocoService);

  private readonly fetch = signal<ActivityTask | null>(null);
  private clearFetchTimer?: ReturnType<typeof setTimeout>;
  private readonly libraryImport = signal<ActivityTask | null>(null);
  private readonly reviews = injectQuery(() => {
    const permissions = this.userService.currentUser()?.permissions;
    return {
      ...this.metadataQueries.activeReviewTasks(),
      enabled: !!permissions && (permissions.admin || permissions.canEditMetadata),
      select: reviews => reviews.map<ActivityTask>(review => ({ ...review, kind: 'review' })),
    };
  });
  private readonly deleteReview = injectMutation(() => this.metadataCommands.deleteReviewTask());
  private readonly cancelRefresh = injectMutation(() => ({
    mutationFn: (taskId: string) => lastValueFrom(this.taskService.cancelTask(taskId)),
  }));

  readonly tasks = computed<readonly ActivityTask[]>(() => {
    const fetch = this.fetch();
    const libraryImport = this.libraryImport();
    const reviews = this.reviews.data() ?? [];
    return [
      reviews.some(review => review.taskId === fetch?.taskId) ? null : fetch,
      libraryImport?.completed ? libraryImport : null,
      ...reviews,
    ].filter(task => task !== null);
  });

  handleMetadataProgress(progress: MetadataBatchProgressNotification): void {
    clearTimeout(this.clearFetchTimer);
    this.fetch.set({ ...progress, kind: 'fetch' });
    if (progress.status === MetadataBatchStatus.COMPLETED || progress.status === MetadataBatchStatus.CANCELLED) {
      this.clearFetchTimer = setTimeout(() => this.fetch.set(null), CLEAR_FINISHED_AFTER_MS);
    }
  }

  startImport(libraryName: string, total: number): void {
    this.libraryImport.set({
      kind: 'import',
      taskId: 'import',
      status: MetadataBatchStatus.IN_PROGRESS,
      completed: 0,
      total,
      message: libraryName,
    });
  }

  attachImportLibrary(libraryId: number): void {
    this.libraryImport.update(task => task && { ...task, libraryId });
  }

  recordImportedBook(): void {
    this.libraryImport.update(task => {
      if (task?.status !== MetadataBatchStatus.IN_PROGRESS) return task;
      const completed = task.completed + 1;
      return { ...task, completed, status: completed < task.total ? task.status : MetadataBatchStatus.COMPLETED };
    });
  }

  abortImport(): void {
    this.libraryImport.update(task => task?.libraryId === undefined ? null : task);
  }

  cancelFetch(taskId: string): void {
    this.cancelRefresh.mutate(taskId, {
      onSuccess: () => this.messageService.add({
        severity: 'success',
        summary: this.transloco.translate('layout.activity.cancelScheduledSummary'),
        detail: this.transloco.translate('layout.activity.cancelScheduledDetail'),
      }),
      onError: error => {
        if (error instanceof HttpErrorResponse && error.status === 404) this.clearFetch(taskId);
      },
    });
  }

  dismiss({ kind, taskId }: ActivityTask): void {
    if (kind === 'import') {
      this.libraryImport.set(null);
      return;
    }
    this.clearFetch(taskId);
    if (kind === 'review') {
      this.queryClient.setQueryData(this.metadataQueries.activeReviewTasks().queryKey, reviews =>
        reviews?.filter(review => review.taskId !== taskId));
      this.deleteReview.mutate({ taskId });
    }
  }

  private clearFetch(taskId: string): void {
    this.fetch.update(fetch => fetch?.taskId === taskId ? null : fetch);
  }
}
