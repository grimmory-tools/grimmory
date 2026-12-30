import {describe, expect, it} from 'vitest';

import {bookProgressText, isMetadataFullyLocked} from './book-actions';

describe(bookProgressText, () => {
  it('rounds to whole percentages, showing nothing without progress', () => {
    expect([null, 0, 0.4, 42.5].map(bookProgressText)).toEqual(['', '', '1%', '43%']);
  });
});

describe(isMetadataFullyLocked, () => {
  it('is locked only when every lock is on, including comic ones', () => {
    expect(isMetadataFullyLocked({bookId: 1, titleLocked: true, subtitleLocked: true})).toBe(true);
    expect(isMetadataFullyLocked({bookId: 1, titleLocked: true, subtitleLocked: false})).toBe(false);
    expect(isMetadataFullyLocked({bookId: 1, titleLocked: true, comicMetadata: {issueNumberLocked: false}})).toBe(false);
  });
});
