import {inject} from '@angular/core';
import {TranslocoService} from '@jsverse/transloco';
import {MessageService} from '@openng/optimus-ui/api';
import {injectMutation} from '@tanstack/angular-query';

import {AuthorCommandService} from '../data/author-command.service';

export function injectAuthorQuickMatch() {
  const authorCommands = inject(AuthorCommandService);
  const messageService = inject(MessageService);
  const transloco = inject(TranslocoService);
  const mutation = injectMutation(() => authorCommands.quickMatch());

  return {
    isPending: mutation.isPending,
    run(authorId: number, onMatched?: () => void): void {
      mutation.mutate({authorId}, {
        onSuccess: () => {
          onMatched?.();
          messageService.add({
            severity: 'success',
            summary: transloco.translate('author.quickMatch.successSummary'),
            detail: transloco.translate('author.quickMatch.successDetail'),
          });
        },
      });
    },
  };
}
