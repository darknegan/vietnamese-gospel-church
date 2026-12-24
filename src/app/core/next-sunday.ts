import { Localized } from './i18n.types';

const EN_MONTH_ABBREV = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export interface NextSundayParts {
  readonly date: string;
  readonly month: Localized;
}

/** Calendar day of the next Sunday to feature (today when `now` is Sunday). */
export function getNextSunday(now: Date = new Date()): NextSundayParts {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  const candidate = new Date(year, month, day);

  const dayOfWeek = candidate.getDay();
  if (dayOfWeek !== 0) {
    candidate.setDate(candidate.getDate() + (7 - dayOfWeek));
  }

  const sundayMonth = candidate.getMonth();
  return {
    date: String(candidate.getDate()),
    month: {
      en: EN_MONTH_ABBREV[sundayMonth],
      vi: `Th${sundayMonth + 1}`,
    },
  };
}