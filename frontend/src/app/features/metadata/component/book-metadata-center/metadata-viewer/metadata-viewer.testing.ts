import type {BookDetail, BookDetailMetadata, BookFileResponse} from '../../../../book/data/book-response.models';

export function createFile(
  id: number,
  overrides: Partial<BookFileResponse> = {},
): BookFileResponse {
  return {
    id,
    bookId: 21,
    book: true,
    folderBased: false,
    fileName: `file-${id}.epub`,
    filePath: `/books/file-${id}.epub`,
    extension: 'epub',
    fileSizeKb: 100,
    ...overrides,
  };
}

function createMetadata(overrides: Partial<BookDetailMetadata> = {}): BookDetailMetadata {
  return {
    bookId: 21,
    title: 'Original Title',
    authors: ['Alice'],
    coverUpdatedOn: '2026-03-26',
    audiobookCoverUpdatedOn: '2026-03-26',
    ...overrides,
  };
}

export function createBook(
  overrides: Partial<BookDetail> = {},
  metadataOverrides: Partial<BookDetailMetadata> = {},
): BookDetail {
  return {
    id: 21,
    libraryId: 1,
    libraryName: 'Library',
    metadata: createMetadata(metadataOverrides),
    primaryFile: createFile(1, {bookId: 21, bookType: 'EPUB'}),
    alternativeFormats: [],
    supplementaryFiles: [],
    isPhysical: false,
    ...overrides,
  };
}
