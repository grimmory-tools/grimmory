import {type FacetValueMap} from '../../data/book-query-params';

export type SeriesBookFormat = 'all' | 'ebook' | 'audiobook';

const EBOOK_FILE_TYPES = ['PDF', 'EPUB', 'CBX', 'FB2', 'MOBI', 'AZW3'];

export function seriesBookFacets(
  seriesName: string,
  libraryId: number | null,
  format: SeriesBookFormat,
): FacetValueMap {
  return {
    series: {include: [seriesName], exclude: []},
    ...(libraryId === null ? {} : {library: {include: [String(libraryId)], exclude: [], matchAll: true}}),
    ...(format === 'audiobook'
      ? {file_type: {include: ['AUDIOBOOK'], exclude: []}}
      : format === 'ebook'
        ? {file_type: {include: EBOOK_FILE_TYPES, exclude: []}}
        : {}),
  };
}
