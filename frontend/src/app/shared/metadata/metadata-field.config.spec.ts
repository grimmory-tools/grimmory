import {describe, expect, it} from 'vitest';

import {
  ALL_METADATA_FIELDS,
  GENERIC_METADATA_FIELDS,
  getArrayFields,
  getBottomFields,
  getTextareaFields,
} from './metadata-field.config';

describe('metadata-field.config', () => {
  it('splits array and textarea metadata fields correctly', () => {
    expect(getArrayFields().map((field) => field.controlName)).toEqual(['authors', 'categories', 'moods', 'tags']);
    expect(getTextareaFields().map((field) => field.controlName)).toEqual(['description']);
  });

  it('filters provider-backed fields when provider flags are supplied', () => {
    const enabledFields = {
      openlibraryId: false,
      googleId: true,
      asin: false,
      amazonRating: false,
      amazonReviewCount: false,
      goodreadsId: false,
      goodreadsRating: false,
      goodreadsReviewCount: false,
      hardcoverId: false,
      hardcoverBookId: false,
      hardcoverRating: false,
      hardcoverReviewCount: false,
      comicvineId: false,
      lubimyczytacId: false,
      lubimyczytacRating: false,
      ranobedbId: false,
      ranobedbRating: false,
      audibleId: false,
      audibleRating: false,
      audibleReviewCount: false,
      applebooksId: false,
      applebooksRating: false,
      applebooksReviewCount: false,
      doubanId: false,
      doubanRating: false,
      doubanReviewCount: false,
    };

    expect(getBottomFields(ALL_METADATA_FIELDS, enabledFields).some((field) => field.controlName === 'googleId')).toBe(true);
    expect(GENERIC_METADATA_FIELDS.some((field) => field.controlName === 'title')).toBe(true);
  });
});
