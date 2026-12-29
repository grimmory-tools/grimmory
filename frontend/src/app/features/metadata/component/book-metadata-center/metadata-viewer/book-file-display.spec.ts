import {describe, expect, it} from 'vitest';
import {getFileIcon} from './book-file-display';

describe('book file display', () => {
  it('picks an icon for each file type', () => {
    expect(getFileIcon(null)).toBe('pi pi-file');
    expect(getFileIcon('pdf')).toBe('pi pi-file-pdf');
    expect(getFileIcon('audiobook')).toBe('pi pi-headphones');
  });
});
