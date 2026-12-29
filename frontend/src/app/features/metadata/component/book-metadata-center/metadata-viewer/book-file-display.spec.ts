import {describe, expect, it} from 'vitest';
import {getFileIcon, truncateFileName} from './book-file-display';

describe('book file display', () => {
  it('formats file names and icons', () => {
    expect(truncateFileName('plain-name-without-extension', 12)).toBe('plain-nam...');
    expect(truncateFileName('very-long-name.epub', 12)).toBe('very....epub');
    expect(getFileIcon(null)).toBe('pi pi-file');
    expect(getFileIcon('pdf')).toBe('pi pi-file-pdf');
    expect(getFileIcon('audiobook')).toBe('pi pi-headphones');
  });
});
