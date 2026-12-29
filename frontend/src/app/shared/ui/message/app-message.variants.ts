import { cva } from 'class-variance-authority';
import { LucideCircleCheck, LucideCircleExclamationPoint, LucideInfo, LucideTriangleExclamationPoint, type LucideIconData } from '@lucide/angular';
import { neutralControlBorderClass } from '../control.styles';

export type MessageColor = 'neutral' | 'primary' | 'green' | 'amber' | 'red';
export type MessageAppearance = 'boxed' | 'bare';
export type MessageSize = 'md' | 'sm';

export const messageVariants = cva('flex items-center gap-2', {
  variants: {
    color: {
      neutral: 'text-text-strong',
      primary: 'text-primary-text',
      green: 'text-green-600 dark:text-green-400',
      amber: 'text-amber-600 dark:text-amber-400',
      red: 'text-red-600 dark:text-red-400',
    },
    appearance: {
      boxed: 'rounded-md border px-3 py-1.5',
      bare: '',
    },
    size: {
      md: 'min-h-9 text-sm',
      sm: 'min-h-8 text-xs',
    },
  },
  compoundVariants: [
    { appearance: 'boxed', color: 'neutral', class: `bg-card ${neutralControlBorderClass}` },
    { appearance: 'boxed', color: 'primary', class: 'bg-primary/10 border-primary/15 dark:border-primary/30' },
    { appearance: 'boxed', color: 'green', class: 'bg-green-500/10 border-green-600/15 dark:border-green-500/30' },
    { appearance: 'boxed', color: 'amber', class: 'bg-amber-500/10 border-amber-600/15 dark:border-amber-500/30' },
    { appearance: 'boxed', color: 'red', class: 'bg-red-500/10 border-red-500/15 dark:border-red-500/30' },
  ],
  defaultVariants: { color: 'neutral', appearance: 'boxed', size: 'md' },
});

export const MESSAGE_ICONS: Record<MessageColor, LucideIconData> = {
  neutral: LucideInfo.icon,
  primary: LucideInfo.icon,
  green: LucideCircleCheck.icon,
  amber: LucideTriangleExclamationPoint.icon,
  red: LucideCircleExclamationPoint.icon,
};
