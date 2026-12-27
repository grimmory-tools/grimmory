import {HttpTestingController} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {QueryClient} from '@tanstack/angular-query';

import {API_CONFIG} from '../../../../core/config/api-config';
import {AuthService} from '../../../../shared/service/auth.service';
import {bookQueryKeys} from '../../../book/data/book-query-keys';
import type {BookDetail} from '../../../book/data/book-response.models';
import {FetchedMetadataProposalStatus, FetchedProposal} from '../../../book/service/metadata-task';
import {BookMetadata} from '../../../book/model/book.model';
import {metadataSourceQueryKeys} from '../../sources/metadata-source-query-keys';
import {createAuthServiceStub, createQueryClientHarness, flushQueryAsync} from '../../../../core/testing/query-testing';
import {MetadataPickerComponent} from '../book-metadata-center/metadata-picker/metadata-picker.component';
import {MetadataReviewDialogComponent} from './metadata-review-dialog-component';

describe('MetadataReviewDialogComponent', () => {
  const close = vi.fn();
  const taskUrl = `${API_CONFIG.BASE_URL}/api/metadata/tasks/task-1`;
  const acceptUrl = `${taskUrl}/proposals/5/status?status=ACCEPTED`;

  beforeEach(() => {
    close.mockClear();
  });

  function createProposal(overrides: Partial<FetchedProposal>): FetchedProposal {
    return {
      proposalId: 1,
      taskId: 'task-1',
      bookId: 11,
      fetchedAt: '2026-03-26T00:00:00Z',
      reviewedAt: null,
      reviewerUserId: null,
      status: FetchedMetadataProposalStatus.FETCHED,
      metadataJson: {} as BookMetadata,
      ...overrides,
    };
  }

  function createPickerStub() {
    return {
      onSave: vi.fn(),
      lockAll: vi.fn(),
      unlockAll: vi.fn(),
    } as unknown as MetadataPickerComponent;
  }

  function createComponent(taskId: string | undefined) {
    TestBed.configureTestingModule({
      providers: [
        ...createQueryClientHarness().providers,
        {provide: DynamicDialogConfig, useValue: {data: taskId ? {taskId} : {}}},
        {provide: DynamicDialogRef, useValue: {close}},
        {provide: AuthService, useValue: createAuthServiceStub()},
      ]
    });

    return TestBed.runInInjectionContext(() => new MetadataReviewDialogComponent());
  }

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('closes immediately when the dialog does not receive a task id', () => {
    const component = createComponent(undefined);

    component.ngOnInit();

    expect(close).toHaveBeenCalledOnce();
  });

  it('loads proposals for the requested task and exposes the current book', async () => {
    const component = createComponent('task-1');
    const book: BookDetail = {id: 11, libraryId: 1, libraryName: 'Library'};
    TestBed.inject(QueryClient).setQueryData(bookQueryKeys.detail(11, true), book);
    component.ngOnInit();
    TestBed.inject(HttpTestingController).expectOne(taskUrl).flush({task: {proposals: [createProposal({proposalId: 5})]}});
    await flushQueryAsync();

    expect(component.currentProposal).toEqual(createProposal({proposalId: 5}));
    expect(component.currentBook()).toEqual(book);
    expect(component.loading()).toBe(false);
  });

  it('skips a missing book and displays the next proposal', async () => {
    const component = createComponent('task-1');
    TestBed.inject(QueryClient).setQueryData<BookDetail>(bookQueryKeys.detail(12, true), {id: 12, libraryId: 1, libraryName: 'Library'});

    component.ngOnInit();
    TestBed.inject(HttpTestingController).expectOne(taskUrl).flush({
      task: {proposals: [createProposal({bookId: 11}), createProposal({proposalId: 2, bookId: 12})]},
    });
    await flushQueryAsync();
    TestBed.inject(HttpTestingController).expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/11?withDescription=true`)
      .flush(null, {status: 404, statusText: 'Not Found'});
    await flushQueryAsync();

    expect(component.currentBook()?.id).toBe(12);
    expect(component.currentProposal?.proposalId).toBe(2);
  });

  it('closes when loading the task proposals fails', () => {
    const component = createComponent('task-1');
    component.ngOnInit();
    TestBed.inject(HttpTestingController).expectOne(taskUrl).flush(null, {status: 500, statusText: 'Error'});

    expect(close).toHaveBeenCalledOnce();
  });

  it('saves, accepts, and deletes the task on the last proposal', async () => {
    const component = createComponent('task-1');
    component.proposals.set([createProposal({proposalId: 5})]);
    component.pickerComponent = createPickerStub();
    const http = TestBed.inject(HttpTestingController);
    const queryClient = TestBed.inject(QueryClient);
    queryClient.setQueryData(bookQueryKeys.detail(11, true), {id: 11});
    queryClient.setQueryData(metadataSourceQueryKeys.activeReviewTasks(), []);

    const saving = component.onSave();
    await flushQueryAsync();
    expect(component.pickerComponent.onSave).toHaveBeenCalledOnce();
    http.expectOne({method: 'POST', url: acceptUrl}).flush(null);
    await flushQueryAsync();
    http.expectOne({method: 'DELETE', url: taskUrl}).flush(null);
    await saving;
    expect(queryClient.getQueryState(metadataSourceQueryKeys.activeReviewTasks())?.isInvalidated).toBe(true);
  });

  it('keeps the task when accepting a non-last proposal even if the user advances', async () => {
    const component = createComponent('task-1');
    component.proposals.set([createProposal({proposalId: 5}), createProposal({proposalId: 6})]);
    component.pickerComponent = createPickerStub();
    const http = TestBed.inject(HttpTestingController);
    const queryClient = TestBed.inject(QueryClient);
    queryClient.setQueryData(bookQueryKeys.detail(11, true), {id: 11});
    queryClient.setQueryData(metadataSourceQueryKeys.activeReviewTasks(), []);

    const saving = component.onSave();
    await flushQueryAsync();
    component.onNext();
    expect(component.currentIndex()).toBe(1);
    http.expectOne({method: 'POST', url: acceptUrl}).flush(null);
    await flushQueryAsync();

    http.expectNone(taskUrl);
    await saving;
    expect(queryClient.getQueryState(metadataSourceQueryKeys.activeReviewTasks())?.isInvalidated).toBe(true);
  });

  it('does nothing when save is triggered without an active proposal', async () => {
    const component = createComponent('task-1');
    component.pickerComponent = createPickerStub();

    await component.onSave();

    expect(component.pickerComponent.onSave).not.toHaveBeenCalled();
  });

  it('advances between proposals and closes when moving past the last one', () => {
    const component = createComponent('task-1');
    component.proposals.set([
      createProposal({proposalId: 1, bookId: 11}),
      createProposal({proposalId: 2, bookId: 12}),
    ]);

    component.onNext();
    expect(component.currentProposal).toEqual(createProposal({proposalId: 2, bookId: 12}));

    component.onNext();
    expect(close).toHaveBeenCalledOnce();
  });

  it('delegates lock and unlock actions to the picker component', () => {
    const component = createComponent('task-1');
    component.pickerComponent = createPickerStub();

    component.lockAllMetadata();
    component.unlockAllMetadata();

    expect(component.pickerComponent.lockAll).toHaveBeenCalledOnce();
    expect(component.pickerComponent.unlockAll).toHaveBeenCalledOnce();
  });
});
