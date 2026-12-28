import {
  afterNextRender,
  booleanAttribute,
  computed,
  Directive,
  inject,
  Injector,
  input,
  LOCALE_ID,
  output,
  signal,
  type ElementRef,
  type Signal,
  viewChild,
} from '@angular/core';
import { Combobox } from '@angular/aria/combobox';
import { type GridCell } from '@angular/aria/grid';
import { CdkConnectedOverlay, Overlay } from '@angular/cdk/overlay';

import { cn } from '../cn';
import {
  connectedOverlayElement,
  connectedOverlayPanelClass,
  connectedOverlayPositions,
  connectedOverlayScrollStrategy,
  refreshConnectedOverlayPosition,
} from '../connected-overlay';
import { controlInlineClearButtonClass, controlStretchedTriggerClass } from '../control.styles';
import { APP_FIELD } from '../field/app-field.context';
import { overlayListSurfaceClass } from '../overlay-list.styles';
import { appSelectLabelVariants, appSelectTriggerVariants } from '../select/app-select.variants';
import {
  appDatePickerDayBase,
  appDatePickerDaySelected,
  appDatePickerDayToday,
  type AppDatePickerSize,
} from './app-date-picker.variants';

type WeekInfoLocale = Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };

interface YearMonth {
  readonly y: number;
  readonly m: number;
}

export interface DaySelectionFlags {
  readonly point: boolean;
  readonly spanStart: boolean;
  readonly spanEnd: boolean;
  readonly spanMiddle: boolean;
}

export interface DayCell extends DaySelectionFlags {
  readonly iso: string;
  readonly day: number;
  readonly today: boolean;
  readonly disabled: boolean;
  readonly gridSelected: boolean;
  readonly ariaLabel: string;
}

