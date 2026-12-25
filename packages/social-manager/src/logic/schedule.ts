import type { Schedule, ScheduleRule } from '../client/types';
import { clockTime, DAY, instantOf, isClockTime, isTimeZone, MINUTE, minutesOf, wallTime } from './time';

export type RepeatPreset = 'once' | 'day' | 'two' | 'three' | 'week' | 'own';
export type SchedulePreset = Exclude<RepeatPreset, 'once' | 'own'>;

export const EVERY_DAY: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
export const TWICE: readonly string[] = ['09:00', '18:00'];
export const THRICE: readonly string[] = ['08:00', '13:00', '19:00'];
export const SCHEDULE_PRESETS: readonly SchedulePreset[] = ['day', 'two', 'three', 'week'];
export const REPEAT_PRESETS: readonly RepeatPreset[] = ['once', 'day', 'two', 'three', 'week', 'own'];

const sorted = (days: readonly number[]) => [...new Set(days)].filter((day) => day >= 1 && day <= 7).sort((a, b) => a - b);
const sortedTimes = (times: readonly string[]) => [...new Set(times.filter(isClockTime))].sort();

export function validRule(rule: ScheduleRule): boolean {
  return sorted(rule.days).length > 0 && sortedTimes(rule.times).length > 0 && isTimeZone(rule.timeZone);
}

/**
 * The days and times a preset stands for. `weekday` and `time` are those of
 * the moment the person picked; `keep` is what they had chosen before, so
 * that switching presets does not throw their days away.
 */
export function ruleOfPreset(
  preset: Exclude<RepeatPreset, 'once'>,
  picked: { weekday: number; time: string },
  keep?: { days: readonly number[] },
): { days: number[]; times: string[] } {
  if (preset === 'two') return { days: [...EVERY_DAY], times: [...TWICE] };
  if (preset === 'three') return { days: [...EVERY_DAY], times: [...THRICE] };
  if (preset === 'day') return { days: [...EVERY_DAY], times: [picked.time] };
  const kept = sorted(keep?.days ?? []);
  if (preset === 'week') return { days: [kept.length === 1 ? (kept[0] ?? picked.weekday) : picked.weekday], times: [picked.time] };
  return { days: kept.length > 0 && kept.length < 7 ? kept : [picked.weekday], times: [picked.time] };
}

export function presetOfRule(rule: Pick<ScheduleRule, 'days' | 'times'>): Exclude<RepeatPreset, 'once'> {
  const days = sorted(rule.days);
  if (days.length === 7) return rule.times.length === 2 ? 'two' : rule.times.length === 3 ? 'three' : 'day';
  return days.length === 1 ? 'week' : 'own';
}

/** Every instant in [from, to) at which the rule fires, oldest first. */
export function occurrences(rule: ScheduleRule, from: Date, to: Date): Date[] {
  if (!validRule(rule) || to.getTime() <= from.getTime()) return [];
  const days = new Set(sorted(rule.days));
  const times = sortedTimes(rule.times).map(minutesOf);
  const found = new Set<number>();
  const first = wallTime(from.getTime() - DAY, rule.timeZone);
  const span = Math.ceil((to.getTime() - from.getTime()) / DAY) + 3;
  for (let step = 0; step < span; step += 1) {
    // Noon keeps the walk on the right calendar day on days that are 23 or 25 hours long.
    const noon = Date.UTC(first.year, first.month - 1, first.day + step, 12);
    const date = new Date(noon);
    const weekday = ((date.getUTCDay() + 6) % 7) + 1;
    if (!days.has(weekday)) continue;
    for (const minutes of times) {
      const instant = instantOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), minutes, rule.timeZone).getTime();
      if (instant >= from.getTime() && instant < to.getTime()) found.add(instant);
    }
  }
  return [...found].sort((a, b) => a - b).map((instant) => new Date(instant));
}

export function nextOccurrence(rule: ScheduleRule, after: Date): Date | null {
  return occurrences(rule, new Date(after.getTime() + 1), new Date(after.getTime() + 8 * DAY))[0] ?? null;
}

export interface FreeSlot {
  schedule: Schedule;
  at: Date;
}

/**
 * The times of running schedules that nothing is planned near. `taken` holds
 * the instants of posts already on the board; a slot within `clearMinutes` of
 * one is left out, as the board would draw them on top of each other.
 */
export function freeSlots(schedules: readonly Schedule[], taken: readonly Date[], from: Date, to: Date, now: Date, clearMinutes = 100): FreeSlot[] {
  const start = new Date(Math.max(from.getTime(), now.getTime() + 1));
  const busy = taken.map((date) => date.getTime());
  const slots: FreeSlot[] = [];
  for (const schedule of schedules) {
    if (schedule.paused || schedule.single) continue;
    for (const at of occurrences(schedule, start, to)) {
      const near = busy.some((instant) => Math.abs(instant - at.getTime()) < clearMinutes * MINUTE);
      const twice = slots.some((slot) => Math.abs(slot.at.getTime() - at.getTime()) < clearMinutes * MINUTE);
      if (!near && !twice) slots.push({ schedule, at });
    }
  }
  return slots.sort((a, b) => a.at.getTime() - b.at.getTime());
}

export interface ScheduleWords {
  everyDay: string;
  /** "Every {days}" */
  every: (days: string) => string;
  /** "{days} at {times}" */
  at: (days: string, times: string) => string;
  dayNames: readonly string[];
  dayShort: readonly string[];
  listJoin: string;
}

/** "Every Wed, Fri at 10:00", in the host's words. */
export function sentenceOf(rule: Pick<ScheduleRule, 'days' | 'times'>, words: ScheduleWords): string {
  const days = sorted(rule.days);
  const names = days.length === 1 ? (words.dayNames[(days[0] ?? 1) - 1] ?? '') : days.map((day) => words.dayShort[day - 1] ?? '').join(words.listJoin);
  const when = days.length === 7 ? words.everyDay : words.every(names);
  return words.at(when, sortedTimes(rule.times).join(words.listJoin));
}

/** A rule with tidy days and times, ready to send. */
export function tidyRule(rule: ScheduleRule): ScheduleRule {
  return { days: sorted(rule.days), times: sortedTimes(rule.times), timeZone: rule.timeZone };
}

export const timeOfMinutes = clockTime;
