import {describe, expect, it} from 'vitest';

import {seriesBookFacets} from './series-book-facets';

describe('seriesBookFacets', () => {
  it('keeps a series page inside the library it was opened from', () => {
    expect(seriesBookFacets('Section de Recherche de Paris', 2, 'all')).toEqual({
      series: {include: ['Section de Recherche de Paris'], exclude: []},
      library: {include: ['2'], exclude: [], matchAll: true},
    });
  });

  it('filters audio books separately from ebook formats', () => {
    expect(seriesBookFacets('Section de Recherche de Paris', null, 'audiobook').file_type)
      .toEqual({include: ['AUDIOBOOK'], exclude: []});
    expect(seriesBookFacets('Section de Recherche de Paris', null, 'ebook').file_type)
      .toEqual({include: ['PDF', 'EPUB', 'CBX', 'FB2', 'MOBI', 'AZW3'], exclude: []});
  });
});
