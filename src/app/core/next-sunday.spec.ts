import { describe, expect, it } from 'vitest';
import { getNextSunday } from './next-sunday';

describe('getNextSunday', () => {
  it('returns the same Sunday when now is Sunday', () => {
    const now = new Date(2026, 5, 21); // Sun 21 Jun 2026 (local)
    expect(getNextSunday(now)).toEqual({
      date: '21',
      month: { en: 'Jun', vi: 'Th6' },
    });
  });

  it('returns the upcoming Sunday when now is a weekday', () => {
    const wednesday = new Date(2026, 5, 18); // Wed 18 Jun 2026
    expect(getNextSunday(wednesday)).toEqual({
      date: '21',
      month: { en: 'Jun', vi: 'Th6' },
    });
  });

  it('handles month boundary (Saturday before next month Sunday)', () => {
    const saturday = new Date(2026, 4, 30); // Sat 30 May 2026
    expect(getNextSunday(saturday)).toEqual({
      date: '31',
      month: { en: 'May', vi: 'Th5' },
    });
  });

  it('formats January in EN and VI', () => {
    const monday = new Date(2026, 0, 5); // Mon 5 Jan 2026 → Sun 11 Jan
    expect(getNextSunday(monday)).toEqual({
      date: '11',
      month: { en: 'Jan', vi: 'Th1' },
    });
  });

  it('formats December in EN and VI', () => {
    const friday = new Date(2026, 11, 25); // Fri 25 Dec 2026 → Sun 27 Dec
    expect(getNextSunday(friday)).toEqual({
      date: '27',
      month: { en: 'Dec', vi: 'Th12' },
    });
  });
});