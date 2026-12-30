import {describe, expect, it} from 'vitest';
import {bookFormats, getFileIcon} from './book-file-display';
import {createFile} from './metadata-viewer.testing';

describe('book file display', () => {
  it('picks an icon for each file type', () => {
    expect(getFileIcon(null)).toBe('pi pi-file');
    expect(getFileIcon('pdf')).toBe('pi pi-file-pdf');
    expect(getFileIcon('audiobook')).toBe('pi pi-headphones');
  });

  it('lists each format once, starting with the primary file', () => {
    const formats = bookFormats({
      primaryFile: createFile(1, {extension: 'epub'}),
      alternativeFormats: [
        createFile(2, {extension: 'epub'}),
        createFile(3, {extension: 'pdf'}),
        createFile(4, {extension: 'pdf'}),
      ],
    });

    expect(formats.map(({label, file}) => [label, file.id])).toEqual([['EPUB', 1], ['PDF', 3]]);
  });
});
