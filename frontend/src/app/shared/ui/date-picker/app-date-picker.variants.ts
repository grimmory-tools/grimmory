export type AppDatePickerSize = 'sm' | 'md' | 'lg';

export const appDatePickerDayBase =
  'relative flex aspect-square w-full items-center justify-center rounded-md border-0 bg-transparent text-sm font-normal text-text ' +
  'hover:bg-surface-hover hover:text-text-strong ' +
  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ' +
  'disabled:pointer-events-none disabled:text-text-muted disabled:opacity-40';

export const appDatePickerDaySelected = 'bg-primary/15 text-text-strong hover:bg-primary/25';

export const appDatePickerDayToday = 'font-semibold text-primary';
