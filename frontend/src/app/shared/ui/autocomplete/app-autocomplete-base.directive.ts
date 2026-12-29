import {
  booleanAttribute,
  computed,
  contentChild,
  Directive,
  inject,
  input,
  output,
  type ElementRef,
  viewChild,
} from '@angular/core';
import { Combobox } from '@angular/aria/combobox';

import { cn } from '../cn';
import { APP_FIELD } from '../field/app-field.context';
import { type AppInputSize } from '../input/app-input.variants';
import { focusInputFromBox } from '../input/focus-input-from-box';
import { type TagSize } from '../tag/app-tag.variants';
import {
  toAutocompleteOption,
  type AppAutocompleteOption,
  type AppAutocompleteSuggestion,
} from './app-autocomplete-option';
import { AppAutocompleteOptionTemplateDirective } from './app-autocomplete-option-template.directive';
import { APP_AUTOCOMPLETE_SOURCE } from './app-autocomplete-source';
import { autocompleteBoxVariants } from './app-autocomplete.variants';

@Directive()
export abstract class AppAutocompleteBaseDirective {
  private readonly fieldContext = inject(APP_FIELD, { optional: true });
  private readonly source = inject(APP_AUTOCOMPLETE_SOURCE, { optional: true, self: true });
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly required = input(false, { transform: booleanAttribute });
  readonly invalid = input(false, { transform: booleanAttribute });
  readonly pending = input(false, { transform: booleanAttribute });
  readonly loadingMore = input(false, { transform: booleanAttribute });
  readonly hasMore = input(false, { transform: booleanAttribute });
  readonly errored = input(false, { transform: booleanAttribute });
  readonly readonly = input(false, { transform: booleanAttribute });
  readonly touched = input(false, { transform: booleanAttribute });
  readonly touch = output<void>();
  readonly name = input('');

  readonly allowCustom = input(true, { transform: booleanAttribute });
  readonly suggestions = input<readonly AppAutocompleteSuggestion[]>([]);
  readonly size = input<AppInputSize>('md');
  readonly placeholder = input('');
  readonly emptyMessage = input('');
  readonly inputId = input('');
  readonly ariaLabel = input('');
  readonly ariaDescribedBy = input('');

  readonly complete = output<string>();
  readonly opened = output<void>();
  readonly loadMore = output<void>();
  protected readonly combobox = viewChild(Combobox);
  private readonly input = viewChild<ElementRef<HTMLInputElement>>('input');
  protected readonly optionTemplate = contentChild(AppAutocompleteOptionTemplateDirective);

  protected readonly resolvedInputId = computed(() => this.inputId() || this.fieldContext?.controlId() || null);
  protected readonly resolvedDescribedBy = computed(
    () => this.ariaDescribedBy() || this.fieldContext?.describedById() || null,
  );
  protected readonly showInvalid = computed(() => this.invalid() && (this.fieldContext?.validationVisible() ?? this.touched()));
  protected readonly isUnavailable = computed(() => this.disabled() || this.readonly());
  protected readonly loading = computed(() => this.pending() || (this.source?.loading() ?? false));
  protected readonly suggestionsErrored = computed(() => this.source?.errored() ?? this.errored());
  protected readonly loaderClass = computed(() =>
    cn('size-4 shrink-0 text-text-muted motion-reduce:animate-none', this.loading() ? 'animate-spin' : 'invisible'),
  );
  protected readonly normalizedSuggestions = computed<readonly AppAutocompleteOption[]>(() =>
    (this.source?.suggestions() ?? this.suggestions()).map(toAutocompleteOption),
  );
  protected readonly selectedTagSize = computed<TagSize>(() => (this.size() === 'sm' ? 'sm' : 'md'));
  protected readonly inputGroupClass = computed(() =>
    cn('flex min-w-[6rem] flex-1 items-center gap-1.5', this.selectedTagSize() === 'sm' ? 'min-h-5.5' : 'min-h-6.5'),
  );
  protected readonly innerInputClass =
    'min-w-0 flex-1 border-0 bg-transparent p-0 text-inherit outline-hidden placeholder:text-text-muted disabled:cursor-default';

  protected readonly focusInputFromBox = focusInputFromBox;
  protected readonly boxClass = computed(() =>
    autocompleteBoxVariants({ size: this.size(), disabled: this.disabled(), invalid: this.showInvalid() }),
  );

  protected search(term: string): void {
    this.complete.emit(term);
    this.source?.search(term);
  }

  protected onInputFocus(): void {
    if (this.isUnavailable()) return;
    this.opened.emit();
  }

  protected markTouchedWhenFocusLeavesControl(event: FocusEvent): void {
    if (this.isUnavailable()) return;
    const control = event.currentTarget;
    const next = event.relatedTarget;
    if (control instanceof HTMLElement && next instanceof Node && control.contains(next)) return;
    this.touch.emit();
  }

  protected closePopup(): void {
    this.combobox()?.expanded.set(false);
  }

  focus(options?: FocusOptions): void {
    this.input()?.nativeElement.focus(options);
  }
}
