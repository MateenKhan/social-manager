import type { Schedule, SocialPost } from '../client/types';
import { isOpen } from './posts';
import { occurrences } from './schedule';
import { DAY } from './time';

export interface BoardEntry {
  /** Unique on the board, also for the same post shown more than once. */
  key: string;
  post: SocialPost;
  at: Date;
  /**
   * True for a time the post will go out again later. A ghost is drawn
   * lighter and cannot be dragged: it has no time of its own to change.
   */
  ghost: boolean;
  /** True when the time comes from a schedule, not from the post itself. */
  fromSchedule: boolean;
}

const MAX_AHEAD = 90 * DAY;

/** The order in which the waiting posts of a schedule go out. */
export const byQueue = (a: SocialPost, b: SocialPost): number =>
  (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** The posts still waiting in a schedule, first to go out first. */
export const queueOf = (posts: readonly SocialPost[], scheduleId: string): SocialPost[] => posts.filter((post) => post.scheduleId === scheduleId && isOpen(post)).sort(byQueue);

const isLive = (post: SocialPost): boolean => post.targets.some((target) => target.status !== 'cancelled');

/** The waiting posts of a schedule that have no time of their own, and the times they take one after the other. */
function lineOf(schedule: Schedule, queue: readonly SocialPost[], now: Date, end: Date): { untimed: SocialPost[]; times: Date[]; held: number[] } {
  const held = queue.map((post) => Date.parse(post.publishAt ?? '')).filter((time) => !Number.isNaN(time));
  const untimed = queue.filter((post) => !post.publishAt);
  return { untimed, times: occurrences(schedule, new Date(Math.max(now.getTime(), ...held) + 1), end), held };
}

/**
 * The time a new post put in the schedule would get: the first one nothing
 * waits for. Null when that cannot be said for certain: the schedule is
 * paused, or one of its earlier times stands empty in front of a post with a
 * time of its own, where one host would fill the gap and another would not.
 */
export function nextQueueTime(schedule: Schedule, posts: readonly SocialPost[], now: Date): Date | null {
  if (schedule.paused) return null;
  const { untimed, times, held } = lineOf(schedule, queueOf(posts.filter(isLive), schedule.id), now, new Date(now.getTime() + MAX_AHEAD));
  const last = Math.max(now.getTime(), ...held);
  const gap = occurrences(schedule, new Date(now.getTime() + 1), new Date(last + 1)).some((at) => !held.includes(at.getTime()));
  return gap ? null : (times[untimed.length] ?? null);
}

/**
 * Where each post stands between `from` and `to`.
 *
 * A post with a time of its own stands there. Posts waiting in a schedule
 * without a time take the schedule's coming times in order. A schedule that
 * repeats one post shows that post again, as a ghost, at every time after
 * its first. The later times of other schedules stay free, to be filled.
 */
export function boardEntries(posts: readonly SocialPost[], schedules: readonly Schedule[], from: Date, to: Date, now: Date): BoardEntry[] {
  const entries: BoardEntry[] = [];
  const inside = (at: Date) => at.getTime() >= from.getTime() && at.getTime() < to.getTime();
  const live = posts.filter(isLive);
  for (const post of live) {
    if (!post.publishAt) continue;
    const at = new Date(post.publishAt);
    if (!Number.isNaN(at.getTime()) && inside(at)) entries.push({ key: post.id, post, at, ghost: false, fromSchedule: false });
  }
  const end = new Date(Math.min(to.getTime(), now.getTime() + MAX_AHEAD));
  for (const schedule of schedules) {
    if (schedule.paused) continue;
    const queue = queueOf(live, schedule.id);
    if (queue.length === 0) continue;
    const { untimed, times } = lineOf(schedule, queue, now, end);
    for (const [index, at] of times.entries()) {
      const waiting = untimed[index];
      if (waiting) {
        if (inside(at)) entries.push({ key: waiting.id, post: waiting, at, ghost: false, fromSchedule: true });
        continue;
      }
      if (!schedule.repeat || !schedule.single) break;
      const again = queue[(index - untimed.length) % queue.length];
      if (again && inside(at)) entries.push({ key: `${again.id}@${at.getTime()}`, post: again, at, ghost: true, fromSchedule: true });
    }
  }
  return entries.sort((a, b) => a.at.getTime() - b.at.getTime() || a.key.localeCompare(b.key));
}

/** The first and last hour the board must show so that nothing falls outside it. */
export function hoursFor(minutes: readonly number[], first = 7, last = 21): { first: number; last: number } {
  let low = first;
  let high = last;
  for (const minute of minutes) {
    low = Math.min(low, Math.floor(minute / 60));
    high = Math.max(high, Math.min(23, Math.floor(minute / 60) + 1));
  }
  return { first: Math.max(0, low), last: Math.min(23, high) };
}
