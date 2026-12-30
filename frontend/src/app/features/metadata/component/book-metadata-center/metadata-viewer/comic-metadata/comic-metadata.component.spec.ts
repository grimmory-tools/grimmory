import {inputBinding} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {describe, expect, it} from 'vitest';

import {flushQueryAsync} from '../../../../../../core/testing/query-testing';
import {getTranslocoModule} from '../../../../../../core/testing/transloco-testing';
import {type BookDetail, type BookDetailComicMetadata} from '../../../../../book/data/book-response.models';
import {createBook, createFile} from '../metadata-viewer.testing';
import {ComicMetadataComponent} from './comic-metadata.component';

function createComic(comicMetadata: BookDetailComicMetadata): BookDetail {
  return createBook({primaryFile: createFile(1, {bookType: 'CBX'})}, {comicMetadata});
}

async function mountComicMetadata(book: BookDetail) {
  TestBed.configureTestingModule({
    imports: [getTranslocoModule({preloadLangs: true})],
    providers: [provideRouter([])],
  });
  const element = TestBed.createComponent(ComicMetadataComponent, {
    bindings: [inputBinding('book', () => book)],
  }).nativeElement as HTMLElement;
  await flushQueryAsync(1);

  return {
    element,
    links: () => Array.from(element.querySelectorAll('a'))
      .map(link => [link.textContent.trim(), decodeURIComponent(link.getAttribute('href') ?? '')]),
  };
}

describe(ComicMetadataComponent, () => {
  it('links creators and universe entries to the books that share them', async () => {
    const {links} = await mountComicMetadata(createComic({
      pencillers: ['Ann'],
      coverArtists: ['Bob'],
      characters: ['Hero'],
      teams: ['Squad'],
    }));

    expect(links()).toEqual([
      ['Ann', '/all-books?facet=comic_creator:Ann:penciller'],
      ['Bob', '/all-books?facet=comic_creator:Bob:coverArtist'],
      ['Hero', '/all-books?facet=comic_character:Hero'],
      ['Squad', '/all-books?facet=comic_team:Squad'],
    ]);
  });

  it('stays hidden for comics without details', async () => {
    const {element} = await mountComicMetadata(createComic({pencillers: [], volumeNumber: 2, readingDirection: 'ltr'}));

    expect(element.textContent.trim()).toBe('');
  });
});
