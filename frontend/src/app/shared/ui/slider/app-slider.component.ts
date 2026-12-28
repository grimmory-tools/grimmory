import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  output,
  numberAttribute,
  type ElementRef,
  viewChild,
} from '@angular/core';
import { type FormValueControl } from '@angular/forms/signals';

import { APP_FIELD } from '../field/app-field.context';
import { AppControlTransitionDirective, invisibleControlInputClass, neutralControlBorderClass } from '../control.styles';

@Component({
  selector: 'app-slider',
  standalone: true,
  imports: [AppControlTransitionDirective],
  host: { class: 'flex w-full items-center gap-3' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="relative flex h-5 min-w-0 flex-1 touch-pan-y select-none items-center pointer-coarse:h-11"
      [class.opacity-50]="isUnavailable()"
      [style.--pct]="fraction()">
      <input
        #input
        type="range"
        [class]="inputClass"
        [attr.id]="resolvedInputId()"
        [attr.name]="name() || null"
        [attr.aria-label]="ariaLabel() || null"
        [attr.aria-describedby]="resolvedDescribedBy()"
        [attr.aria-valuetext]="formatValue() ? valueText() : null"
        [attr.aria-invalid]="showInvalid() ? 'true' : null"
        [attr.aria-busy]="pending() ? 'true' : null"
        [min]="min() ?? 0"
        [max]="max() ?? 100"
        [step]="step()"
        [value]="value()"
        [disabled]="isUnavailable()"
        [required]="required()"
        [attr.aria-readonly]="readonly() ? 'true' : null"
        (input)="onInput(input.value)"
        (blur)="touch.emit()" />

      <div class="pointer-events-none absolute inset-x-0 h-1.5 rounded-full bg-border"></div>
      <div class="pointer-events-none absolute left-0 h-1.5 rounded-full bg-primary" [style.width]="thumbPosition"></div>
      <div
        appControlTransition
        [class]="thumbClass"
        [style.left]="thumbPosition"></div>
    </div>
    <span class="grid shrink-0 text-right text-sm tabular-nums text-text" [class.opacity-50]="isUnavailable()" aria-hidden="true">
      @for (text of rangeEndTexts(); track $index) {
        <span class="invisible col-start-1 row-start-1">{{ text }}</span>
      }
      <span class="col-start-1 row-start-1">{{ valueText() }}</span>
    </span>
  `,
})
export class AppSliderComponent implements FormValueControl<number> {
  private readonly fieldContext = inject(APP_FIELD, { optional: true });
  readonly value = model(0);
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly required = input(false, { transform: booleanAttribute });
  readonly invalid = input(false, { transform: booleanAttribute });
  readonly pending = input(false, { transform: booleanAttribute });
  readonly readonly = input(false, { transform: booleanAttribute });
  readonly touched = input(false, { transform: booleanAttribute });
  readonly touch = output<void>();
  readonly name = input('');

  readonly min = input<number | undefined>(undefined);
  readonly max = input<number | undefined>(undefined);
  readonly step = input(1, { transform: numberAttribute });
  readonly inputId = input('');
  readonly ariaLabel = input('');
  readonly ariaDescribedBy = input('');
  readonly formatValue = input<((value: number) => string) | undefined>(undefined);

  protected readonly inputClass = invisibleControlInputClass;
  protected readonly thumbPosition = 'calc(0.5rem + var(--pct) * (100% - 1rem))';
  protected readonly thumbClass =
    `pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border pointer-coarse:size-5 ${neutralControlBorderClass} ` +
    'bg-white shadow-control transition-shadow peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary';
  protected readonly resolvedInputId = computed(() => this.inputId() || this.fieldContext?.controlId() || null);
  protected readonly resolvedDescribedBy = computed(
    () => this.ariaDescribedBy() || this.fieldContext?.describedById() || null,
  );
  protected readonly showInvalid = computed(() => this.invalid() && (this.fieldContext?.validationVisible() ?? this.touched()));
  protected readonly isUnavailable = computed(() => this.disabled() || this.readonly());

  protected readonly fraction = computed(() => {
    const min = this.min() ?? 0;
    const span = (this.max() ?? 100) - min;
    if (span <= 0) return 0;
    return Math.min(1, Math.max(0, (this.value() - min) / span));
  });

  private readonly format = computed(() => {
    const decimals = Math.max(fractionDigits(this.min() ?? 0), fractionDigits(this.step()));
    return this.formatValue() ?? ((value: number) => value.toFixed(decimals));
  });
  protected readonly valueText = computed(() => this.format()(this.value()));
  protected readonly rangeEndTexts = computed(() => [this.min() ?? 0, this.max() ?? 100].map(this.format()));

  private readonly input = viewChild<ElementRef<HTMLInputElement>>('input');

  protected onInput(raw: string): void {
    this.value.set(Number(raw));
  }

  focus(options?: FocusOptions): void {
    this.input()?.nativeElement.focus(options);
  }
}

function fractionDigits(value: number): number {
  return String(value).split('.')[1]?.length ?? 0;
}
