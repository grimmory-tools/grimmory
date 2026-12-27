import {AsyncPipe} from '@angular/common';
import {CdkDrag, type CdkDragDrop, CdkDropList, moveItemInArray} from '@angular/cdk/drag-drop';
import {Component, computed, DOCUMENT, effect, inject, input, output, viewChild} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {ControlContainer, FormControl, FormGroupDirective, ReactiveFormsModule} from '@angular/forms';
import {TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {AutoComplete, type AutoCompleteSelectEvent} from '@openng/optimus-ui/autocomplete';
import {Button} from '@openng/optimus-ui/button';
import {DatePicker} from '@openng/optimus-ui/datepicker';
import {InputText} from '@openng/optimus-ui/inputtext';
import {Select} from '@openng/optimus-ui/select';
import {Textarea} from '@openng/optimus-ui/textarea';
import {Tooltip} from '@openng/optimus-ui/tooltip';

import {FacetSuggestionsDirective} from '../../../features/book/components/facet-suggestions.directive';
import type {BookDetail} from '../../../features/book/data/book-response.models';
import {isFieldEmbeddable} from '../embeddable-fields.config';
import type {MetadataField} from '../metadata-fields';

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

@Component({
  selector: 'app-metadata-field',
  templateUrl: './metadata-field.component.html',
  styleUrl: './metadata-field.component.scss',
  viewProviders: [{provide: ControlContainer, useExisting: FormGroupDirective}],
  imports: [
    AsyncPipe,
    AutoComplete,
    Button,
    CdkDrag,
    CdkDropList,
    DatePicker,
    FacetSuggestionsDirective,
    InputText,
    ReactiveFormsModule,
    Select,
    Textarea,
    Tooltip,
    TranslocoPipe,
  ],
})
export class MetadataFieldComponent {
  private readonly document = inject(DOCUMENT);
  private readonly formDirective = inject(FormGroupDirective);
  private readonly t = inject(TranslocoService);
  private readonly activeLang = toSignal(this.t.langChanges$, {initialValue: this.t.getActiveLang()});

  readonly field = input.required<MetadataField>();
  readonly book = input.required<BookDetail>();
  readonly size = input<'small'>();
  readonly rows = input(4);
  readonly controlOnly = input(false);
  readonly idPrefix = input('');
  readonly lockToggled = output<MetadataField['lockName']>();

  protected readonly authorInput = new FormControl('');
  private readonly select = viewChild(Select);

  protected readonly lock = computed(() => this.formDirective.form.controls[this.field().lockName]);
  protected readonly control = computed(() => this.formDirective.form.controls[this.field().name]);
  protected readonly inputId = computed(() => `${this.idPrefix()}${this.field().name}`);
  protected readonly labelId = computed(() => `${this.inputId()}Label`);
  protected readonly embeddable = computed(() => isFieldEmbeddable(this.book().primaryFile?.bookType, this.field().name));

  protected readonly options = computed(() => {
    const field = this.field();
    const label = (key: string): string => this.t.translate(key, {}, this.activeLang());
    if (field.kind === 'boolean') {
      return [
        {label: label('metadata.editor.booleanUnknown'), value: null},
        {label: label('metadata.editor.booleanYes'), value: true},
        {label: label('metadata.editor.booleanNo'), value: false},
      ];
    }
    if (field.kind !== 'enum') return [];
    const labelKeys: Readonly<Record<string, string>> = field.labelKeys;
    return field.values.map(value => ({label: label(labelKeys[value]), value}));
  });

  constructor() {
    effect(onCleanup => {
      const select = this.select();
      if (!select) return;
      const label = this.document.getElementById(this.labelId());
      if (!label) return;
      const focusSelect = (): void => select.focus();
      label.addEventListener('click', focusSelect);
      onCleanup(() => label.removeEventListener('click', focusSelect));
    });
  }

  protected dropAuthor(event: CdkDragDrop<string[]>): void {
    const authors = [...this.items()];
    moveItemInArray(authors, event.previousIndex, event.currentIndex);
    this.setItems(authors);
  }

  protected removeAuthor(index: number): void {
    this.setItems(this.items().filter((_, position) => position !== index));
  }

  protected onAuthorInputKeyUp(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    const author = this.authorInput.value?.trim();
    if (!author) return;
    this.addItem(author);
    this.authorInput.setValue('');
  }

  protected onAuthorInputSelect(event: AutoCompleteSelectEvent): void {
    this.addItem(String(event.value));
    this.authorInput.setValue('');
  }

  protected onAutoCompleteKeyUp(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;
    const value = event.target.value.trim();
    if (!value) return;
    this.addItem(value);
    event.target.value = '';
  }

  private items(): string[] {
    const value: unknown = this.control().value;
    return isStringList(value) ? value : [];
  }

  private addItem(item: string): void {
    if (!this.items().includes(item)) this.setItems([...this.items(), item]);
  }

  private setItems(items: string[]): void {
    this.control().setValue(items);
    this.control().markAsDirty();
  }
}
