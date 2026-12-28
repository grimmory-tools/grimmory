import { CdkDropList, moveItemInArray, type CdkDragDrop } from '@angular/cdk/drag-drop';
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { type FormValueControl } from '@angular/forms/signals';
import { Combobox } from '@angular/aria/combobox';
import { LucideLoaderCircle } from '@lucide/angular';

import { AppControlTransitionDirective } from '../control.styles';
import { AppAutocompleteBaseDirective } from './app-autocomplete-base.directive';
import { type AppAutocompleteOption } from './app-autocomplete-option';
import { AppAutocompletePopupComponent } from './app-autocomplete-popup.component';
import { AppAutocompleteSelectedTagsComponent } from './app-autocomplete-selected-tags.component';

@Component({
  selector: 'app-multi-autocomplete',
  standalone: true,
  imports: [CdkDropList, Combobox, LucideLoaderCircle, AppAutocompletePopupComponent, AppAutocompleteSelectedTagsComponent, AppControlTransitionDirective],
  host: { class: 'block w-full' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative block w-full">
      <div
        appControlTransition
        #origin
        cdkDropList
        cdkDropListOrientation="mixed"
        [cdkDropListDisabled]="!reorderable() || isUnavailable()"
        (cdkDropListDropped)="moveChip($event)"
        [class]="boxClass()"
        (focusout)="markTouchedWhenFocusLeavesControl($event)"
        (mousedown)="focusInputFromBox($event, input)">
        @if (selectedTags().length) {
          <app-autocomplete-selected-tags
            [tags]="selectedTags()"
            [size]="selectedTagSize()"
            [removable]="!isUnavailable()"
            [reorderable]="reorderable() && !isUnavailable()"
            [removeTagLabel]="removeTagLabel()"
            (remove)="removeChip($event)" />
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
            [readonly]="readonly()"
            [disabled]="disabled()"
            [attr.id]="resolvedInputId()"
            [attr.name]="name() || null"
            [placeholder]="placeholderText()"
            [attr.aria-label]="ariaLabel() || null"
            [attr.aria-invalid]="showInvalid() ? 'true' : null"
            [attr.aria-readonly]="readonly() ? 'true' : null"
            [attr.aria-busy]="loading() ? 'true' : null"
            [attr.aria-describedby]="resolvedDescribedBy()"
            [required]="required()"
            (input)="onType(input.value)"
            (focus)="onInputFocus()"
            (keydown.enter)="onEnter($event)"
            (keydown.backspace)="onBackspace()"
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
export class AppMultiAutocompleteComponent extends AppAutocompleteBaseDirective implements FormValueControl<string[]> {
  readonly value = model<string[]>([]);

  readonly removeTagLabel = input('');
  readonly reorderable = input(false, { transform: booleanAttribute });

  private readonly popup = viewChild(AppAutocompletePopupComponent);
  private readonly chipLabels = new Map<string, string>();

  protected readonly query = signal('');

  protected readonly selectedTags = computed<readonly AppAutocompleteOption[]>(() =>
    this.value().map((value) => ({
      value,
      label: this.chipLabels.get(value) ?? this.normalizedSuggestions().find((option) => option.value === value)?.label ?? value,
    })),
  );
  protected readonly placeholderText = computed(() => (this.value().length ? '' : this.placeholder()));

  protected onType(text: string): void {
    if (this.isUnavailable()) return;
    this.search(text);
  }

  protected onEnter(event: Event): void {
    if (this.isUnavailable()) return;
    event.preventDefault();
    event.stopPropagation();
    const trimmed = this.query().trim();
    if (!trimmed || this.popup()?.hasActiveOption()) return;
    const match = this.normalizedSuggestions().find((option) => option.label === trimmed);
    if (match) {
      this.addChip(match);
      return;
    }
    if (this.allowCustom()) this.addChip({ value: trimmed, label: trimmed });
  }

  protected onBackspace(): void {
    if (this.isUnavailable() || this.query()) return;
    const last = this.value().at(-1);
    if (last !== undefined) this.removeChip(last);
  }

  protected selectOption(option: AppAutocompleteOption): void {
    this.addChip(option);
  }

  protected moveChip(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    const next = [...this.value()];
    moveItemInArray(next, event.previousIndex, event.currentIndex);
    this.value.set(next);
  }

  protected removeChip(value: string): void {
    this.chipLabels.delete(value);
    this.focus();
    this.closePopup();
    this.value.set(this.value().filter(tag => tag !== value));
  }

  reset(): void {
    this.query.set('');
    this.search('');
    this.closePopup();
  }

  private addChip(option: AppAutocompleteOption): void {
    if (this.isUnavailable()) return;
    const current = this.value();
    if (!current.includes(option.value)) {
      this.chipLabels.set(option.value, option.label);
      this.value.set([...current, option.value]);
    }
    this.reset();
  }
}
