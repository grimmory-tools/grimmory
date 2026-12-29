import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {TranslocoService} from '@jsverse/transloco';
import {provideTanStackQuery, queryOptions, QueryClient} from '@tanstack/angular-query';
import {of} from 'rxjs';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {API_CONFIG} from '../../../../../../../../core/config/api-config';
import {flushQueryAsync} from '../../../../../../../../core/testing/query-testing';
import type {BookDetail} from '../../../../../../../book/data/book-response.models';
import {bookQueryKeys} from '../../../../../../../book/data/book-query-keys';
import {bookDetailQueryKey} from '../../../../../../../book/service/book-query-keys';
import {SidecarMetadata, SidecarSyncStatus} from '../../../../../../sources/sidecar.models';
import {metadataSourceQueryKeys} from '../../../../../../sources/metadata-source-query-keys';
import {MetadataSourceQueryService} from '../../../../../../sources/metadata-source-query.service';
import {BookSidecarComponent} from './book-sidecar.component';

describe('BookSidecarComponent', () => {
  let status: SidecarSyncStatus;
  let statusError: Error | null;
  let contentError: Error | null;
  let content: SidecarMetadata;
  let queryClient: QueryClient;
  let fixture: ComponentFixture<BookSidecarComponent>;
  const contentQuery = vi.fn(async () => {
    if (contentError) throw contentError;
    return content;
  });
  const sidecarStatus = vi.fn((bookId: number) => queryOptions({
    queryKey: metadataSourceQueryKeys.sidecarStatus(bookId),
    queryFn: async () => {
      if (statusError) throw statusError;
      return {status};
    },
    retry: false,
  }));
  const sidecar = vi.fn((bookId: number) => queryOptions({
    queryKey: metadataSourceQueryKeys.sidecar(bookId),
    queryFn: contentQuery,
    retry: false,
  }));
  const translate = vi.fn((key: string) => `translated:${key}`);

  const book = (id: number): BookDetail => ({id, libraryId: 1, libraryName: 'Library'});

  beforeEach(() => {
    status = 'IN_SYNC';
    statusError = null;
    contentError = null;
    content = {
      version: '1',
      generatedAt: '2026-03-26T00:00:00Z',
      generatedBy: 'test',
      metadata: {title: 'Example'},
      cover: {source: 'embedded', path: '/covers/example.jpg'},
    };
    sidecarStatus.mockClear();
    sidecar.mockClear();
    contentQuery.mockClear();
    queryClient = new QueryClient();

    TestBed.configureTestingModule({
      providers: [
        provideTanStackQuery(() => queryClient),
        provideHttpClient(),
        provideHttpClientTesting(),
        {provide: MetadataSourceQueryService, useValue: {sidecarStatus, sidecar}},
        {
          provide: TranslocoService,
          useValue: {
            config: {reRenderOnLangChange: false},
            langChanges$: of('en'),
            getActiveLang: () => 'en',
            selectTranslate: (key: string) => of(translate(key)),
            _loadDependencies: () => of(undefined),
            translate,
          },
        },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const tagText = () => host().querySelector('p-tag')?.textContent.trim();
  const alertText = () => host().querySelector('[role="alert"]')?.textContent;
  const contents = () => host().querySelector('details pre')?.textContent;
  const button = (label: string) => Array.from(host().querySelectorAll('button'))
    .find(element => element.textContent.includes(label));

  async function createComponent(bookId = 7): Promise<void> {
    fixture = TestBed.createComponent(BookSidecarComponent);
    fixture.componentRef.setInput('bookId', bookId);
    await fixture.whenStable();
    await queryClient.fetchQuery(sidecarStatus(bookId)).catch(() => undefined);
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 0));
    await fixture.whenStable();
    if (status !== 'MISSING' && status !== 'NOT_APPLICABLE' && statusError === null) {
      await queryClient.fetchQuery(sidecar(bookId)).catch(() => undefined);
      await fixture.whenStable();
      await new Promise(resolve => setTimeout(resolve, 0));
      await fixture.whenStable();
    }
  }

  it('shows the sidecar status and contents', async () => {
    await createComponent();

    expect(tagText()).toBe('translated:metadata.sidecar.syncStatusInSync');
    expect(contents()).toContain('"title": "Example"');
  });

  it('skips sidecar content for missing and not-applicable statuses', async () => {
    status = 'MISSING';
    await createComponent(3);
    expect(tagText()).toBe('translated:metadata.sidecar.syncStatusMissing');
    expect(contents()).toBeUndefined();
    expect(contentQuery).not.toHaveBeenCalled();

    status = 'NOT_APPLICABLE';
    await createComponent(4);
    expect(tagText()).toBe('translated:metadata.sidecar.syncStatusNA');
    expect(contents()).toBeUndefined();
    expect(contentQuery).not.toHaveBeenCalled();
  });

  it('maps every status to its severity and label', async () => {
    const cases: [SidecarSyncStatus, string, string][] = [
      ['IN_SYNC', 'success', 'translated:metadata.sidecar.syncStatusInSync'],
      ['OUTDATED', 'warn', 'translated:metadata.sidecar.syncStatusOutdated'],
      ['CONFLICT', 'danger', 'translated:metadata.sidecar.syncStatusConflict'],
      ['MISSING', 'secondary', 'translated:metadata.sidecar.syncStatusMissing'],
      ['NOT_APPLICABLE', 'info', 'translated:metadata.sidecar.syncStatusNA'],
    ];

    for (const [index, [nextStatus, severity, label]] of cases.entries()) {
      status = nextStatus;
      await createComponent(index + 20);
      expect(host().querySelector(`.p-tag-${severity}`)).not.toBeNull();
      expect(tagText()).toBe(label);
    }
  });

  it('shows a status read failure and retries it without claiming the sidecar is inapplicable', async () => {
    statusError = new Error('Status unavailable');
    await createComponent();

    expect(tagText()).toBeUndefined();
    expect(contentQuery).not.toHaveBeenCalled();
    expect(alertText()).toContain('metadata.sidecar.readFailed');

    statusError = null;
    button('common.retry')?.click();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(contents()).toContain('"title": "Example"');
    });
    expect(tagText()).toBe('translated:metadata.sidecar.syncStatusInSync');
    expect(alertText()).toBeUndefined();
  });

  it('shows a content read failure separately from missing sidecar data', async () => {
    contentError = new Error('Content unavailable');
    await createComponent();

    expect(alertText()).toContain('metadata.sidecar.readFailed');
    expect(contents()).toBeUndefined();
  });

  it('exports the book sidecar and refreshes its status', async () => {
    status = 'OUTDATED';
    await createComponent(12);

    button('metadata.sidecar.exportBtn')?.click();
    await flushQueryAsync();
    status = 'IN_SYNC';
    TestBed.inject(HttpTestingController)
      .expectOne({method: 'POST', url: `${API_CONFIG.BASE_URL}/api/v1/books/12/sidecar/export`}).flush(null);
    await flushQueryAsync();
    await fixture.whenStable();

    expect(tagText()).toBe('translated:metadata.sidecar.syncStatusInSync');
  });

  it('imports the book sidecar and refreshes its status and the book', async () => {
    status = 'CONFLICT';
    await createComponent(12);
    queryClient.setQueryData(bookDetailQueryKey(12, true), book(12));
    queryClient.setQueryData(bookQueryKeys.detail(12, true), book(12));

    button('metadata.sidecar.importBtn')?.click();
    await flushQueryAsync();
    status = 'IN_SYNC';
    TestBed.inject(HttpTestingController)
      .expectOne({method: 'POST', url: `${API_CONFIG.BASE_URL}/api/v1/books/12/sidecar/import`}).flush(null);
    await flushQueryAsync();
    await fixture.whenStable();

    expect(tagText()).toBe('translated:metadata.sidecar.syncStatusInSync');
    expect(queryClient.getQueryState(bookDetailQueryKey(12, true))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(bookQueryKeys.detail(12, true))?.isInvalidated).toBe(true);
  });
});
