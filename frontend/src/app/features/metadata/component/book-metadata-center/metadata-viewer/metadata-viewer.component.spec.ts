import {HttpTestingController} from '@angular/common/http/testing';
import {CUSTOM_ELEMENTS_SCHEMA, inputBinding, signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {describe, expect, it, vi} from 'vitest';

import {API_CONFIG} from '../../../../../core/config/api-config';
import {createQueryClientHarness, flushQueryAsync} from '../../../../../core/testing/query-testing';
import {getTranslocoModule} from '../../../../../core/testing/transloco-testing';
import {formatMediumDate} from '../../../../../shared/util/date-format';
import {type BookDetail} from '../../../../book/data/book-response.models';
import {UserService} from '../../../../settings/user-management/user.service';
import {BookActionsComponent} from './book-actions/book-actions.component';
import {MetadataTabsComponent} from './metadata-tabs/metadata-tabs.component';
import {MetadataViewerComponent} from './metadata-viewer.component';
import {createBook, createFile} from './metadata-viewer.testing';

async function mountMetadataViewer(initialBook: BookDetail) {
  const book = signal(initialBook);
  TestBed.configureTestingModule({
    imports: [getTranslocoModule({preloadLangs: true})],
    providers: [
      ...createQueryClientHarness().providers,
      provideRouter([]),
      ConfirmationService,
      {provide: UserService, useValue: {currentUser: signal(null)}},
    ],
  });
  TestBed.overrideComponent(MetadataViewerComponent, {
    remove: {imports: [BookActionsComponent, MetadataTabsComponent]},
    add: {schemas: [CUSTOM_ELEMENTS_SCHEMA]},
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(MetadataViewerComponent, {
    bindings: [inputBinding('book', book)],
  });
  await fixture.whenStable();
  const element = fixture.nativeElement as HTMLElement;

  const text = (node: Element | null | undefined) => node?.textContent.replace(/\s+/g, ' ').trim();

  return {
    navigate,
    http: TestBed.inject(HttpTestingController),
    showBook: async (next: BookDetail) => {
      book.set(next);
      await flushQueryAsync(1);
    },
    linkTo: (label: string) => {
      const link = Array.from(element.querySelectorAll('a')).find(candidate => text(candidate) === label);
      return decodeURIComponent(link?.getAttribute('href') ?? '');
    },
    click: async (label: string) => {
      Array.from(element.querySelectorAll('button')).find(button => (button.getAttribute('aria-label') ?? text(button)) === label)?.click();
      await flushQueryAsync(1);
    },
    isEditingDate: () => element.querySelector('p-datepicker') !== null,
    ratingInput: () => element.querySelector<HTMLInputElement>('app-rating input[type="range"]')!,
  };
}

describe(MetadataViewerComponent, () => {
  it('links details to the books that share them', async () => {
    const {linkTo} = await mountMetadataViewer(createBook({
      libraryId: 4,
      metadataMatchScore: 91.6,
      readStatus: 'READING',
      primaryFile: createFile(1, {bookType: 'CBX', extension: 'cbz'}),
      alternativeFormats: [createFile(2, {bookType: 'AZW3', extension: 'azw'})],
    }, {
      seriesName: 'Saga',
      publisher: 'Pub & Co',
      publishedDate: '2011-05-06',
      ageRating: 0,
      categories: ['Fantasy'],
      amazonRating: 4.5,
      amazonUrl: 'https://www.amazon.co.uk/dp/B000',
      audibleUrl: 'https://www.audible.de/pd/B001',
    }));

    expect(linkTo('Saga')).toBe('/series/Saga');
    expect(linkTo('Library')).toBe('/library/4/books');
    expect(linkTo('CBZ PRIMARY')).toBe('/all-books?facet=file_type:CBX');
    expect(linkTo('AZW')).toBe('/all-books?facet=file_type:AZW3');
    expect(linkTo('Fantasy')).toBe('/all-books?facet=genre:Fantasy');
    expect(linkTo('Amazon4.5')).toBe('https://www.amazon.co.uk/dp/B000');
    expect(linkTo('Audible')).toBe('https://www.audible.de/pd/B001');
    expect(linkTo('Pub & Co')).toBe('/all-books?facet=publisher:Pub & Co');
    expect(linkTo(formatMediumDate('2011-05-06'))).toBe('/all-books?facet=published_year:2011');
    expect(linkTo('All Ages')).toBe('/all-books?facet=age_rating:0');
    expect(linkTo('92%')).toBe('/all-books?facet=match_score:90..<95');
    expect(linkTo('Reading')).toBe('/all-books?facet=read_status:READING');
  });

  it('opens the author page, or their books when they have no page', async () => {
    const {click, http, navigate} = await mountMetadataViewer(createBook({}, {authors: ['Alice', 'Bob']}));
    const byName = (name: string) => http.expectOne(request =>
      request.url === `${API_CONFIG.BASE_URL}/api/v1/authors/by-name` && request.params.get('name') === name);

    await click('Alice');
    byName('Alice').flush({id: 7, name: 'Alice'});
    await flushQueryAsync(1);
    await click('Bob');
    byName('Bob').flush(null, {status: 404, statusText: 'Not Found'});
    await flushQueryAsync(1);

    expect(navigate.mock.calls).toEqual([
      [['/author', 7]],
      [['/all-books'], {queryParams: {facet: 'author:Bob'}}],
    ]);
  });

  it('keeps the finish date editor open when the book refreshes, but not for another book', async () => {
    const book = createBook({readStatus: 'READ', dateFinished: '2025-03-04T12:00:00Z'});
    const {click, isEditingDate, showBook} = await mountMetadataViewer(book);
    await click('Edit');

    await showBook({...book, personalRating: 8});
    expect(isEditingDate()).toBe(true);

    await showBook({...book, id: 22, dateFinished: '2024-01-02T12:00:00Z'});
    expect(isEditingDate()).toBe(false);
  });

  it('resets a pending personal rating when switching to another unrated book', async () => {
    const first = createBook();
    const {http, ratingInput, showBook} = await mountMetadataViewer(first);

    ratingInput().value = '4';
    ratingInput().dispatchEvent(new Event('input'));
    await showBook({...first, readStatus: 'READING'});
    expect(ratingInput().value).toBe('4');

    await showBook(createBook({id: 22}));
    expect(ratingInput().value).toBe('0');

    http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/personal-rating`).flush([]);
  });
});
