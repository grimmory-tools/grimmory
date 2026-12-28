import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, model, signal, viewChild } from '@angular/core';
import { type FormValueControl } from '@angular/forms/signals';
import { Combobox } from '@angular/aria/combobox';
import { LucideLoaderCircle } from '@lucide/angular';

import { AppControlTransitionDirective } from '../control.styles';
import { AppAutocompleteBaseDirective } from './app-autocomplete-base.directive';
import { type AppAutocompleteOption } from './app-autocomplete-option';
import { AppAutocompletePopupComponent } from './app-autocomplete-popup.component';
import { AppAutocompleteSelectedTagsComponent } from './app-autocomplete-selected-tags.component';

type AppAutocompleteSelectedDisplay = 'text' | 'tag';

@Component({
  selector: 'app-autocomplete',
  standalone: true,
  imports: [Combobox, LucideLoaderCircle, AppAutocompletePopupComponent, AppAutocompleteSelectedTagsComponent, AppControlTransitionDirective],
  host: { class: 'block w-full' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative block w-full">
      <div
        appControlTransition
        #origin
        [class]="boxClass()"
        (focusout)="markTouchedWhenFocusLeavesControl($event)"
        (mousedown)="focusInputFromBox($event, input)">
        @if (selectedTags().length) {
          <app-autocomplete-selected-tags
            [tags]="selectedTags()"
            [size]="selectedTagSize()"
            [removable]="!isUnavailable()"
            [removeTagLabel]="removeTagLabel()"
            (remove)="clearSelectedTag()" />
        }
        <span [class]="inputGroupClass()">
          <input
            ngCombobox
            #cb="ngCombobox"
            #input
            type="text"
            autocomplete="off"
            spellcheck="false"
            [(value)]="query"
            [readonly]="inputReadonly()"
            [disabled]="disabled()"
            [attr.id]="resolvedInputId()"
            [attr.name]="name() || null"
            [placeholder]="placeholderText()"
            [attr.aria-label]="ariaLabel() || null"
            [attr.aria-invalid]="showInvalid() ? 'true' : null"
            [attr.aria-readonly]="inputReadonly() ? 'true' : null"
            [attr.aria-busy]="loading() ? 'true' : null"
            [attr.aria-describedby]="resolvedDescribedBy()"
            [required]="required()"
            (input)="onType(input.value)"
            (focus)="onInputFocus()"
            (keydown.enter)="onEnter($event)"
            (blur)="onInputBlur()"
            [class]="innerInputClass" />
          <svg lucideLoaderCircle [class]="loaderClass()" aria-hidden="true"></svg>
        </span>
      </div>

      <app-autocomplete-popup
        [combobox]="cb"
        [origin]="origin"
        [disabled]="disabled()"
        [readonly]="readonly()"
        [pending]="loading()"
        [loadingMore]="loadingMore()"
        [hasMore]="hasMore()"
        [errored]="suggestionsErrored()"
        [suggestions]="normalizedSuggestions()"
        [emptyMessage]="emptyMessage()"
        [optionTemplate]="optionTemplate()?.template ?? null"
        (optionSelected)="selectOption($event)"
        (loadMore)="loadMore.emit()" />
    </div>
  `,
})
export class AppAutocompleteComponent extends AppAutocompleteBaseDirective implements FormValueControl<string> {
  readonly value = model('');
  readonly selectedDisplay = input<AppAutocompleteSelectedDisplay>('text');
  readonly removeTagLabel = input('');

  private readonly popup = viewChild(AppAutocompletePopupComponent);
  private readonly committedOption = signal<AppAutocompleteOption | null>(null);

  protected readonly selectedLabel = computed(() => {
    const value = this.value();
    const committed = this.committedOption();
    if (committed?.value === value) return committed.label;
    return this.normalizedSuggestions().find((option) => option.value === value)?.label ?? value;
  });

  protected readonly query = linkedSignal({
    source: () => ({ display: this.selectedDisplay(), label: this.selectedLabel() }),
    computation: ({ display, label }) => (display === 'tag' && label.trim() ? '' : label),
  });
  private readonly selectionText = computed(() => (this.selectedDisplay() === 'tag' ? '' : this.selectedLabel()));
  protected readonly showSelectedTag = computed(() => this.selectedDisplay() === 'tag' && !!this.value().trim());
  protected readonly selectedTags = computed<readonly AppAutocompleteOption[]>(() =>
    this.showSelectedTag() ? [{ value: this.value(), label: this.selectedLabel() }] : [],
  );
  protected readonly inputReadonly = computed(() => this.readonly() || this.showSelectedTag());
  protected readonly placeholderText = computed(() => (this.showSelectedTag() ? '' : this.placeholder()));

  protected onType(text: string): void {
    if (this.isUnavailable() || this.showSelectedTag()) return;
    if (this.selectedDisplay() !== 'tag' && (this.allowCustom() || !text.trim())) this.value.set(text);
    this.search(text);
  }

  protected onEnter(event: Event): void {
    if (this.isUnavailable() || this.selectedDisplay() !== 'tag' || this.showSelectedTag()) return;
    event.preventDefault();
    event.stopPropagation();
    const trimmed = this.query().trim();
    if (!trimmed || this.popup()?.hasActiveOption()) return;
    const match = this.normalizedSuggestions().find((option) => option.label === trimmed);
    if (match) {
      this.selectOption(match);
      return;
    }
    if (this.allowCustom()) this.selectOption({ value: trimmed, label: trimmed });
  }

  protected override onInputFocus(): void {
    if (this.showSelectedTag()) return;
    super.onInputFocus();
  }

  protected onInputBlur(): void {
    if (!this.allowCustom() && this.query() !== this.selectionText()) this.showSelection();
  }

  protected selectOption(option: AppAutocompleteOption): void {
    if (this.isUnavailable()) return;
    this.committedOption.set(option);
    this.value.set(option.value);
    this.showSelection();
    this.closePopup();
  }

  reset(): void {
    this.showSelection();
    this.closePopup();
  }

  private showSelection(): void {
    this.query.set(this.selectionText());
    this.search('');
  }

  protected clearSelectedTag(): void {
    if (this.isUnavailable()) return;
    this.committedOption.set(null);
    this.value.set('');
    this.query.set('');
    this.search('');
    this.focus();
  }
}
