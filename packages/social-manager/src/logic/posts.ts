import type { Draft, MediaFile, NetworkId, PostTarget, Schedule, SocialPost, TargetStatus } from '../client/types';
import type { PostKind } from './networks';

/**
 * One word for the whole post, from the states of its accounts. `attention`
 * is a post that is up in one place and not in another, or that may or may
 * not be up: it is never called posted.
 */
export type PostState = 'posted' | 'attention' | 'failed' | 'sending' | 'repeats' | 'schedule' | 'waiting' | 'paused' | 'cancelled';

/** What is wrong with a post on one account. */
export type TargetIssue = 'failed' | 'unsure' | 'retrying';

export function issueOf(target: Pick<PostTarget, 'status' | 'nextTryAt'>): TargetIssue | null {
  if (target.status === 'failed') return 'failed';
  if (target.status === 'unsure') return 'unsure';
  return target.nextTryAt && (target.status === 'waiting' || target.status === 'sending' || target.status === 'processing') ? 'retrying' : null;
}
export type PostFilter = 'all' | 'waiting' | 'posted' | 'failed';

const OPEN: readonly TargetStatus[] = ['waiting', 'paused'];
const BUSY: readonly TargetStatus[] = ['sending', 'processing'];

const LATE_MS = 3_600_000;

/**
 * True while a post is going out or about to: an account is sending, or one
 * is waiting and its time has come. A post that is still waiting an hour
 * after its time is held back by something, so asking for it stops.
 */
export function onItsWay(post: SocialPost, now: Date): boolean {
  const due = (at: string | null | undefined) => {
    const late = at ? now.getTime() - new Date(at).getTime() : Number.NaN;
    return late >= 0 && late <= LATE_MS;
  };
  return post.targets.some((target) => BUSY.includes(target.status) || (target.status === 'waiting' && due(target.nextTryAt ?? post.publishAt)));
}

export function stateOf(post: SocialPost, schedules: readonly Schedule[] = []): PostState {
  const statuses = post.targets.map((target) => target.status);
  const live = statuses.filter((status) => status !== 'cancelled');
  if (live.length === 0) return 'cancelled';
  const issues = post.targets.filter((target) => target.status !== 'cancelled').map(issueOf);
  if (issues.every((issue) => issue === 'failed')) return 'failed';
  const posted = live.some((status) => status === 'posted');
  if (issues.some((issue) => issue === 'failed' || issue === 'unsure') || (posted && issues.some(Boolean))) return 'attention';
  if (live.some((status) => BUSY.includes(status)) || issues.some(Boolean)) return 'sending';
  if (live.every((status) => status === 'posted')) return 'posted';
  if (live.some((status) => status === 'posted')) return 'sending';
  const schedule = post.scheduleId ? schedules.find((entry) => entry.id === post.scheduleId) : undefined;
  if (schedule?.single && schedule.repeat) return 'repeats';
  if (live.every((status) => status === 'paused')) return 'paused';
  return schedule ? 'schedule' : 'waiting';
}

/** A post can still be moved, edited or deleted while every account is waiting. */
export const isOpen = (post: SocialPost): boolean => post.targets.length > 0 && post.targets.every((target) => OPEN.includes(target.status) || target.status === 'cancelled') && post.targets.some((target) => OPEN.includes(target.status));

export function filterOf(state: PostState): Exclude<PostFilter, 'all'> | null {
  if (state === 'posted') return 'posted';
  if (state === 'failed' || state === 'attention') return 'failed';
  return state === 'cancelled' ? null : 'waiting';
}

export interface PostSearch {
  filter: PostFilter;
  accountId: string;
  query: string;
}

const instant = (post: SocialPost) => (post.publishAt ? Date.parse(post.publishAt) : Date.parse(post.createdAt));

/**
 * The posts of the list, in order: what waits first, soonest at the top,
 * then what is done, newest at the top. `times` holds the coming time of
 * posts that wait in a schedule and have no time of their own.
 */
export function listPosts(posts: readonly SocialPost[], schedules: readonly Schedule[], search: PostSearch, times?: ReadonlyMap<string, Date>): SocialPost[] {
  const timeOf = (post: SocialPost): number => (post.publishAt ? Date.parse(post.publishAt) : (times?.get(post.id)?.getTime() ?? instant(post)));
  const needle = search.query.trim().toLowerCase();
  const rows = posts
    .map((post) => ({ post, group: filterOf(stateOf(post, schedules)) }))
    .filter(({ post, group }) => {
      if (group === null) return false;
      if (search.filter !== 'all' && group !== search.filter) return false;
      if (search.accountId && !post.targets.some((target) => target.accountId === search.accountId)) return false;
      return needle === '' || `${post.title ?? ''} ${post.text}`.toLowerCase().includes(needle);
    });
  return rows
    .sort((a, b) => {
      const aDone = a.group === 'waiting' ? 0 : 1;
      const bDone = b.group === 'waiting' ? 0 : 1;
      if (aDone !== bDone) return aDone - bDone;
      return aDone === 0 ? timeOf(a.post) - timeOf(b.post) : timeOf(b.post) - timeOf(a.post);
    })
    .map(({ post }) => post);
}

export function countPosts(posts: readonly SocialPost[], schedules: readonly Schedule[]): Record<PostFilter, number> {
  const counts: Record<PostFilter, number> = { all: 0, waiting: 0, posted: 0, failed: 0 };
  for (const post of posts) {
    const group = filterOf(stateOf(post, schedules));
    if (!group) continue;
    counts.all += 1;
    counts[group] += 1;
  }
  return counts;
}

export function waitingFor(posts: readonly SocialPost[], accountId: string): number {
  return posts.filter((post) => post.targets.some((target) => target.accountId === accountId && OPEN.includes(target.status))).length;
}

export function kindOfFiles(files: readonly Pick<MediaFile, 'kind'>[]): PostKind {
  if (files.some((file) => file.kind === 'video')) return 'video';
  if (files.some((file) => file.kind === 'document')) return 'document';
  return files.length > 0 ? 'photo' : 'text';
}

/** The picture that stands for a post on the board and in lists. */
export const coverOf = (post: Pick<SocialPost, 'files'>): MediaFile | null => post.files.find((file) => file.preview) ?? null;

/** The picture of a file where it is drawn small. */
export const smallPicture = (file: Pick<MediaFile, 'preview' | 'thumb'>): string | null => file.thumb ?? file.preview;

/**
 * The day a saved draft loses its files, when the host keeps them only for a
 * time and that day is near. Null when there is nothing to say.
 */
export function filesGoSoon(draft: Pick<Draft, 'files' | 'filesKeptUntil'>, now: Date, days = 5): Date | null {
  if (draft.files.length === 0 || !draft.filesKeptUntil) return null;
  const until = new Date(draft.filesKeptUntil);
  if (Number.isNaN(until.getTime())) return null;
  return until.getTime() - now.getTime() <= days * 86_400_000 ? until : null;
}

/** The words that name a post where there is room for one line. */
export const headlineOf = (post: Pick<SocialPost, 'title' | 'text'>): string => post.title?.trim() || post.text.trim().split('\n')[0] || '';

export const networksOf = (post: Pick<SocialPost, 'targets'>): NetworkId[] => [...new Set(post.targets.filter((target) => target.status !== 'cancelled').map((target) => target.network))];
