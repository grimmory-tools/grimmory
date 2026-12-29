const mediumDate = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium'});
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function formatMediumDate(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  const parts = DATE_ONLY.exec(value);
  const date = parts
    ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : mediumDate.format(date);
}

export function formatRelativeTime(date: Date, locale: string): string {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) {
    return new Intl.RelativeTimeFormat(locale, {numeric: 'auto', style: 'short'}).format(0, 'second');
  }
  const format = new Intl.RelativeTimeFormat(locale, {style: 'short'});
  const hours = Math.floor(minutes / 60);
  if (hours < 1) {
    return format.format(-minutes, 'minute');
  }
  return hours < 24 ? format.format(-hours, 'hour') : format.format(-Math.floor(hours / 24), 'day');
}
