import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from '@openng/optimus-ui/api';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAuthServiceStub, createQueryClientHarness, flushQueryAsync } from '../../core/testing/query-testing';
import { getTranslocoModule } from '../../core/testing/transloco-testing';
import { UserService } from '../../features/settings/user-management/user.service';
import { MetadataBatchStatus, type MetadataBatchProgressNotification } from '../model/metadata-batch-progress.model';
import { ActivityService } from './activity.service';
import { AuthService } from './auth.service';

const progress = (status: MetadataBatchStatus): MetadataBatchProgressNotification => ({
  taskId: 'task-1', completed: 3, total: 10, message: "Processing 'Dune'", status,
});

function createActivity(user: { permissions: { canEditMetadata: boolean } } | null = null): ActivityService {
  TestBed.configureTestingModule({
    imports: [getTranslocoModule({ preloadLangs: true })],
    providers: [
      ...createQueryClientHarness().providers,
      MessageService,
      { provide: AuthService, useValue: createAuthServiceStub() },
      { provide: UserService, useValue: { currentUser: signal(user) } },
    ],
  });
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

    activity.handleMetadataProgress(progress(MetadataBatchStatus.ERROR));
    vi.advanceTimersByTime(4_000);

    expect(activity.tasks()).toMatchObject([{ status: 'ERROR' }]);
  });

  it('clears a stuck fetch when cancelling finds nothing running', async () => {
    const activity = createActivity();
    activity.handleMetadataProgress(progress(MetadataBatchStatus.IN_PROGRESS));

    activity.cancelFetch('task-1');
    await flushQueryAsync();
    TestBed.inject(HttpTestingController)
      .expectOne(({ method, url }) => method === 'DELETE' && url.endsWith('/api/v1/tasks/task-1/cancel'))
      .flush(null, { status: 404, statusText: 'Not Found' });
    await flushQueryAsync();

    expect(activity.tasks()).toEqual([]);
  });

  it('replaces a finished fetch with its saved review and dismisses both together', async () => {
    const activity = createActivity({ permissions: { canEditMetadata: true } });
    activity.handleMetadataProgress(progress(MetadataBatchStatus.COMPLETED));
    expect(activity.tasks()).toMatchObject([{ kind: 'fetch' }]);

    await flushQueryAsync();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(({ url }) => url.endsWith('/api/metadata/tasks/active')).flush([progress(MetadataBatchStatus.COMPLETED)]);
    await flushQueryAsync();

    expect(activity.tasks()).toMatchObject([{ kind: 'review', taskId: 'task-1' }]);

    activity.dismiss(activity.tasks()[0]);
    await flushQueryAsync();
    expect(activity.tasks()).toEqual([]);

    http.expectOne(({ method, url }) => method === 'DELETE' && url.endsWith('/api/metadata/tasks/task-1')).flush(null);
    await flushQueryAsync();
    http.expectOne(({ url }) => url.endsWith('/api/metadata/tasks/active')).flush([]);
    await flushQueryAsync();
    expect(activity.tasks()).toEqual([]);
  });

  it('shows an import once books arrive and completes it at the expected count', () => {
    const activity = createActivity();
    activity.startImport('Sci-Fi', 2);
    activity.attachImportLibrary(42);
    expect(activity.tasks()).toEqual([]);

    activity.recordImportedBook();
    expect(activity.tasks()).toMatchObject([{ status: 'IN_PROGRESS', completed: 1, total: 2, message: 'Sci-Fi' }]);
    activity.recordImportedBook();
    expect(activity.tasks()).toMatchObject([{ status: 'COMPLETED', libraryId: 42 }]);
  });

  it('drops an import whose library was never created but keeps one that is under way', () => {
    const activity = createActivity();
    activity.startImport('Sci-Fi', 600);
    activity.attachImportLibrary(42);
    activity.recordImportedBook();
    activity.abortImport();
    expect(activity.tasks()).toMatchObject([{ status: 'IN_PROGRESS', libraryId: 42 }]);

    activity.startImport('Horror', 600);
    activity.abortImport();
    activity.recordImportedBook();
    expect(activity.tasks()).toEqual([]);
  });
});
