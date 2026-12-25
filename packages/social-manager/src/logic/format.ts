import { daysBetween } from './time';

/** 12500 reads "12.5k", 1200000 reads "1.2m"; smaller numbers keep every digit. */
export function compactNumber(value: number, locale?: string): string {
  const short = (scaled: number, unit: string) => `${scaled.toFixed(1).replace(/\.0$/, '')}${unit}`;
  if (value >= 1_000_000) return short(value / 1_000_000, 'm');
  if (value >= 10_000) return short(value / 1000, 'k');
  return value.toLocaleString(locale);
}

export interface DayWords {
  today: string;
  tomorrow: string;
  yesterday: string;
}

/** "Today", "Tomorrow", "Yesterday", or a short date such as "Wed 14 Jan". */
export function dayWord(date: Date, now: Date, words: DayWords, locale?: string): string {
  const away = daysBetween(now, date);
  if (away === 0) return words.today;
  if (away === 1) return words.tomorrow;
  if (away === -1) return words.yesterday;
  return date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
}

export function durationWords(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/** Only https addresses are ever given to the browser as a link or a picture. */
export function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * The address of a picture or video the browser may load: https, a file the
 * person just chose (shown from memory), or one from the page's own site.
 * Everything else, such as a data: address, is refused.
 */
export function safePicture(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith('blob:')) return value;
  const absolute = safeUrl(value);
  if (absolute || typeof location === 'undefined') return absolute;
  try {
    const url = new URL(value, location.href);
    return url.origin === location.origin && (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : null;
  } catch {
    return null;
  }
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : [parts[0]];
  return letters.map((part) => [...(part ?? '')][0] ?? '').join('').toUpperCase();
}
