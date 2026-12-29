import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';

import {formatFileSizeKb} from '../../../../shared/util/file-size';
import {type BookFileResponse} from '../../data/book-response.models';

@Component({
  selector: 'app-book-file-label',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'flex w-full min-w-0 items-baseline',
    '[attr.title]': 'parts().full',
  },
  template: `
    <span class="min-w-0 truncate">{{ parts().base }}</span>
    <span class="shrink-0">{{ parts().suffix }}</span>
  `,
})
export class BookFileLabelComponent {
  readonly file = input.required<BookFileResponse>();
  protected readonly parts = computed(() => bookFileLabelParts(this.file()));
}

function bookFileLabelParts(file: BookFileResponse) {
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
