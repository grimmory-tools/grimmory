import { NgTemplateOutlet } from '@angular/common';
import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { translateSignal } from '@jsverse/transloco';
import { LucideX } from '@lucide/angular';
import { cn } from '../cn';
import { tagRemoveVariants, tagVariants, type TagColor, type TagSize } from './app-tag.variants';

@Component({
  selector: 'app-tag',
  standalone: true,
  imports: [LucideX, NgTemplateOutlet],
  host: { class: 'inline-flex max-w-full align-middle' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #content>
      <span class="inline-flex empty:hidden [&>svg]:size-[1em] [&>svg]:shrink-0"><ng-content select="svg" /></span>
      @if (label()) {
        <span class="min-w-0 truncate">{{ label() }}</span>
      }
      <ng-content />
    </ng-template>
    @if (clickable()) {
      <button
        type="button"
        [class]="tagClass()"
        [style.background-color]="customBg()"
        [style.color]="customTextColor()"
        [style.border-color]="customBorder()"
        [attr.aria-label]="ariaLabel() || null"
        (click)="clicked.emit($event)">
        <ng-container [ngTemplateOutlet]="content" />
      </button>
    } @else {
      <span
        [class]="tagClass()"
        [style.background-color]="customBg()"
        [style.color]="customTextColor()"
        [style.border-color]="customBorder()">
        <ng-container [ngTemplateOutlet]="content" />
        @if (removable()) {
          <button
            type="button"
            [class]="removeClass()"
            [attr.aria-label]="resolvedRemoveLabel()"
            (click)="$event.stopPropagation(); remove.emit($event)">
            <svg lucideX class="size-[0.9em]" aria-hidden="true"></svg>
          </button>
        }
      </span>
    }
  `,
})
export class AppTagComponent {
  readonly color = input<TagColor>('neutral');
  readonly size = input<TagSize>('md');
  readonly label = input('');
  readonly styleClass = input('');
  readonly customColor = input('');
  readonly clickable = input(false, { transform: booleanAttribute });
  readonly removable = input(false, { transform: booleanAttribute });
  readonly ariaLabel = input('');
  readonly removeLabel = input('');

  readonly clicked = output<MouseEvent>();
  readonly remove = output<MouseEvent>();

  protected readonly tagClass = computed(() =>
    cn(
      tagVariants({
        color: this.customTextColor() ? 'custom' : this.color(),
        size: this.size(),
        clickable: this.clickable(),
      }),
      this.styleClass(),
    ),
  );

  protected readonly removeClass = computed(() => tagRemoveVariants({ size: this.size() }));
  private readonly removeLabelParams = computed(() => ({ label: this.label() }));
  private readonly removeTagLabel = translateSignal('shared.ui.tag.removeTag');
  private readonly removeLabelWithValue = translateSignal('shared.ui.tag.removeLabel', this.removeLabelParams);
  protected readonly resolvedRemoveLabel = computed(
    () => this.removeLabel() || (this.label() ? this.removeLabelWithValue() : this.removeTagLabel()),
  );
  protected readonly customTextColor = computed(() => this.customColor() || null);

  protected readonly customBg = computed(() => {
    const color = this.customTextColor();
    return color ? `color-mix(in srgb, ${color}, transparent 90%)` : null;
  });
  protected readonly customBorder = computed(() => {
    const color = this.customTextColor();
    return color ? `color-mix(in srgb, ${color}, transparent 85%)` : null;
  });
}
