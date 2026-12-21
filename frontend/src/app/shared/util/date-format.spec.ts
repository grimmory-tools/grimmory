import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {formatRelativeTime} from './date-format';

describe('formatRelativeTime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-27T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the largest whole unit in the given language', () => {
    const times = ['2026-03-27T11:59:30Z', '2026-03-27T11:55:00Z', '2026-03-27T09:00:00Z', '2026-03-25T13:00:00Z']
      .map(value => new Date(value));

    expect(times.map(time => formatRelativeTime(time, 'en'))).toEqual(['now', '5 min. ago', '3 hr. ago', '1 day ago']);
    expect(formatRelativeTime(times[1], 'sv')).toBe('för 5 min sen');
  });
});
