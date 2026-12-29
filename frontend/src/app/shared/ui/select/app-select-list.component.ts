import { NgTemplateOutlet } from '@angular/common';
import { afterRenderEffect, ChangeDetectionStrategy, Component, input, model, viewChild } from '@angular/core';
import { ComboboxWidget } from '@angular/aria/combobox';
import { Listbox, Option } from '@angular/aria/listbox';
import { TranslocoPipe } from '@jsverse/transloco';
import { LucideCheck } from '@lucide/angular';

import { cn } from '../cn';
import {
  overlayListEmptyItemClass,
  overlayListOptionClass,
  overlayListRootClass,
  overlayListSectionLabelClass,
  overlayListSeparatorClass,
} from '../overlay-list.styles';
import { type SelectOptionGroup } from './app-select.options';
import { AppSelectOptionTemplateDirective } from './app-select.templates';

@Component({
  selector: 'app-select-list',
  standalone: true,
  imports: [NgTemplateOutlet, ComboboxWidget, Listbox, Option, TranslocoPipe, LucideCheck],
  host: { class: 'contents' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul
      ngComboboxWidget
      ngListbox
      #list="ngListbox"
      tabindex="-1"
      focusMode="activedescendant"
      selectionMode="explicit"
      [multi]="multi()"
      [(value)]="values"
      [activeDescendant]="list.activeDescendant()"
      [readonly]="readonly()"
      [disabled]="disabled()"
      [hidden]="!groups().length"
      [class]="listClass">
      @for (group of groups(); track group.label; let first = $first) {
        @if (!first) {
          <li role="separator" [class]="separatorClass"></li>
        }
        @if (group.label) {
          <li role="presentation" [class]="sectionClass">{{ group.label }}</li>
        }
        @for (option of group.options; track option.value) {
          <li
            ngOption
            #item="ngOption"
            tabindex="-1"
            [value]="option.value"
            [label]="option.label"
            [disabled]="option.disabled === true"
            [class]="optionClass">
            @if (multi()) {
              <span [class]="checkboxClass(item.selected() === true)">
                @if (item.selected()) {
                  <svg lucideCheck class="size-3 text-white" aria-hidden="true"></svg>
                }
              </span>
            }
            @if (optionTemplate(); as template) {
              <ng-container [ngTemplateOutlet]="template.template" [ngTemplateOutletContext]="{ $implicit: option }" />
            } @else {
              <span class="truncate leading-5">{{ option.label }}</span>
            }
            @if (!multi() && item.selected()) {
              <svg lucideCheck class="order-last ml-auto size-4 shrink-0 text-primary" aria-hidden="true"></svg>
            }
          </li>
        }
      }
    </ul>
    <div role="status">
      @if (!groups().length) {
        <div [class]="emptyClass">{{ emptyMessage() || ('shared.ui.select.noResults' | transloco) }}</div>
      }
    </div>
  `,
})
export class AppSelectListComponent<T> {
  readonly groups = input.required<readonly SelectOptionGroup<T>[]>();
  readonly values = model.required<T[]>();
  readonly multi = input(false);
  readonly disabled = input(false);
  readonly readonly = input(false);
  readonly emptyMessage = input('');
  readonly optionTemplate = input<AppSelectOptionTemplateDirective>();

  private readonly listbox = viewChild(Listbox);

  protected readonly listClass = cn(overlayListRootClass, 'overflow-y-auto overscroll-contain p-1');
  protected readonly sectionClass = cn(overlayListSectionLabelClass, 'text-text-muted');
  protected readonly separatorClass = overlayListSeparatorClass;
  protected readonly optionClass = overlayListOptionClass;
  protected readonly emptyClass = cn(overlayListEmptyItemClass, 'm-1');

  constructor() {
    afterRenderEffect(() => this.listbox()?.scrollActiveItemIntoView());
  }

  protected checkboxClass(selected: boolean): string {
    return cn(
      'mr-2 flex size-4 shrink-0 items-center justify-center rounded-sm border transition-colors',
      selected ? 'border-primary bg-primary' : 'border-border bg-card',
    );
  }
}
