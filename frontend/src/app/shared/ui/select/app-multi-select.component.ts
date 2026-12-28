import {
  ChangeDetectionStrategy,
  Component,
  computed,
  model,
} from '@angular/core';
import { type FormValueControl } from '@angular/forms/signals';
import { Combobox, ComboboxPopup, ComboboxWidget } from '@angular/aria/combobox';
import { OverlayModule } from '@angular/cdk/overlay';
import { TranslocoPipe } from '@jsverse/transloco';
import { LucideChevronDown, LucideLoaderCircle, LucideSearch, LucideX } from '@lucide/angular';

import { AppControlTransitionDirective } from '../control.styles';
import { AppSelectBaseDirective } from './app-select-base.directive';
import { AppSelectListComponent } from './app-select-list.component';

@Component({
  selector: 'app-multi-select',
  standalone: true,
  imports: [
    OverlayModule,
    Combobox,
    ComboboxPopup,
    ComboboxWidget,
    TranslocoPipe,
    AppControlTransitionDirective,
    AppSelectListComponent,
    LucideChevronDown,
    LucideLoaderCircle,
    LucideSearch,
    LucideX,
  ],
  host: { class: 'block w-full min-w-0' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #controlRoot appControlTransition [class]="controlClass()" (focusout)="markTouchedWhenFocusLeavesControl($event)">
      <div
        ngCombobox
        #cb="ngCombobox"
        [class]="triggerClass"
        [attr.id]="resolvedInputId()"
        [attr.name]="name() || null"
        [attr.aria-label]="ariaLabel() || null"
        [attr.aria-labelledby]="resolvedLabelledBy()"
        [attr.aria-invalid]="showInvalid() ? 'true' : null"
        [attr.aria-busy]="pending() ? 'true' : null"
        [attr.aria-required]="required() ? 'true' : null"
        [attr.aria-describedby]="resolvedDescribedBy()"
        [readonly]="readonly()"
        [disabled]="disabled()"
        (expandedChange)="onExpandedChange($event)">
        <span [class]="labelClass()">
          {{ triggerLabel() }}
        </span>
      </div>

      @if (canClear()) {
        <button
          type="button"
          [attr.aria-label]="'shared.ui.select.clearSelection' | transloco"
          [class]="clearButtonClass"
          (click)="clear()">
          <svg lucideX class="size-4" aria-hidden="true"></svg>
        </button>
      }
      <span [class]="indicatorClass()">
        @if (pending()) {
          <svg lucideLoaderCircle class="size-4 animate-spin" aria-hidden="true"></svg>
        } @else {
          <svg lucideChevronDown class="size-4 transition-transform" [class.rotate-180]="cb.expanded()" aria-hidden="true"></svg>
        }
      </span>

      <ng-template ngComboboxPopup [combobox]="cb" [popupType]="filter() ? 'dialog' : 'listbox'">
        <ng-template
          [cdkConnectedOverlay]="{
            origin: controlRoot,
            usePopover: 'inline',
            minWidth: controlRoot.offsetWidth,
            positions: overlayPositions,
            viewportMargin: 8,
            push: true
          }"
          [cdkConnectedOverlayOpen]="cb.expanded()"
          [cdkConnectedOverlayScrollStrategy]="overlayScrollStrategy"
          (overlayOutsideClick)="closePopup()"
          (attach)="onOverlayAttach()">
          @if (filter()) {
            <div
              ngComboboxWidget
              role="dialog"
              [attr.aria-label]="filterPlaceholder() || ('shared.ui.select.search' | transloco)"
              [class]="surfaceClass()"
              (keydown.escape)="closePopup()"
              (focusout)="markTouchedWhenFocusLeavesControl($event)">
              <div [class]="filterRowClass">
                <input
                  #filterInput
                  ngCombobox
                  #filterCombobox="ngCombobox"
                  type="text"
                  autocomplete="off"
                  spellcheck="false"
                  alwaysExpanded
                  [value]="filterText()"
                  (valueChange)="filterText.set($event)"
                  (keydown.escape)="closePopup()"
                  [placeholder]="filterPlaceholder() || ('shared.ui.select.search' | transloco)"
                  [readonly]="readonly()"
                  [disabled]="disabled()"
                  [class]="filterInputClass" />
                <svg lucideSearch class="size-4 shrink-0" aria-hidden="true"></svg>
              </div>

              <ng-template ngComboboxPopup [combobox]="filterCombobox">
                <app-select-list
                  [groups]="renderedGroups()"
                  [values]="listboxValues()"
                  [multi]="true"
                  [disabled]="disabled()"
                  [readonly]="readonly()"
                  [emptyMessage]="emptyMessage()"
                  [optionTemplate]="optionTemplate()"
                  (valuesChange)="onValuesChange($event)" />
              </ng-template>
            </div>
          } @else {
            <div [class]="surfaceClass()" (focusout)="markTouchedWhenFocusLeavesControl($event)">
              <app-select-list
                [groups]="renderedGroups()"
                [values]="listboxValues()"
                [multi]="true"
                [disabled]="disabled()"
                [readonly]="readonly()"
                [emptyMessage]="emptyMessage()"
                [optionTemplate]="optionTemplate()"
                (valuesChange)="onValuesChange($event)" />
            </div>
          }
        </ng-template>
      </ng-template>
    </div>
  `,
})
export class AppMultiSelectComponent<T> extends AppSelectBaseDirective<T> implements FormValueControl<T[]> {
  readonly value = model<T[]>([]);

  protected override readonly hasValue = computed(() => this.value().length > 0);

  protected override readonly showsPlaceholder = computed(() => !this.hasValue());

  protected override readonly triggerLabel = computed(() =>
    this.hasValue()
      ? this.value().map((value) => this.findOptionForValue(value)?.label ?? String(value)).join(', ')
      : this.placeholder(),
  );

  protected override readonly listboxValues = computed<T[]>(() => {
    return this.visibleOptionValuesForSelected(this.value());
  });

  protected override onValuesChange(values: readonly T[]): void {
    if (this.isUnavailable()) return;
    const hiddenSelections = this.value().filter((selectedValue) => !this.isVisibleValue(selectedValue));
    this.value.set([...hiddenSelections, ...values]);
  }

  protected override clearValue(): void {
    this.value.set([]);
  }
}
