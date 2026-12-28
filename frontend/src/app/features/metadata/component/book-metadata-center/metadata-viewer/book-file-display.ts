import {type BookFileResponse} from '../../../../book/data/book-response.models';

export function formatFileSize(fileInfo: Pick<BookFileResponse, 'fileSizeKb'> | null | undefined): string {
  const sizeKb = fileInfo?.fileSizeKb;
  if (sizeKb == null) return '-';

  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = sizeKb;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }

  const decimals = size >= 100 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(decimals)} ${units[unitIndex]}`;
}

export function truncateFileName(fileName: string | undefined, maxLength: number = 30): string {
  if (!fileName) return '';
  if (fileName.length <= maxLength) return fileName;

  const lastDotIndex = fileName.lastIndexOf('.');
  if (lastDotIndex === -1) {
    // No extension - just truncate
    return fileName.substring(0, maxLength - 3) + '...';
  }

  const extension = fileName.substring(lastDotIndex);
  const nameWithoutExt = fileName.substring(0, lastDotIndex);
  const availableLength = maxLength - extension.length - 3; // 3 for "..."

  if (availableLength <= 0) {
    return '...' + extension;
  }

  return nameWithoutExt.substring(0, availableLength) + '...' + extension;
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
