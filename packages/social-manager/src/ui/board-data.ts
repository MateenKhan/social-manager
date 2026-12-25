import { useEffect, useMemo, useState } from 'react';
import type { Schedule, SocialPost } from '../client/types';
import { type BoardEntry, boardEntries, hoursFor } from '../logic/board';
import { type FreeSlot, freeSlots } from '../logic/schedule';
import { addDays, dayKey, MINUTE, minutesOfDay, startOfDay } from '../logic/time';

export interface BoardDay {
  date: Date;
  key: string;
  /** Days from today: 0 is today, -1 yesterday. */
  offset: number;
  entries: BoardEntry[];
  slots: FreeSlot[];
}

export interface BoardData {
  days: BoardDay[];
  firstHour: number;
  lastHour: number;
  now: Date;
}

/** The clock, read again every minute, so the now-line and the past days stay right. */
export function useNow(clock: () => Date): Date {
  const [now, setNow] = useState(clock);
  useEffect(() => {
    const timer = setInterval(() => setNow(clock()), MINUTE);
    return () => clearInterval(timer);
  }, [clock]);
  return now;
}

/** Seven days from `offset` days after today, each with its posts and the free times of the schedules. */
export function useBoardData(posts: readonly SocialPost[], schedules: readonly Schedule[], offset: number, now: Date): BoardData {
  return useMemo(() => {
    const today = startOfDay(now);
    const from = addDays(today, offset);
    const to = addDays(from, 7);
    const entries = boardEntries(posts, schedules, from, to, now);
    const slots = freeSlots(
      schedules,
      entries.map((entry) => entry.at),
      from,
      to,
      now,
    );
    const days: BoardDay[] = Array.from({ length: 7 }, (_, index) => {
      const date = addDays(from, index);
      return { date, key: dayKey(date), offset: offset + index, entries: [], slots: [] };
    });
    const byKey = new Map(days.map((day) => [day.key, day]));
    for (const entry of entries) byKey.get(dayKey(entry.at))?.entries.push(entry);
    for (const slot of slots) byKey.get(dayKey(slot.at))?.slots.push(slot);
    const minutes = [...entries.map((entry) => minutesOfDay(entry.at)), ...slots.map((slot) => minutesOfDay(slot.at))];
    const hours = hoursFor(minutes);
    return { days, firstHour: hours.first, lastHour: hours.last, now };
  }, [posts, schedules, offset, now]);
}
