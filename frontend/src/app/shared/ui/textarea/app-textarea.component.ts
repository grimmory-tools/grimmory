import {
  afterRenderEffect,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  output,
  type ElementRef,
  viewChild,
} from '@angular/core';
import { type FormValueControl } from '@angular/forms/signals';
import { LucideLoaderCircle } from '@lucide/angular';
import { cn } from '../cn';
import { AppControlTransitionDirective } from '../control.styles';
import { APP_FIELD } from '../field/app-field.context';
import { appTextareaVariants } from './app-textarea.variants';

const SIZES_TO_CONTENT = CSS.supports('field-sizing', 'content');

@Component({
  selector: 'app-textarea',
  standalone: true,
  imports: [AppControlTransitionDirective, LucideLoaderCircle],
  host: { class: 'relative block w-full' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <textarea
      appControlTransition
      #textarea
      [class]="textareaClass()"
      [attr.id]="resolvedInputId()"
      [attr.name]="name() || null"
      [attr.placeholder]="placeholder() || null"
      [attr.aria-label]="ariaLabel() || null"
      [attr.aria-describedby]="resolvedDescribedBy()"
      [attr.aria-invalid]="showInvalid() ? 'true' : null"
      [attr.aria-busy]="pending() ? 'true' : null"
      [attr.maxlength]="maxLength()"
      [attr.minlength]="minLength()"
      [attr.rows]="rows()"
      [style.height]="initialHeight()"
      [style.--app-textarea-min]="minHeight()"
      [value]="value() ?? ''"
      [disabled]="disabled()"
      [readonly]="readonly()"
      [required]="required()"
      (input)="onInput(textarea)"
      (blur)="touch.emit()"></textarea>
    @if (pending()) {
      <span class="pointer-events-none absolute right-3.25 top-2.5 inline-flex text-text-muted">
        <svg lucideLoaderCircle class="size-4 animate-spin" aria-hidden="true"></svg>
      </span>
    }
  `,
})
export class AppTextareaComponent implements FormValueControl<string | null> {
  private readonly fieldContext = inject(APP_FIELD, { optional: true });
  readonly value = model<string | null>('');
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly required = input(false, { transform: booleanAttribute });
  readonly invalid = input(false, { transform: booleanAttribute });
  readonly pending = input(false, { transform: booleanAttribute });
  readonly touched = input(false, { transform: booleanAttribute });
  readonly touch = output<void>();
  readonly name = input('');

  readonly inputId = input('');
  readonly placeholder = input('');
  readonly ariaLabel = input('');
  readonly ariaDescribedBy = input('');
  readonly styleClass = input('');
  readonly readonly = input(false, { transform: booleanAttribute });
  readonly rows = input<string | number | null>(4);
  readonly maxLength = input<number | undefined>(undefined);
  readonly minLength = input<number | undefined>(undefined);
  readonly autoResize = input(false, { transform: booleanAttribute });
  protected readonly resolvedInputId = computed(() => this.inputId() || this.fieldContext?.controlId() || null);
  protected readonly resolvedDescribedBy = computed(
    () => this.ariaDescribedBy() || this.fieldContext?.describedById() || null,
  );
  protected readonly showInvalid = computed(() => this.invalid() && (this.fieldContext?.validationVisible() ?? this.touched()));

  protected readonly textareaClass = computed(() =>
    cn(appTextareaVariants({ autoResize: this.autoResize() }), this.pending() && 'pr-10', this.styleClass()),
  );
  protected readonly minHeight = computed(() => {
    const rowCount = Number(this.rows());
    const rows = Number.isFinite(rowCount) && rowCount > 0 ? rowCount : 4;

    return `calc(${rows} * 1.25rem + 1rem)`;
  });
  protected readonly initialHeight = computed(() => (this.autoResize() ? null : this.minHeight()));

  private readonly textarea = viewChild<ElementRef<HTMLTextAreaElement>>('textarea');

  constructor() {
    afterRenderEffect({
      mixedReadWrite: () => {
        this.value();
        this.autoResize();
        this.resize();
      },
    });
  }

  protected onInput(textarea: HTMLTextAreaElement): void {
    this.value.set(textarea.value);
    this.resize();
  }

  focus(options?: FocusOptions): void {
    this.textarea()?.nativeElement.focus(options);
  }

  private resize(): void {
    if (!this.autoResize() || SIZES_TO_CONTENT) return;

    const textarea = this.textarea()?.nativeElement;
    if (!textarea) return;

    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }
}