interface WeekRow {
  readonly key: string;
  readonly days: readonly DayCell[];
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

function toIso(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function parseIso(value: string): YearMonth & { d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(y, m - 1, d);
  if (probe.getFullYear() !== y || probe.getMonth() !== m - 1 || probe.getDate() !== d) return null;
  return { y, m, d };
}

function localeFirstDay(locale: string): number {
  try {
    const info = new Intl.Locale(locale) as WeekInfoLocale;
    const firstDay = info.getWeekInfo?.().firstDay ?? info.weekInfo?.firstDay;
    return typeof firstDay === 'number' ? firstDay : 1;
  } catch {
    return 1;
  }
}

function currentYearMonth(): YearMonth {
  const now = new Date();
  return { y: now.getFullYear(), m: now.getMonth() + 1 };
}

export const DATE_PICKER_TEMPLATE = `
    <div
      #controlRoot
      appControlTransition
      [class]="controlClass()"
      (focusout)="markTouchedWhenFocusLeavesControl($event)">
      <div
        ngCombobox
        #cb="ngCombobox"
        [class]="triggerClass"
        [attr.id]="resolvedInputId()"
        [attr.aria-label]="ariaLabel() || null"
        [attr.aria-labelledby]="resolvedLabelledBy()"
        [attr.aria-describedby]="resolvedDescribedBy()"
        [attr.aria-invalid]="showInvalid() ? 'true' : null"
        [attr.aria-busy]="pending() ? 'true' : null"
        [attr.aria-required]="required() ? 'true' : null"
        [readonly]="readonly()"
        [disabled]="disabled()"
        (expandedChange)="onExpandedChange($event)">
        <span [class]="labelClass()">{{ displayValue() || placeholder() }}</span>
      </div>

      @if (showClear()) {
        <button
          type="button"
          [class]="clearButtonClass"
          [attr.aria-label]="'common.clear' | transloco"
          (click)="clear()">
          <svg lucideX class="size-4" aria-hidden="true"></svg>
        </button>
      }
      <span [class]="indicatorClass()">
        @if (pending()) {
          <svg lucideLoaderCircle class="size-4 animate-spin" aria-hidden="true"></svg>
        } @else {
          <svg lucideCalendar class="size-4" aria-hidden="true"></svg>
        }
      </span>
    </div>

    <ng-template ngComboboxPopup [combobox]="cb" popupType="dialog">
      <ng-template
        [cdkConnectedOverlay]="{
          origin: controlRoot,
          usePopover: 'inline',
          positions: overlayPositions,
          viewportMargin: 8,
          push: true
        }"
        [cdkConnectedOverlayOpen]="cb.expanded()"
        [cdkConnectedOverlayScrollStrategy]="overlayScrollStrategy"
        (attach)="onOverlayAttach()"
        (overlayOutsideClick)="close()">
        <div
          ngComboboxWidget
          role="dialog"
          tabindex="-1"
          [attr.aria-label]="monthYearLabel()"
          [class]="popupClass"
          (keydown.escape)="close(true)">
          <div class="mb-2 flex items-center justify-between gap-1">
            <button type="button" [class]="navButtonClass" [attr.aria-label]="'shared.ui.datePicker.previousMonth' | transloco" (click)="shiftMonth(-1)">
              <svg lucideChevronLeft class="size-4" aria-hidden="true"></svg>
            </button>
            <span aria-live="polite" class="text-sm font-semibold text-text-strong">{{ monthYearLabel() }}</span>
            <button type="button" [class]="navButtonClass" [attr.aria-label]="'shared.ui.datePicker.nextMonth' | transloco" (click)="shiftMonth(1)">
              <svg lucideChevronRight class="size-4" aria-hidden="true"></svg>
            </button>
          </div>

          <table
            ngGrid
            colWrap="continuous"
            rowWrap="nowrap"
            [enableSelection]="true"
            [softDisabled]="false"
            [multi]="isRange"
            selectionMode="explicit"
            class="border-collapse select-none"
            [attr.aria-label]="monthYearLabel()">
            <thead>
              <tr>
                @for (weekday of weekdays(); track weekday.key) {
                  <th scope="col" class="w-9 p-0 pointer-coarse:w-11">
                    <span class="flex aspect-square w-full items-center justify-center text-xs font-medium text-text-muted">
                      <span class="sr-only">{{ weekday.long }}</span>
                      <span aria-hidden="true">{{ weekday.narrow }}</span>
                    </span>
                  </th>
                }
              </tr>
            </thead>
            <tbody (mouseleave)="clearPreview()">
              @for (week of weeks(); track week.key) {
                <tr ngGridRow>
                  @for (day of week.days; track day.iso) {
                    <td
                      ngGridCell
                      #cell="ngGridCell"
                      class="p-0"
                      [disabled]="day.disabled"
                      [selected]="day.gridSelected"
                      (selectedChange)="onCellSelected(day, cell, $event)">
                      <button
                        ngGridCellWidget
                        type="button"
                        [attr.disabled]="day.disabled ? '' : null"
                        [class]="dayClass(day)"
                        [attr.aria-label]="day.ariaLabel"
                        [attr.data-iso]="day.iso"
                        (mouseenter)="onDayHover(day)"
                        (keydown.pageup)="pageMonth($event, day, -1)"
                        (keydown.pagedown)="pageMonth($event, day, 1)">
                        {{ day.day }}
                      </button>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      </ng-template>
    </ng-template>
  `;

@Directive()
export abstract class AppDatePickerBaseDirective {
  private readonly fieldContext = inject(APP_FIELD, { optional: true });
  private readonly localeId = inject(LOCALE_ID);
  private readonly overlayService = inject(Overlay);
  private readonly injector = inject(Injector);
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly clearable = input(false, { transform: booleanAttribute });
  readonly required = input(false, { transform: booleanAttribute });
  readonly invalid = input(false, { transform: booleanAttribute });
  readonly pending = input(false, { transform: booleanAttribute });
  readonly readonly = input(false, { transform: booleanAttribute });
  readonly touched = input(false, { transform: booleanAttribute });
  readonly touch = output<void>();

  readonly size = input<AppDatePickerSize>('md');
  readonly placeholder = input('');
  readonly inputId = input('');
  readonly ariaLabel = input('');
  readonly ariaDescribedBy = input('');
  readonly styleClass = input('');
  readonly minDate = input('');
  readonly maxDate = input('');
  readonly locale = input('');
  readonly firstDayOfWeek = input<number | null>(null);

  protected abstract readonly isRange: boolean;
  protected abstract readonly displayValue: Signal<string>;
  protected abstract dayFlags(iso: string, outside: boolean): DaySelectionFlags;
  protected abstract pickDay(day: DayCell): void;
  protected abstract clearValue(): void;
  protected abstract anchorIso(): string;
  protected abstract pickingEnd(): boolean;
  private readonly controlRoot = viewChild<ElementRef<HTMLElement>>('controlRoot');
  private readonly combobox = viewChild(Combobox);
  private readonly overlay = viewChild(CdkConnectedOverlay);

  private readonly initialView = currentYearMonth();
  protected readonly viewYear = signal(this.initialView.y);
  protected readonly viewMonth = signal(this.initialView.m);
  protected readonly previewEnd = signal('');

  private readonly todayIso = (() => {
    const today = new Date();
    return toIso(today.getFullYear(), today.getMonth() + 1, today.getDate());
  })();

  protected readonly overlayPositions = connectedOverlayPositions;
  protected readonly overlayScrollStrategy = connectedOverlayScrollStrategy(this.overlayService);
  protected readonly popupClass = cn(overlayListSurfaceClass, connectedOverlayPanelClass, 'w-auto max-w-[calc(100vw-1rem)] p-3 outline-hidden');
  protected readonly triggerClass = controlStretchedTriggerClass;
  protected readonly clearButtonClass = controlInlineClearButtonClass;
  protected readonly indicatorClass = computed(() =>
    cn('flex shrink-0 items-center text-text-muted', this.size() === 'lg' ? 'pr-4' : 'pr-3'),
  );
  protected readonly navButtonClass =
    'flex size-7 items-center justify-center rounded-md border-0 bg-transparent text-text-muted ' +
    'pointer-coarse:size-11 touch-manipulation transition-colors hover:bg-surface-hover hover:text-text-strong ' +
    'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary';

  protected readonly resolvedInputId = computed(() => this.inputId() || this.fieldContext?.controlId() || null);
  protected readonly resolvedLabelledBy = computed(() => this.fieldContext?.labelId() ?? null);
  protected readonly resolvedDescribedBy = computed(
    () => this.ariaDescribedBy() || this.fieldContext?.describedById() || null,
  );
  protected readonly showInvalid = computed(() => this.invalid() && (this.fieldContext?.validationVisible() ?? this.touched()));
  protected readonly isUnavailable = computed(() => this.disabled() || this.readonly());
  protected readonly showClear = computed(() => this.clearable() && !this.isUnavailable() && !!this.displayValue());

  protected readonly controlClass = computed(() =>
    cn(
      appSelectTriggerVariants({ size: this.size(), invalid: this.showInvalid(), disabled: this.disabled() }),
      this.styleClass(),
    ),
  );
  protected readonly labelClass = computed(() =>
    cn(appSelectLabelVariants({ size: this.size() }), !this.displayValue() && 'text-text-muted'),
  );

  protected readonly resolvedLocale = computed(() => this.locale() || this.localeId || 'en');
  private readonly resolvedFirstDay = computed(() => this.firstDayOfWeek() ?? localeFirstDay(this.resolvedLocale()));

  protected readonly weekdays = computed(() => {
    const locale = this.resolvedLocale();
    const jsFirst = this.resolvedFirstDay() % 7;
    const longFmt = new Intl.DateTimeFormat(locale, { weekday: 'long' });
    const narrowFmt = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });
    return Array.from({ length: 7 }, (_, index) => {
      const ref = new Date(2021, 7, 1 + ((jsFirst + index) % 7));
      return { key: index, long: longFmt.format(ref), narrow: narrowFmt.format(ref) };
    });
  });

