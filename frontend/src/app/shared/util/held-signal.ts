import {linkedSignal, type Signal} from '@angular/core';

export function heldSignal<S>(value: () => S, hold: () => boolean, scope?: Signal<unknown>): Signal<S> {
  return linkedSignal<{scope: unknown; stale: boolean; value: S}, S>({
    source: () => ({scope: scope?.(), stale: hold(), value: value()}),
    computation: (source, previous) =>
      source.stale && previous && previous.source.scope === source.scope ? previous.value : source.value,
  });
}
