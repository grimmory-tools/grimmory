import {inject} from '@angular/core';
import {TranslocoService} from '@jsverse/transloco';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {injectMutation} from '@tanstack/angular-query';
import {BookCommandService} from '../data/book-command.service';
import type {BookFileResponse} from '../data/book-response.models';
import {withLegacyBookCache} from '../service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../service/legacy-book-cache';

export function injectBookFileDeletion() {
  const confirmationService = inject(ConfirmationService);
  const t = inject(TranslocoService);
  const bookCommands = inject(BookCommandService);
  const deleteAdditionalFileMutation = injectMutation(() => withLegacyBookCache(
    bookCommands.deleteAdditionalFile(), invalidateAllLegacyBooks));

  return ({id: fileId, bookId, fileName}: BookFileResponse) => {
    confirmationService.confirm({
      header: t.translate('book.menu.confirmDelete.fileHeader'),
      message: t.translate('book.menu.confirmDelete.fileMessage', {fileName}),
      acceptLabel: t.translate('common.delete'),
      rejectLabel: t.translate('common.cancel'),
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-outlined',
      accept: () => deleteAdditionalFileMutation.mutate({bookId, fileId}),
    });
  };
}