  protected readonly monthYearLabel = computed(() =>
    new Intl.DateTimeFormat(this.resolvedLocale(), { month: 'long', year: 'numeric' }).format(
      new Date(this.viewYear(), this.viewMonth() - 1, 1),
    ),
  );

  protected readonly weeks = computed<WeekRow[]>(() => {
    const year = this.viewYear();
    const month = this.viewMonth();
    const jsFirst = this.resolvedFirstDay() % 7;
    const min = this.minDate();
    const max = this.maxDate();
    const fullFmt = new Intl.DateTimeFormat(this.resolvedLocale(), { dateStyle: 'full' });

    const firstWeekday = new Date(year, month - 1, 1).getDay();
    const leading = (firstWeekday - jsFirst + 7) % 7;
    const cursor = new Date(year, month - 1, 1 - leading);

    const rows: WeekRow[] = [];
    for (let week = 0; week < 6; week++) {
      const days: DayCell[] = [];
      for (let column = 0; column < 7; column++) {
        const cy = cursor.getFullYear();
        const cm = cursor.getMonth() + 1;
        const cd = cursor.getDate();
        const iso = toIso(cy, cm, cd);
        const outside = cm !== month;
        const outOfRange = (min !== '' && iso < min) || (max !== '' && iso > max);
        const disabled = outside || outOfRange;
        const flags = this.dayFlags(iso, outside);

        days.push({
          iso,
          day: cd,
          today: !outside && iso === this.todayIso,
          disabled,
          ...flags,
          gridSelected: !disabled && (flags.point || flags.spanStart || flags.spanEnd || flags.spanMiddle),
          ariaLabel: fullFmt.format(cursor),
        });
        cursor.setDate(cd + 1);
      }
      rows.push({ key: days[0].iso, days });
    }
    return rows;
  });

