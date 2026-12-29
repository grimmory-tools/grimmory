import {formatFileSizeKb} from '../../../../shared/util/file-size';
import {type BookFileResponse} from '../../data/book-response.models';

export interface BookFileLabelParts {
  base: string;
  suffix: string;
  full: string;
}

export function bookFileLabelParts(file: BookFileResponse): BookFileLabelParts {
  const name = file.fileName;
  const extension = file.extension ? `.${file.extension}` : '';
  const extensionStart = name.toLowerCase().endsWith(extension.toLowerCase())
    ? name.length - extension.length
    : name.length;
  const size = file.fileSizeKb == null ? '' : ` (${formatFileSizeKb(file.fileSizeKb)})`;

  return {
    base: name.slice(0, extensionStart),
    suffix: name.slice(extensionStart) + size,
    full: name + size,
  };
}
