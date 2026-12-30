import {HttpTestingController} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {type Confirmation, ConfirmationService} from '@openng/optimus-ui/api';
import {describe, expect, it, vi} from 'vitest';

import {API_CONFIG} from '../../../core/config/api-config';
import {createQueryClientHarness, flushQueryAsync} from '../../../core/testing/query-testing';
import {getTranslocoModule} from '../../../core/testing/transloco-testing';
import {createFile} from '../../metadata/component/book-metadata-center/metadata-viewer/metadata-viewer.testing';
import {BOOKS_QUERY_KEY} from '../service/book-query-keys';
import {injectBookFileDeletion} from './book-file-deletion';

describe('book file deletion', () => {
  it('asks before deleting the file', async () => {
    const {providers, queryClient} = createQueryClientHarness();
    const questions: Confirmation[] = [];
    TestBed.configureTestingModule({
      imports: [getTranslocoModule({preloadLangs: true})],
      providers: [
        ...providers,
        {provide: ConfirmationService, useValue: {confirm: (question: Confirmation) => questions.push(question)}},
      ],
    });
    const deleteFile = TestBed.runInInjectionContext(injectBookFileDeletion);

    deleteFile(createFile(2, {bookId: 21, fileName: 'art.pdf'}));
    expect(questions.map(question => question.message)).toEqual(['Delete "art.pdf"?']);

    queryClient.setQueryData(BOOKS_QUERY_KEY, []);
    questions[0].accept?.();
    await flushQueryAsync(1);
    TestBed.inject(HttpTestingController)
      .expectOne({method: 'DELETE', url: `${API_CONFIG.BASE_URL}/api/v1/books/21/files/2`}).flush(null);
    await vi.waitFor(() => expect(queryClient.getQueryState(BOOKS_QUERY_KEY)?.isInvalidated).toBe(true));
  });
});
