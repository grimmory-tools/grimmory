import {inject} from '@angular/core';
import {TranslocoService} from '@jsverse/transloco';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {injectMutation} from '@tanstack/angular-query';
import {type BookProgressSource} from '../data/book-command.models';
import {BookCommandService} from '../data/book-command.service';
import {type BookDetail} from '../data/book-response.models';
import {legacyBookCachePatches, withLegacyBookCache} from '../service/book-command-legacy-adapter';

export const RESET_PROGRESS_HEADER_KEYS: Readonly<Record<BookProgressSource, string>> = {
  GRIMMORY: 'book.menu.resetGrimmoryProgress',
  KOREADER: 'book.menu.resetKoreaderProgress',
  KOBO: 'book.menu.resetKoboProgress',
};

export function injectBookProgressReset() {
  const confirmationService = inject(ConfirmationService);
  const t = inject(TranslocoService);
  const bookCommands = inject(BookCommandService);
  const resetProgressMutation = injectMutation(() => withLegacyBookCache(
    bookCommands.resetProgress(), legacyBookCachePatches.resetProgress));

  return (book: BookDetail, source: BookProgressSource) => {
    confirmationService.confirm({
      message: t.translate('metadata.viewer.confirm.resetProgressMessage', {title: book.metadata?.title}),
      header: t.translate(RESET_PROGRESS_HEADER_KEYS[source]),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: t.translate('common.yes'),
      rejectLabel: t.translate('common.cancel'),
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => resetProgressMutation.mutate({bookIds: [book.id], source}),
    });
  };
}
