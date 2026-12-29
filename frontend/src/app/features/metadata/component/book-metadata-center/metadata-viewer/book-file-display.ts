import {formatFileSizeKb} from '../../../../../shared/util/file-size';
import {type BookFileResponse} from '../../../../book/data/book-response.models';

export function formatFileSize(fileInfo: Pick<BookFileResponse, 'fileSizeKb'> | null | undefined): string {
  return fileInfo?.fileSizeKb == null ? '-' : formatFileSizeKb(fileInfo.fileSizeKb);
}

export function getFileExtension(filePath?: string): string | null {
  if (!filePath) return null;
  const parts = filePath.split('.');
  if (parts.length < 2) return null;
  return parts.pop()?.toUpperCase() || null;
}

export function getDisplayFormat(bookFile?: BookFileResponse | null): string | null {
  if (bookFile?.extension) {
    return bookFile.extension.toUpperCase();
  }
  return getFileExtension(bookFile?.filePath);
}

export function getFileIcon(fileType: string | null): string {
  if (!fileType) return 'pi pi-file';
  switch (fileType.toLowerCase()) {
    case 'pdf':
      return 'pi pi-file-pdf';
    case 'epub':
    case 'mobi':
    case 'azw3':
      return 'pi pi-book';
    case 'cbz':
    case 'cbr':
    case 'cbx':
      return 'pi pi-image';
    case 'audiobook':
    case 'm4b':
    case 'm4a':
    case 'mp3':
    case 'opus':
      return 'pi pi-headphones';
    default:
      return 'pi pi-file';
  }
}

export function getFileTypeBgColor(fileType: string | null | undefined): string {
  if (!fileType) return 'var(--p-gray-500)';
  const type = fileType.toLowerCase();
  return `var(--book-type-${type}-color, var(--p-gray-500))`;
}
