import {QueryClient} from '@tanstack/angular-query';

import {AUTHORS_QUERY_KEY} from '../../author-browser/service/author-query-keys';
import {authorQueryKeys} from './author-query-keys';

export async function invalidateAuthors(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({queryKey: AUTHORS_QUERY_KEY, exact: true}),
    queryClient.invalidateQueries({queryKey: authorQueryKeys.collections()}),
    queryClient.invalidateQueries({queryKey: authorQueryKeys.details()}),
  ]);
}