  protected dayClass(day: DayCell): string {
    const inSelection = day.point || day.spanStart || day.spanEnd || day.spanMiddle;
    return cn(
      appDatePickerDayBase,
      inSelection && appDatePickerDaySelected,
      (day.spanStart || day.spanEnd || day.spanMiddle) && 'rounded-none',
      !inSelection && day.today && appDatePickerDayToday,
    );
  }

  protected clear(): void {
    this.clearValue();
    this.close(true);
  }

  protected onExpandedChange(expanded: boolean): void {
    if (expanded) return;
    this.clearPreview();
    if (!this.controlRoot()?.nativeElement.contains(document.activeElement)) this.touch.emit();
  }

  protected onCellSelected(day: DayCell, cell: GridCell, selected: boolean): void {
    if (this.isUnavailable() || day.disabled || !cell.active()) return;
    if (selected) this.pickDay(day);
    else cell.selected.set(true);
  }

  protected onDayHover(day: DayCell): void {
    if (day.disabled || !this.pickingEnd()) return;
    this.previewEnd.set(day.iso);
  }

  protected clearPreview(): void {
    this.previewEnd.set('');
  }

  protected markTouchedWhenFocusLeavesControl(event: FocusEvent): void {
    if (this.isUnavailable() || this.focusRemainsInControl(event.relatedTarget)) return;
    this.touch.emit();
  }

  protected onOverlayAttach(): void {
    const anchor = this.anchorIso();
    this.showDay(this.clampToBounds(parseIso(anchor) ? anchor : this.todayIso));
    refreshConnectedOverlayPosition(this.overlay());
  }

  protected close(refocusTrigger = false): void {
    if (refocusTrigger) this.focus();
    this.combobox()?.expanded.set(false);
  }

  protected pageMonth(event: Event, day: DayCell, delta: number): void {
    event.preventDefault();
    const month = new Date(this.viewYear(), this.viewMonth() - 1 + delta, 1);
    const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    this.showDay(this.clampToBounds(toIso(month.getFullYear(), month.getMonth() + 1, Math.min(day.day, lastDay))));
  }

  private showDay(iso: string): void {
    const day = parseIso(iso);
    if (!day) return;
    this.viewYear.set(day.y);
    this.viewMonth.set(day.m);
    afterNextRender(
      () => connectedOverlayElement(this.overlay())?.querySelector<HTMLElement>(`[data-iso="${iso}"]`)?.focus(),
      { injector: this.injector },
    );
  }

  private clampToBounds(iso: string): string {
    const min = this.minDate();
    const max = this.maxDate();
    if (min !== '' && iso < min) return min;
    if (max !== '' && iso > max) return max;
    return iso;
  }

  protected shiftMonth(delta: number): void {
    const base = new Date(this.viewYear(), this.viewMonth() - 1 + delta, 1);
    this.viewYear.set(base.getFullYear());
    this.viewMonth.set(base.getMonth() + 1);
  }

  protected formatDate(iso: string): string {
    const parsed = parseIso(iso);
    if (!parsed) return '';
    return new Intl.DateTimeFormat(this.resolvedLocale(), { dateStyle: 'medium' }).format(
      new Date(parsed.y, parsed.m - 1, parsed.d),
    );
  }

  protected formatDateRange(startIso: string, endIso: string): string | null {
    const start = parseIso(startIso);
    const end = parseIso(endIso);
    if (!start || !end) return null;
    return new Intl.DateTimeFormat(this.resolvedLocale(), { dateStyle: 'medium' }).formatRange(
      new Date(start.y, start.m - 1, start.d),
      new Date(end.y, end.m - 1, end.d),
    );
  }

  private focusRemainsInControl(target: EventTarget | null): boolean {
    if (!(target instanceof Node)) return false;
    if (this.controlRoot()?.nativeElement.contains(target)) return true;
    const overlayElement = connectedOverlayElement(this.overlay());
    return overlayElement?.contains(target) === true;
  }

  focus(options?: FocusOptions): void {
    this.combobox()?.element.focus(options);
  }
}
