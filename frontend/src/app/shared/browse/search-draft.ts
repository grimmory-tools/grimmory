import {computed, effect, linkedSignal, untracked, type Signal} from '@angular/core';

import {debouncedSignal} from '../util/debounced-signal';
import {SEARCH_DEBOUNCE_MS} from '../util/search-terms';

export interface BrowseSearchDraftDeps {
  committed: Signal<string>;
  commit: (term: string) => void;
  scope?: Signal<unknown>;
}

export interface BrowseSearchDraft {
  readonly value: Signal<string>;
  set(value: string): void;
}

export function debouncedBrowseSearch<T>(value: () => T, scope?: Signal<unknown>): Signal<T> {
  const settled = debouncedSignal(computed(() => ({scope: scope?.(), value: value()})), SEARCH_DEBOUNCE_MS);
  return computed(() => settled().scope === scope?.() ? settled().value : untracked(value));
}

export function createBrowseSearchDraft(deps: BrowseSearchDraftDeps): BrowseSearchDraft {
  const draft = linkedSignal({
    source: () => deps.scope?.(),
    computation: () => untracked(deps.committed),
  });
  const trimmedDraft = computed(() => draft().trim());
  const debounced = debouncedBrowseSearch(trimmedDraft, deps.scope);

  effect(() => {
    const committed = deps.committed();
    untracked(() => {
      const current = trimmedDraft();
      if (debounced() === current && current !== committed) {
        draft.set(committed);
      }
    });
  });

  effect(() => {
    const settled = debounced();
    untracked(() => {
      if (settled !== trimmedDraft() || settled === deps.committed()) {
        return;
      }
      deps.commit(settled);
    });
  });

  return {
    value: draft.asReadonly(),
    set: value => draft.set(value),
  };
}
