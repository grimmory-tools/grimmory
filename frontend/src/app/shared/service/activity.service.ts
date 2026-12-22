import { computed, Service, signal } from '@angular/core';
import { MetadataBatchStatus, type MetadataBatchProgressNotification } from '../model/metadata-batch-progress.model';

export interface ActivityTask extends MetadataBatchProgressNotification {
  readonly kind: 'fetch' | 'import' | 'review';
  readonly libraryId?: number;
}

const CLEAR_FINISHED_AFTER_MS = 4_000;

@Service()
export class ActivityService {
  private readonly fetchState = signal<ActivityTask | null>(null);
  private clearFetchTimer?: ReturnType<typeof setTimeout>;
  private readonly importState = signal<ActivityTask | null>(null);

  readonly fetch = this.fetchState.asReadonly();
  readonly libraryImport = computed<ActivityTask | null>(() => {
    const task = this.importState();
    return task?.completed ? task : null;
  });

  handleMetadataProgress(progress: MetadataBatchProgressNotification): void {
    clearTimeout(this.clearFetchTimer);
    this.fetchState.set({ ...progress, kind: 'fetch' });
    if (progress.status === MetadataBatchStatus.COMPLETED || progress.status === MetadataBatchStatus.CANCELLED) {
      this.clearFetchTimer = setTimeout(() => this.fetchState.set(null), CLEAR_FINISHED_AFTER_MS);
    }
  }

  clearFetch(taskId: string): void {
    if (this.fetchState()?.taskId !== taskId) return;
    clearTimeout(this.clearFetchTimer);
    this.fetchState.set(null);
  }

  startImport(libraryName: string, total: number): void {
    this.importState.set({
      kind: 'import',
      taskId: 'import',
      status: MetadataBatchStatus.IN_PROGRESS,
      completed: 0,
      total,
      message: libraryName,
    });
  }

  attachImportLibrary(libraryId: number): void {
    this.importState.update(task => task && { ...task, libraryId });
  }

  recordImportedBook(): void {
    this.importState.update(task => {
      if (task?.status !== MetadataBatchStatus.IN_PROGRESS) return task;
      const completed = task.completed + 1;
      return { ...task, completed, status: completed < task.total ? task.status : MetadataBatchStatus.COMPLETED };
    });
  }

  abortImport(): void {
    this.importState.update(task => (task?.completed ? task : null));
  }

  clearImport(): void {
    this.importState.set(null);
  }
}
