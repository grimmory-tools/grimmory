import {HttpTestingController} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {of, throwError} from 'rxjs';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {QueryClient} from '@tanstack/angular-query';

import {API_CONFIG} from '../../../../core/config/api-config';
import {AuthService} from '../../../../shared/service/auth.service';
import {bookQueryKeys} from '../../../book/data/book-query-keys';
import type {BookDetail} from '../../../book/data/book-response.models';
import {FetchedMetadataProposalStatus, FetchedProposal, MetadataTaskService} from '../../../book/service/metadata-task';
import {BookMetadata} from '../../../book/model/book.model';
import {metadataSourceQueryKeys} from '../../sources/metadata-source-query-keys';
import {createAuthServiceStub, createQueryClientHarness, flushQueryAsync} from '../../../../core/testing/query-testing';
import {MetadataPickerComponent} from '../book-metadata-center/metadata-picker/metadata-picker.component';
import {MetadataReviewDialogComponent} from './metadata-review-dialog-component';

describe('MetadataReviewDialogComponent', () => {
  const close = vi.fn();
  const getTaskWithProposals = vi.fn();
  const updateProposalStatus = vi.fn(() => of(void 0));
  const deleteTask = vi.fn(() => of(void 0));

  beforeEach(() => {
    close.mockClear();
    getTaskWithProposals.mockReset();
    updateProposalStatus.mockClear();
    deleteTask.mockClear();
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
        {provide: MetadataTaskService, useValue: {getTaskWithProposals, updateProposalStatus, deleteTask}},
        {provide: AuthService, useValue: createAuthServiceStub()},
      ]
    });

    return TestBed.runInInjectionContext(() => new MetadataReviewDialogComponent());
  }

  it('closes immediately when the dialog does not receive a task id', () => {
    const component = createComponent(undefined);

    component.ngOnInit();

    expect(close).toHaveBeenCalledOnce();
  });

  it('loads proposals for the requested task and exposes the current book', async () => {
    getTaskWithProposals.mockReturnValue(of({
      proposals: [
        createProposal({proposalId: 5}),
      ],
    }));

    const component = createComponent('task-1');
    const book: BookDetail = {id: 11, libraryId: 1, libraryName: 'Library'};
    TestBed.inject(QueryClient).setQueryData(bookQueryKeys.detail(11, true), book);
    component.ngOnInit();
    await flushQueryAsync();

    expect(getTaskWithProposals).toHaveBeenCalledWith('task-1');
    expect(component.currentProposal).toEqual(createProposal({proposalId: 5}));
    expect(component.currentBook()).toEqual(book);
    expect(component.loading()).toBe(false);
  });

  it('skips a missing book and displays the next proposal', async () => {
    getTaskWithProposals.mockReturnValue(of({
      proposals: [createProposal({bookId: 11}), createProposal({proposalId: 2, bookId: 12})],
    }));
    const component = createComponent('task-1');
    TestBed.inject(QueryClient).setQueryData<BookDetail>(bookQueryKeys.detail(12, true), {id: 12, libraryId: 1, libraryName: 'Library'});

    component.ngOnInit();
    await flushQueryAsync();
    TestBed.inject(HttpTestingController).expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/11?withDescription=true`)
      .flush(null, {status: 404, statusText: 'Not Found'});
    await flushQueryAsync();

    expect(component.currentBook()?.id).toBe(12);
    expect(component.currentProposal?.proposalId).toBe(2);
  });

  it('closes when loading the task proposals fails', () => {
    getTaskWithProposals.mockReturnValue(throwError(() => new Error('failed')));

    const component = createComponent('task-1');
    component.ngOnInit();

    expect(close).toHaveBeenCalledOnce();
  });

  it('saves the current proposal and refreshes active reviews when saving the last proposal', () => {
    getTaskWithProposals.mockReturnValue(of({proposals: []}));

    const component = createComponent('task-1');
    component.proposals.set([createProposal({proposalId: 5})]);
    component.pickerComponent = createPickerStub();
    const queryClient = TestBed.inject(QueryClient);
    queryClient.setQueryData(metadataSourceQueryKeys.activeReviewTasks(), []);

    component.onSave();

    expect(component.pickerComponent.onSave).toHaveBeenCalledOnce();
    expect(updateProposalStatus).toHaveBeenCalledWith('task-1', 5, 'ACCEPTED');
    expect(deleteTask).toHaveBeenCalledWith('task-1');
    expect(queryClient.getQueryState(metadataSourceQueryKeys.activeReviewTasks())?.isInvalidated).toBe(true);
  });

  it('refreshes active reviews without deleting a review that has proposals left', () => {
    const component = createComponent('task-1');
    component.proposals.set([createProposal({proposalId: 5}), createProposal({proposalId: 6})]);
    component.pickerComponent = createPickerStub();
    const queryClient = TestBed.inject(QueryClient);
    queryClient.setQueryData(metadataSourceQueryKeys.activeReviewTasks(), []);

    component.onSave();

    expect(deleteTask).not.toHaveBeenCalled();
    expect(queryClient.getQueryState(metadataSourceQueryKeys.activeReviewTasks())?.isInvalidated).toBe(true);
  });

  it('does nothing when save is triggered without an active proposal', () => {
    getTaskWithProposals.mockReturnValue(of({proposals: []}));

    const component = createComponent('task-1');
    component.pickerComponent = createPickerStub();

    component.onSave();

    expect(component.pickerComponent.onSave).not.toHaveBeenCalled();
    expect(updateProposalStatus).not.toHaveBeenCalled();
    expect(deleteTask).not.toHaveBeenCalled();
  });

  it('advances between proposals and closes when moving past the last one', () => {
    getTaskWithProposals.mockReturnValue(of({proposals: []}));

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
