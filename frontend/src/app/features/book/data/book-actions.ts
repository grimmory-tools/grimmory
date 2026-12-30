import {type User} from '../../settings/user-management/user.service';
import {type BookCoverTarget} from './book-command.models';
import {
  type BookDetailMetadata,
  type BookFileResponse,
  type BookFileType,
  type BookSummary,
  type BookSummaryMetadata,
} from './book-response.models';

type ProgressFile = Pick<BookFileResponse, 'bookType'>;

type ProgressKey = 'epubProgress' | 'pdfProgress' | 'cbxProgress' | 'audiobookProgress' | 'koreaderProgress' | 'koboProgress';

type ProgressBook = Readonly<Partial<Record<ProgressKey, {readonly percentage?: number | null}>>>
  & {readonly primaryFile?: ProgressFile};

type FilesBook = Pick<BookSummary, 'primaryFile' | 'alternativeFormats' | 'supplementaryFiles'>;

const EMAIL_SIZE_LIMIT_KB = 25 * 1024;

export function bookActionPermissions(
  permissions: User['permissions'] | null | undefined,
) {
  const admin = !!permissions?.admin;
  return {
    canDownload: admin || !!permissions?.canDownload,
    canEmailBook: admin || !!permissions?.canEmailBook,
    canEditMetadata: admin || !!permissions?.canEditMetadata,
    canLockUnlockMetadata: admin || !!permissions?.canBulkLockUnlockMetadata,
    canDeleteBook: admin || !!permissions?.canDeleteBook,
    canOrganizeFiles: admin || !!permissions?.canMoveOrganizeFiles,
    canManageLibrary: admin || !!permissions?.canManageLibrary,
    canUpload: admin || !!permissions?.canUpload,
  };
}

export function bookBulkActionPermissions(
  permissions: User['permissions'] | null | undefined,
) {
  const admin = !!permissions?.admin;
  return {
    canResetReadStatus: admin || !!permissions?.canBulkResetBookReadStatus,
    canAutoFetchMetadata: admin || !!permissions?.canBulkAutoFetchMetadata,
    canCustomFetchMetadata: admin || !!permissions?.canBulkCustomFetchMetadata,
    canEditMetadata: admin || !!permissions?.canBulkEditMetadata,
    canRegenerateCover: admin || !!permissions?.canBulkRegenerateCover,
    canLockUnlockMetadata: admin || !!permissions?.canBulkLockUnlockMetadata,
    canResetGrimmoryProgress: admin || !!permissions?.canBulkResetGrimmoryReadProgress,
    canResetKoreaderProgress: admin || !!permissions?.canBulkResetKoReaderReadProgress,
    canOrganizeFiles: admin || !!permissions?.canMoveOrganizeFiles,
    canAttachFiles: admin || !!permissions?.canManageLibrary,
    canDeleteBook: admin || !!permissions?.canDeleteBook,
  };
}

export type BookReadAction = 'read' | 'continueReading' | 'play' | 'continueListening';

export function bookGrimmoryProgress(
  book: ProgressBook,
  file: ProgressFile | undefined = book.primaryFile,
): number | null {
  switch (file?.bookType) {
    case 'EPUB':
    case 'FB2':
    case 'MOBI':
    case 'AZW3':
      return book.epubProgress?.percentage ?? null;
    case 'PDF':
      return book.pdfProgress?.percentage ?? null;
    case 'CBX':
      return book.cbxProgress?.percentage ?? null;
    case 'AUDIOBOOK':
      return book.audiobookProgress?.percentage ?? null;
    default:
      return null;
  }
}

export function bookFurthestGrimmoryProgress(book: ProgressBook): number | null {
  const percentages = [book.epubProgress, book.pdfProgress, book.cbxProgress, book.audiobookProgress]
    .flatMap(progress => progress?.percentage ?? []);
  return percentages.length > 0 ? Math.max(...percentages) : null;
}

export function bookProgressPercentage(
  book: ProgressBook,
  file: ProgressFile | undefined = book.primaryFile,
): number | null {
  const progress = bookGrimmoryProgress(book, file);
  if (file?.bookType === 'AUDIOBOOK') {
    return progress;
  }
  return progress ?? book.koreaderProgress?.percentage ?? book.koboProgress?.percentage ?? null;
}

export function bookProgressText(percentage: number | null | undefined): string {
  return percentage ? `${Math.max(1, Math.round(percentage))}%` : '';
}

function bookPartlyRead(book: ProgressBook, file: ProgressFile | undefined): boolean {
  const progress = bookProgressPercentage(book, file);
  return progress !== null && progress > 0 && progress < 100;
}

export function bookReadAction(
  book: ProgressBook,
  file: ProgressFile | undefined = book.primaryFile,
): BookReadAction {
  const audiobook = file?.bookType === 'AUDIOBOOK';
  if (bookPartlyRead(book, file)) {
    return audiobook ? 'continueListening' : 'continueReading';
  }
  return audiobook ? 'play' : 'read';
}

export function bookContentFiles(book: FilesBook): readonly BookFileResponse[] {
  return [
    ...(book.primaryFile ? [book.primaryFile] : []),
    ...(book.alternativeFormats ?? []),
  ];
}

export function bookAllFiles(book: FilesBook): readonly BookFileResponse[] {
  return [...bookContentFiles(book), ...(book.supplementaryFiles ?? [])];
}

export function bookDownloadFiles(
  book: FilesBook,
  {canDownload}: Pick<ReturnType<typeof bookActionPermissions>, 'canDownload'>,
): readonly BookFileResponse[] {
  return canDownload ? bookAllFiles(book) : [];
}

export function canAttachToAnotherBook(
  book: FilesBook,
  library: {readonly allowedFormats?: readonly BookFileType[]} | undefined,
): boolean {
  const singleFile = book.primaryFile != null && !book.alternativeFormats?.length;
  const multiFormatLibrary = !library?.allowedFormats?.length || library.allowedFormats.length > 1;
  return singleFile && multiFormatLibrary;
}

export function exceedsEmailSizeLimit(
  file: Pick<BookFileResponse, 'fileSizeKb'> | undefined,
): boolean {
  return (file?.fileSizeKb ?? 0) > EMAIL_SIZE_LIMIT_KB;
}

export function isMetadataFullyLocked(metadata: BookDetailMetadata | BookSummaryMetadata | undefined): boolean {
  if (!metadata) return false;
  if ('allMetadataLocked' in metadata) return metadata.allMetadataLocked;
  const locks = Object.entries({...metadata, ...metadata.comicMetadata}).filter(([key]) => key.endsWith('Locked'));
  return locks.length > 0 && locks.every(([, locked]) => locked === true);
}

export function bookCoverTargets(
  book: FilesBook,
  kind: 'regenerate' | 'generate',
): readonly BookCoverTarget[] {
  const files = bookContentFiles(book);
  const hasAudiobook = files.some(file => file.bookType === 'AUDIOBOOK');
  const hasEbook = files.some(file => file.bookType !== 'AUDIOBOOK');
  const targets: BookCoverTarget[] = [];
  if (hasEbook || (kind === 'generate' && !hasAudiobook)) {
    targets.push('ebook');
  }
  if (hasAudiobook) {
    targets.push('audiobook');
  }
  return targets;
}
