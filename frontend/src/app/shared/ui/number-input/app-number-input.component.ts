import {
  afterRenderEffect,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  numberAttribute,
  output,
  signal,
  ElementRef,
  viewChild,
} from '@angular/core';
import { transformedValue, type FormValueControl } from '@angular/forms/signals';
import { LucideLoaderCircle, LucideX } from '@lucide/angular';
import { TranslocoPipe } from '@jsverse/transloco';

import { cn } from '../cn';
import { AppControlTransitionDirective, controlClearButtonClass } from '../control.styles';
import { APP_FIELD } from '../field/app-field.context';
import { focusInputFromBox } from '../input/focus-input-from-box';
import { appInputInnerVariants, appInputVariants, type AppInputSize, type AppInputVariant } from '../input/app-input.variants';

@Component({
  selector: 'app-number-input',
  standalone: true,
  imports: [AppControlTransitionDirective, TranslocoPipe, LucideLoaderCircle, LucideX],
  host: { class: 'block w-full', '(focusout)': 'onFocusOut($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      appControlTransition
      [class]="boxClass()"
      [attr.aria-invalid]="showInvalid() ? 'true' : null"
      (mousedown)="focusInputFromBox($event, input)">
      <input
        #input
        [class]="inputClass()"
        type="number"
        inputmode="decimal"
        [attr.id]="resolvedInputId()"
        [attr.name]="name() || null"
        [attr.placeholder]="placeholder() || null"
        [attr.aria-label]="ariaLabel() || null"
        [attr.aria-describedby]="resolvedDescribedBy()"
        [attr.aria-invalid]="showInvalid() ? 'true' : null"
        [attr.aria-busy]="pending() ? 'true' : null"
        [attr.min]="min()"
        [attr.max]="max()"
        [attr.step]="normalizedStep()"
        [disabled]="disabled()"
        [readonly]="readonly()"
        [required]="required()"
        (input)="onInput(input)" />
      @if (pending()) {
        <svg lucideLoaderCircle class="size-4 shrink-0 animate-spin text-text-muted motion-reduce:animate-none" aria-hidden="true"></svg>
      }
      @if (showClear()) {
        <button
          type="button"
          [attr.aria-label]="'common.clear' | transloco"
          data-clear
          [class]="clearButtonClass + (rawValue() === '' ? ' invisible' : '')"
          [disabled]="disabled()"
          (click)="clear()">
          <svg lucideX class="size-4" aria-hidden="true"></svg>
        </button>
      }
      @if (unit()) {
        <span class="select-none text-xs text-text-muted">{{ unit() }}</span>
      }
    </div>
  `,
})
export class AppNumberInputComponent implements FormValueControl<number | null> {
  private readonly fieldContext = inject(APP_FIELD, { optional: true });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly left = signal(false);
  readonly value = model<number | null>(null);
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly required = input(false, { transform: booleanAttribute });
  readonly invalid = input(false, { transform: booleanAttribute });
  readonly pending = input(false, { transform: booleanAttribute });
  readonly touched = input(false, { transform: booleanAttribute });
  readonly touch = output<void>();
  readonly name = input('');

  readonly size = input<AppInputSize>('md');
  readonly variant = input<AppInputVariant>('outlined');
  readonly min = input<number | undefined>(undefined);
  readonly max = input<number | undefined>(undefined);
  readonly step = input(1, { transform: numberAttribute });
  readonly unit = input('');
  readonly clearable = input(false, { transform: booleanAttribute });
  readonly inputId = input('');
  readonly placeholder = input('');
  readonly ariaLabel = input('');
  readonly ariaDescribedBy = input('');
  readonly styleClass = input('');
  readonly readonly = input(false, { transform: booleanAttribute });

  protected readonly rawValue = transformedValue<number | null, string | null>(this.value, {
    parse: raw => {
      if (raw === null) return { value: null, error: { kind: 'parse' } };
      return { value: raw === '' ? null : Number(raw) };
    },
    format: value => value?.toString() ?? '',
  });
  protected readonly resolvedInputId = computed(() => this.inputId() || this.fieldContext?.controlId() || null);
  protected readonly resolvedDescribedBy = computed(
    () => this.ariaDescribedBy() || this.fieldContext?.describedById() || null,
  );
  protected readonly showInvalid = computed(
    () =>
      (this.invalid() || this.rawValue.parseErrors().length > 0) &&
      (this.fieldContext?.validationVisible() ?? (this.touched() || this.left())),
  );
  protected readonly normalizedStep = computed(() => {
    const step = this.step();
    return Number.isFinite(step) && step > 0 ? step : 1;
  });

  protected readonly clearButtonClass = cn(
    '-mx-1 flex w-6 items-center justify-center self-stretch disabled:pointer-events-none disabled:opacity-40 pointer-coarse:-mx-3 pointer-coarse:w-10',
    controlClearButtonClass,
  );

  protected readonly showClear = computed(() => this.clearable() && !this.readonly());

  protected readonly inputClass = computed(
    () =>
      `${appInputInnerVariants({ size: this.size() })} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`,
  );
  protected readonly boxClass = computed(() =>
    cn(
      appInputVariants({ size: this.size(), variant: this.variant() }),
      'flex cursor-text items-center gap-2',
      this.disabled() && 'pointer-events-none opacity-50',
      this.styleClass(),
    ),
  );
  protected readonly focusInputFromBox = focusInputFromBox;

  private readonly input = viewChild.required<ElementRef<HTMLInputElement>>('input');

  constructor() {
    afterRenderEffect(() => {
      const raw = this.rawValue();
      if (raw === null) return;
      const input = this.input().nativeElement;
      if (input.value !== raw || input.validity.badInput) input.value = raw;
    });
  }

  protected onInput(input: HTMLInputElement): void {
    this.left.set(false);
    this.rawValue.set(input.validity.badInput ? null : input.value);
  }

  protected onFocusOut(event: FocusEvent): void {
    if (event.relatedTarget instanceof Node && this.host.nativeElement.contains(event.relatedTarget)) return;
    this.left.set(true);
    this.touch.emit();
  }

  protected clear(): void {
    this.rawValue.set('');
    this.focus();
  }

  focus(options?: FocusOptions): void {
    this.input().nativeElement.focus(options);
  }
}
