import {HttpTestingController} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {injectMutation, QueryClient} from '@tanstack/angular-query';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {API_CONFIG} from '../../../core/config/api-config';
import {createQueryClientHarness, flushQueryAsync, flushSignalAndQueryEffects} from '../../../core/testing/query-testing';
import {
  MetadataBatchProgressNotification,
  MetadataBatchStatus,
} from '../../../shared/model/metadata-batch-progress.model';
import {authorQueryKeys} from '../../author/data/author-query-keys';
import {bookQueryKeys} from '../../book/data/book-query-keys';
import {metadataSourceQueryKeys} from './metadata-source-query-keys';
import {MetadataSourceCommandService} from './metadata-source-command.service';

function batchProgress(status: MetadataBatchStatus): MetadataBatchProgressNotification {
  return {
    taskId: 'metadata-task-1',
    completed: 1,
    total: 1,
    message: 'Refreshing metadata',
    status,
    review: false,
  };
}

describe('MetadataSourceCommandService batch reconciliation', () => {
  let service: MetadataSourceCommandService;
  let queryClient: QueryClient;

  beforeEach(() => {
    const harness = createQueryClientHarness();
    queryClient = harness.queryClient;
    TestBed.configureTestingModule({
      providers: [...harness.providers, MetadataSourceCommandService],
    });
    service = TestBed.inject(MetadataSourceCommandService);
    flushSignalAndQueryEffects();
  });

  afterEach(() => {
    vi.useRealTimers();
    queryClient.clear();
  });

  it('reconciles book, sidecar, review task and author queries when a batch completes', () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    service.handleBatchProgress(batchProgress(MetadataBatchStatus.COMPLETED));

    expect(invalidate).toHaveBeenCalledWith({queryKey: bookQueryKeys.all()});
    expect(invalidate).toHaveBeenCalledWith({queryKey: metadataSourceQueryKeys.sidecars()});
    expect(invalidate).toHaveBeenCalledWith({queryKey: metadataSourceQueryKeys.reviewTaskQueries()});
    expect(invalidate).toHaveBeenCalledWith({queryKey: authorQueryKeys.collections()});
  });

  it('treats an error followed by silence as the end of the batch', () => {
    vi.useFakeTimers();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    service.handleBatchProgress(batchProgress(MetadataBatchStatus.ERROR));
    vi.advanceTimersByTime(4999);
    expect(invalidate).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(invalidate).toHaveBeenCalledWith({queryKey: bookQueryKeys.all()});
  });

  it('folds per-book errors into one end-of-batch reconciliation', () => {
    vi.useFakeTimers();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    service.handleBatchProgress(batchProgress(MetadataBatchStatus.ERROR));
    service.handleBatchProgress(batchProgress(MetadataBatchStatus.IN_PROGRESS));
    vi.advanceTimersByTime(10_000);
    expect(invalidate).not.toHaveBeenCalled();

    service.handleBatchProgress(batchProgress(MetadataBatchStatus.COMPLETED));
    expect(invalidate).toHaveBeenCalledTimes(7);
  });
});

describe('MetadataSourceCommandService library sidecars', () => {
  let queryClient: QueryClient;
  let http: HttpTestingController;

  beforeEach(() => {
    const harness = createQueryClientHarness();
    queryClient = harness.queryClient;
    TestBed.configureTestingModule({providers: harness.providers});
    http = TestBed.inject(HttpTestingController);
    queryClient.setQueryData(metadataSourceQueryKeys.sidecarStatus(42), {status: 'OUTDATED'});
    queryClient.setQueryData(bookQueryKeys.detail(42, true), {id: 42});
  });

  afterEach(() => {
    http.verify();
    queryClient.clear();
  });

  it('bulk exports sidecars for a library and refreshes only the sidecars', async () => {
    const mutation = TestBed.runInInjectionContext(() =>
      injectMutation(() => TestBed.inject(MetadataSourceCommandService).exportLibrarySidecars()));

    const result = mutation.mutateAsync({libraryId: 7});
    await flushQueryAsync();
    http.expectOne({method: 'POST', url: `${API_CONFIG.BASE_URL}/api/v1/libraries/7/sidecar/export-all`})
      .flush({message: 'exported', exported: 3});

    expect(await result).toEqual({message: 'exported', exported: 3});
    expect(queryClient.getQueryState(metadataSourceQueryKeys.sidecarStatus(42))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(bookQueryKeys.detail(42, true))?.isInvalidated).toBe(false);
  });

  it('bulk imports sidecars for a library and refreshes the sidecars and books', async () => {
    const mutation = TestBed.runInInjectionContext(() =>
      injectMutation(() => TestBed.inject(MetadataSourceCommandService).importLibrarySidecars()));

    const result = mutation.mutateAsync({libraryId: 7});
    await flushQueryAsync();
    http.expectOne({method: 'POST', url: `${API_CONFIG.BASE_URL}/api/v1/libraries/7/sidecar/import-all`})
      .flush({message: 'imported', imported: 2});

    expect(await result).toEqual({message: 'imported', imported: 2});
    expect(queryClient.getQueryState(metadataSourceQueryKeys.sidecarStatus(42))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(bookQueryKeys.detail(42, true))?.isInvalidated).toBe(true);
  });
});
