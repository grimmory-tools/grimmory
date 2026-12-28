import {inject} from '@angular/core';
import {TranslocoService} from '@jsverse/transloco';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {injectMutation} from '@tanstack/angular-query';
import {BookCommandService} from '../../../../book/data/book-command.service';
import {type BookDetail} from '../../../../book/data/book-response.models';
import {withLegacyBookCache} from '../../../../book/service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../../../../book/service/legacy-book-cache';

export function injectBookFileDeletion() {
  const confirmationService = inject(ConfirmationService);
  const t = inject(TranslocoService);
  const bookCommands = inject(BookCommandService);
  const deleteAdditionalFileMutation = injectMutation(() => withLegacyBookCache(
    bookCommands.deleteAdditionalFile(), invalidateAllLegacyBooks));

  function deleteAdditionalFile(bookId: number, fileId: number, fileName: string) {
    confirmationService.confirm({
      message: t.translate('metadata.viewer.confirm.deleteSupplementaryMessage', { fileName }),
      header: t.translate('metadata.viewer.confirm.deleteSupplementaryHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      rejectButtonStyleClass: 'p-button-secondary',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => deleteAdditionalFileMutation.mutate({bookId, fileId}),
    });
  }

  function deleteBookFile(book: BookDetail, fileId: number, fileName: string, isPrimary: boolean, isOnlyFormat: boolean) {
    let message: string;
    let header: string;

    if (isOnlyFormat) {
      message = t.translate('metadata.viewer.confirm.deleteOnlyFormatMessage', { fileName });
      header = t.translate('metadata.viewer.confirm.deleteOnlyFormatHeader');
    } else if (isPrimary) {
      message = t.translate('metadata.viewer.confirm.deletePrimaryFormatMessage', { fileName });
      header = t.translate('metadata.viewer.confirm.deletePrimaryFormatHeader');
    } else {
      message = t.translate('metadata.viewer.confirm.deleteAltFormatMessage', { fileName });
      header = t.translate('metadata.viewer.confirm.deleteAltFormatHeader');
    }

    confirmationService.confirm({
      message,
      header,
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      acceptLabel: t.translate('metadata.viewer.confirm.deleteFileBtn'),
      rejectLabel: t.translate('common.cancel'),
      rejectButtonStyleClass: 'p-button-secondary',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => deleteAdditionalFileMutation.mutate({bookId: book.id, fileId}),
    });
  }

  return {deleteAdditionalFile, deleteBookFile};
}
