import { Component, computed, Directive, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { getTranslocoModule } from '../../../core/testing/transloco-testing';
import { APP_AUTOCOMPLETE_SOURCE, type AppAutocompleteSource } from './app-autocomplete-source';
import { AppAutocompleteComponent } from './app-autocomplete.component';
import { AppMultiAutocompleteComponent } from './app-multi-autocomplete.component';

@Directive({
  selector: '[appSuggestions]',
  providers: [{ provide: APP_AUTOCOMPLETE_SOURCE, useExisting: SuggestionsDirective }],
})
class SuggestionsDirective implements AppAutocompleteSource {
  private readonly term = signal('');
  readonly loading = computed(() => this.term() === 'wait');
  readonly errored = computed(() => this.term() === 'fail');
  readonly suggestions = computed(() => this.term() === 'Grey' ? ['Greywater Press'] : []);

  search(term: string): void {
    this.term.set(term);
  }
}

@Component({
  imports: [AppAutocompleteComponent, AppMultiAutocompleteComponent, SuggestionsDirective],
  template: `
    <app-autocomplete appSuggestions ariaLabel="Publisher" />
    <app-multi-autocomplete appSuggestions ariaLabel="Authors" />
    <app-autocomplete ariaLabel="City" [suggestions]="cities" (complete)="cities = [$event + ' City']" />
  `,
})
class HostComponent {
  cities: string[] = [];
}

async function mount() {
  TestBed.configureTestingModule({ imports: [getTranslocoModule()] });
  TestBed.createComponent(HostComponent);
  const fields = () => document.querySelectorAll<HTMLInputElement>('input[role="combobox"]');
  await expect.poll(() => fields().length).toBe(3);
  return fields();
}

function type(input: HTMLInputElement, text: string) {
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Autocomplete suggestions', () => {
  it('limits loading and errors to the field being searched', async () => {
    const [publisher, authors] = await mount();
    type(authors, 'wait');
    await expect.poll(() => authors.getAttribute('aria-busy')).toBe('true');
    expect(publisher.hasAttribute('aria-busy')).toBe(false);

    type(authors, 'fail');
    await expect.poll(() => document.querySelector('[role="status"]')?.textContent).toContain("Couldn't load results");
    expect(authors.hasAttribute('aria-busy')).toBe(false);
  });

  it('displays results from a directive on the control', async () => {
    const [publisher] = await mount();
    type(publisher, 'Grey');
    await expect.poll(() => document.querySelector('[role="option"]')?.textContent.trim()).toBe('Greywater Press');
  });

  it('keeps supporting suggestions supplied through the complete event', async () => {
    const [, , city] = await mount();
    type(city, 'New York');
    await expect.poll(() => document.querySelector('[role="option"]')?.textContent.trim()).toBe('New York City');
  });
});
