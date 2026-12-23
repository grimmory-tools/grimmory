import {HttpTestingController} from '@angular/common/http/testing';
import {CUSTOM_ELEMENTS_SCHEMA, signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {MessageService} from '@openng/optimus-ui/api';
import {describe, expect, it} from 'vitest';

import {API_CONFIG} from '../../../core/config/api-config';
import {createQueryClientHarness, flushQueryAsync, observeActiveQuery} from '../../../core/testing/query-testing';
import {getTranslocoModule} from '../../../core/testing/transloco-testing';
import {AppSettingsService} from '../../../shared/service/app-settings.service';
import {bookQueryKeys} from '../../book/data/book-query-keys';
import {LibraryService} from '../../book/service/library.service';
import {MetadataAdvancedFetchOptionsComponent} from '../../metadata/component/metadata-options-dialog/metadata-advanced-fetch-options/metadata-advanced-fetch-options.component';
import {LibraryMetadataSettingsComponent} from './library-metadata-settings.component';

describe('LibraryMetadataSettingsComponent sidecars', () => {
  it('imports only the selected library and refreshes active book data', async () => {
    const {providers, queryClient} = createQueryClientHarness();
    const libraries = signal([{id: 3, name: 'Books'}, {id: 7, name: 'Audiobooks'}]);
    TestBed.configureTestingModule({
      imports: [getTranslocoModule()],
      providers: [
        ...providers,
        MessageService,
        {provide: LibraryService, useValue: {libraries}},
        {provide: AppSettingsService, useValue: {appSettings: signal(null)}},
      ],
    }).overrideComponent(LibraryMetadataSettingsComponent, {
      remove: {imports: [MetadataAdvancedFetchOptionsComponent]},
      add: {schemas: [CUSTOM_ELEMENTS_SCHEMA]},
    });
    const http = TestBed.inject(HttpTestingController);
    const book = observeActiveQuery(queryClient, bookQueryKeys.detail(42, true), {id: 42});
    TestBed.createComponent(LibraryMetadataSettingsComponent);
    await flushQueryAsync();

    const [booksImport, audiobooksImport] = Array.from(document.querySelectorAll('button'))
      .filter(button => button.textContent.trim() === 'Import Sidecar');
    audiobooksImport.click();
    await flushQueryAsync();

    const pending = http.expectOne({method: 'POST', url: `${API_CONFIG.BASE_URL}/api/v1/libraries/7/sidecar/import-all`});
    expect(pending.request.body).toEqual({});
    expect(audiobooksImport.querySelector('.p-button-loading-icon')).not.toBeNull();
    expect(booksImport.disabled).toBe(false);
    expect(book.fetchCount()).toBe(0);

    pending.flush({imported: 2});
    await flushQueryAsync();
    expect(book.fetchCount()).toBe(1);
    book.finish();
    await flushQueryAsync();
    expect(audiobooksImport.disabled).toBe(false);
    http.verify();
  });
});

// NOTE(frontend-seam): Real coverage here needs seams around app-settings signal hydration,
// library-sync service interactions, and the nested preference shell so save/reset behavior can
// be asserted without mounting the full settings runtime.
describe.skip('LibraryMetadataSettingsComponent', () => {
  it('needs settings seams to verify sidecar preference synchronization and reset behavior', () => {
    // TODO(seam): Cover the effect-driven settings bootstrap once app settings and sync updates are exposed through deterministic test doubles.
  });

  it('needs child-shell seams to verify save-state propagation across nested metadata preference panels', () => {
    // TODO(seam): Cover panel composition and persistence actions after the settings shell is isolated from the live query-backed view model.
  });
});
