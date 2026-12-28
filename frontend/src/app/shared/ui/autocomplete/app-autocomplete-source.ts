import { InjectionToken, type Signal } from '@angular/core';

import { type AppAutocompleteSuggestion } from './app-autocomplete-option';

export interface AppAutocompleteSource {
  readonly suggestions: Signal<readonly AppAutocompleteSuggestion[]>;
  readonly loading: Signal<boolean>;
  readonly errored: Signal<boolean>;
  search(term: string): void;
}

export const APP_AUTOCOMPLETE_SOURCE = new InjectionToken<AppAutocompleteSource>('APP_AUTOCOMPLETE_SOURCE');
