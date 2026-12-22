import { HttpTestingController } from '@angular/common/http/testing';
import { inputBinding, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { MessageService } from '@openng/optimus-ui/api';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAuthServiceStub, createQueryClientHarness, flushQueryAsync } from '../../../core/testing/query-testing';
import { getTranslocoModule } from '../../../core/testing/transloco-testing';
import { UserService } from '../../../features/settings/user-management/user.service';
import { MetadataBatchStatus, type MetadataBatchProgressNotification } from '../../model/metadata-batch-progress.model';
import { ActivityService } from '../../service/activity.service';
import { AuthService } from '../../service/auth.service';
import { DialogLauncherService } from '../../services/dialog-launcher.service';
import { AppSidebarActivityComponent } from './app.sidebar-activity.component';

const task = (
  status: MetadataBatchStatus,
  overrides: Partial<MetadataBatchProgressNotification> = {},
): MetadataBatchProgressNotification => ({
  taskId: 'task-1', completed: 1, total: 10, message: "Processing 'Dune'", status, ...overrides,
});

function mountSidebarActivity(user: { permissions: { canEditMetadata: boolean } } | null = null) {
  TestBed.configureTestingModule({
    imports: [getTranslocoModule({ preloadLangs: true })],
    providers: [
      ...createQueryClientHarness().providers,
      provideRouter([{ path: 'library/:libraryId/books', children: [] }]),
      MessageService,
      { provide: AuthService, useValue: createAuthServiceStub() },
      { provide: UserService, useValue: { currentUser: signal(user) } },
      { provide: DialogLauncherService, useValue: {} },
    ],
  });
  TestBed.createComponent(AppSidebarActivityComponent, {
    bindings: [inputBinding('placement', () => 'footer')],
  });
  return {
    activity: TestBed.inject(ActivityService),
    http: TestBed.inject(HttpTestingController),
    button: (name: string) =>
      Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
        el => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
      ),
  };
}

describe(AppSidebarActivityComponent, () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('closes on Escape and stays closed when a new task arrives after auto-clear', () => {
    vi.useFakeTimers();
    const { activity, button } = mountSidebarActivity();
    activity.handleMetadataProgress(task(MetadataBatchStatus.COMPLETED, { completed: 10 }));
    TestBed.tick();

    button('Activity: Metadata fetched')?.click();
    TestBed.tick();
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
    TestBed.tick();
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    button('Activity: Metadata fetched')?.click();
    TestBed.tick();
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
    vi.advanceTimersByTime(4_000);
    TestBed.tick();
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    activity.handleMetadataProgress(task(MetadataBatchStatus.IN_PROGRESS, { taskId: 'task-2' }));
    TestBed.tick();
    expect(button('Activity: Fetching metadata 10%')).toBeTruthy();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('clears a stuck fetch when cancelling finds nothing running', async () => {
    const { activity, http, button } = mountSidebarActivity();
    activity.handleMetadataProgress(task(MetadataBatchStatus.IN_PROGRESS));
    await flushQueryAsync();

    button('Activity: Fetching metadata 10%')?.click();
    await flushQueryAsync();
    button('Cancel')?.click();
    await flushQueryAsync();

    http.expectOne(({ method, url }) => method === 'DELETE' && url.endsWith('/api/v1/tasks/task-1/cancel'))
      .flush(null, { status: 404, statusText: 'Not Found' });
    await flushQueryAsync();

    expect(activity.fetch()).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('replaces a finished fetch with its saved review, shows pending count, and discards both', async () => {
    const { activity, http, button } = mountSidebarActivity({ permissions: { canEditMetadata: true } });
    activity.handleMetadataProgress(task(MetadataBatchStatus.COMPLETED, { completed: 3, total: 15 }));
    await flushQueryAsync();
    http.expectOne(({ url }) => url.endsWith('/api/metadata/tasks/active')).flush([task(MetadataBatchStatus.COMPLETED, { completed: 3, total: 15 })]);
    await flushQueryAsync();

    button('Activity: Metadata ready to review')?.click();
    await flushQueryAsync();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('12 book(s) to review');

    button('Discard')?.click();
    await flushQueryAsync();
    expect(button('Activity: Metadata ready to review')).toBeUndefined();
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    http.expectOne(({ method, url }) => method === 'DELETE' && url.endsWith('/api/metadata/tasks/task-1')).flush(null);
    await flushQueryAsync();
    http.expectOne(({ url }) => url.endsWith('/api/metadata/tasks/active')).flush([]);
    await flushQueryAsync();
    expect(activity.fetch()).toBeNull();
    expect(button('Activity: Metadata ready to review')).toBeUndefined();
  });

  it('shows a failed saved review as a failure with its message', async () => {
    const { http, button } = mountSidebarActivity({ permissions: { canEditMetadata: true } });
    await flushQueryAsync();
    http.expectOne(({ url }) => url.endsWith('/api/metadata/tasks/active')).flush([
      task(MetadataBatchStatus.ERROR, { completed: 2, total: 10, message: 'Metadata fetch failed, processed 2 of 10 books.' }),
    ]);
    await flushQueryAsync();

    const trigger = button('Activity: Metadata fetch failed');
    expect(trigger?.getAttribute('data-status')).toBe('ERROR');
    trigger?.click();
    await flushQueryAsync();
    const dialogText = document.querySelector('[role="dialog"]')?.textContent ?? '';
    expect(dialogText).toContain('Metadata fetch failed, processed 2 of 10 books.');
    expect(dialogText).not.toContain('book(s) to review');
  });

  it('hides Open library until libraryId is attached and clears when its library is already open', async () => {
    const { activity, button } = mountSidebarActivity();
    await TestBed.inject(Router).navigateByUrl('/library/42/books');
    activity.startImport('Sci-Fi', 1);
    activity.recordImportedBook();
    await flushQueryAsync();

    button('Activity: Library imported')?.click();
    await flushQueryAsync();
    expect(button('Open library')).toBeUndefined();

    activity.attachImportLibrary(42);
    await flushQueryAsync();
    button('Open library')?.click();
    await flushQueryAsync();

    expect(activity.libraryImport()).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/library/42/books');
  });
});
