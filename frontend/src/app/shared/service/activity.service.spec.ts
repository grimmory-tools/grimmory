import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MetadataBatchStatus, type MetadataBatchProgressNotification } from '../model/metadata-batch-progress.model';
import { ActivityService } from './activity.service';

const progress = (status: MetadataBatchStatus): MetadataBatchProgressNotification => ({
  taskId: 'task-1', completed: 3, total: 10, message: "Processing 'Dune'", status,
});

function createActivity(): ActivityService {
  return TestBed.inject(ActivityService);
}

describe(ActivityService, () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('keeps a failed fetch instead of clearing it like a finished one', () => {
    vi.useFakeTimers();
    const activity = createActivity();

    activity.handleMetadataProgress(progress(MetadataBatchStatus.COMPLETED));
    vi.advanceTimersByTime(4_000);
    expect(activity.fetch()).toBeNull();

    activity.handleMetadataProgress(progress(MetadataBatchStatus.ERROR));
    vi.advanceTimersByTime(4_000);
    expect(activity.fetch()).toMatchObject({ status: 'ERROR' });
  });

  it('shows an import once books arrive and completes it at the expected count', () => {
    const activity = createActivity();
    activity.startImport('Sci-Fi', 2);
    activity.attachImportLibrary(42);
    expect(activity.libraryImport()).toBeNull();

    activity.recordImportedBook();
    expect(activity.libraryImport()).toMatchObject({ status: 'IN_PROGRESS', completed: 1, total: 2, message: 'Sci-Fi' });
    activity.recordImportedBook();
    expect(activity.libraryImport()).toMatchObject({ status: 'COMPLETED', libraryId: 42 });
  });

  it('drops an import before any book arrives but keeps one that already has progress', () => {
    const activity = createActivity();
    activity.startImport('Sci-Fi', 600);
    activity.recordImportedBook();
    activity.abortImport();
    expect(activity.libraryImport()).toMatchObject({ status: 'IN_PROGRESS', completed: 1 });

    activity.startImport('Horror', 600);
    activity.abortImport();
    activity.recordImportedBook();
    expect(activity.libraryImport()).toBeNull();
  });
});
