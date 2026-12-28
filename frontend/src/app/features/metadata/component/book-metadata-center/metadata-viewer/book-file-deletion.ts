import {inject} from '@angular/core';
import {TranslocoService} from '@jsverse/transloco';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {injectMutation} from '@tanstack/angular-query';
import {bookFileCounts} from '../../../../book/data/book-actions';
import {BookCommandService} from '../../../../book/data/book-command.service';
import type {BookDetail, BookFileResponse} from '../../../../book/data/book-response.models';
import {withLegacyBookCache} from '../../../../book/service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../../../../book/service/legacy-book-cache';

function deletionKey(book: BookDetail, file: BookFileResponse) {
  if (!file.book) return 'deleteSupplementary';
  if (bookFileCounts(book).formats === 1) return 'deleteOnlyFormat';
  return file.id === book.primaryFile?.id ? 'deletePrimaryFormat' : 'deleteAltFormat';
}

export function injectBookFileDeletion() {
  const confirmationService = inject(ConfirmationService);
  const t = inject(TranslocoService);
  const bookCommands = inject(BookCommandService);
  const deleteAdditionalFileMutation = injectMutation(() => withLegacyBookCache(
    bookCommands.deleteAdditionalFile(), invalidateAllLegacyBooks));

  return (book: BookDetail, file: BookFileResponse) => {
    const key = `metadata.viewer.confirm.${deletionKey(book, file)}`;
    confirmationService.confirm({
      header: t.translate(`${key}Header`),
      message: t.translate(`${key}Message`, {fileName: file.fileName || 'file'}),
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      acceptLabel: file.book ? t.translate('metadata.viewer.confirm.deleteFileBtn') : undefined,
      rejectLabel: file.book ? t.translate('common.cancel') : undefined,
      rejectButtonProps: {severity: 'secondary'},
      acceptButtonProps: {severity: 'danger'},
      accept: () => deleteAdditionalFileMutation.mutate({bookId: book.id, fileId: file.id}),
    });
  };
}
