import type { Draft, DraftInput, MediaFile, MediaKind, PostEdit, PostingRules, PostInput, ScheduleInput, SocialAccount, SocialPost, TargetOptions } from '../client/types';
import { mediaKindFor, roomFor } from './files';
import { lengthFor, type PostKind, rulesFor } from './networks';
import { kindOfFiles } from './posts';
import { nextOccurrence, presetOfRule, type RepeatPreset, ruleOfPreset, tidyRule } from './schedule';
import { clockTime, dateOfField, fieldValue, isClockTime, minutesOfDay, weekdayOf } from './time';

export interface DraftFile {
  /** Stays the same from choosing the file to the end of its upload. */
  key: string;
  kind: MediaKind;
  name: string;
  mime: string;
  size: number;
  /** A picture to show now: one made in the browser while uploading, the stored one after. */
  preview: string | null;
  source: string | null;
  width: number | null;
  height: number | null;
  seconds: number | null;
  pages: number | null;
  /** `held` is measured and shown, and waits for an account before it is uploaded. */
  state: 'held' | 'uploading' | 'done' | 'failed';
  /** 0 to 1 */
  progress: number;
  stored: MediaFile | null;
}

export interface ComposerDraft {
  /** One per draft. It goes with every attempt to send, so a second press or a retry cannot post twice. */
  requestId: string;
  /** The saved draft this came from, if any. */
  draftId: string | null;
  /** The waiting post being edited, if any. */
  postId: string | null;
  accountIds: string[];
  kind: PostKind;
  text: string;
  title: string;
  link: string;
  files: DraftFile[];
  options: Record<string, TargetOptions>;
  /** The value of the day and time field, on the computer's own clock. */
  when: string;
  preset: RepeatPreset;
  days: number[];
  times: string[];
  /** Set when the post fills a free time of a schedule. */
  scheduleId: string | null;
  /**
   * The schedule an earlier try made for this repeat before its post failed,
   * and what it was made from. The next try uses it again instead of making
   * a second one.
   */
  madeSchedule: { id: string; from: string } | null;
}

export function newRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Tomorrow at ten, the time the design opens a new post with. */
export function defaultWhen(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 10, 0);
}

export function emptyDraft(now: Date, start: Partial<ComposerDraft> = {}): ComposerDraft {
  return {
    requestId: newRequestId(),
    draftId: null,
    postId: null,
    accountIds: [],
    kind: 'photo',
    text: '',
    title: '',
    link: '',
    files: [],
    options: {},
    when: fieldValue(defaultWhen(now)),
    preset: 'once',
    days: [],
    times: [],
    scheduleId: null,
    madeSchedule: null,
    ...start,
  };
}

export function fileOfStored(stored: MediaFile): DraftFile {
  return {
    key: stored.id,
    kind: stored.kind,
    name: stored.name,
    mime: stored.mime,
    size: stored.size,
    preview: stored.preview,
    source: stored.source ?? null,
    width: stored.width,
    height: stored.height,
    seconds: stored.seconds,
    pages: stored.pages,
    state: 'done',
    progress: 1,
    stored,
  };
}

export function draftOfSaved(saved: Draft, now: Date): ComposerDraft {
  return emptyDraft(now, {
    draftId: saved.id,
    accountIds: [...saved.accountIds],
    kind: kindOfFiles(saved.files),
    text: saved.text,
    title: saved.title,
    link: saved.link,
    files: saved.files.map(fileOfStored),
  });
}

export function draftOfPost(post: SocialPost, now: Date): ComposerDraft {
  const targets = post.targets.filter((target) => target.status !== 'cancelled');
  return emptyDraft(now, {
    postId: post.id,
    accountIds: targets.map((target) => target.accountId),
    kind: kindOfFiles(post.files),
    text: post.text,
    title: post.title ?? '',
    link: post.link ?? '',
    files: post.files.map(fileOfStored),
    options: Object.fromEntries(targets.map((target) => [target.accountId, target.options])),
    when: fieldValue(post.publishAt ? new Date(post.publishAt) : defaultWhen(now)),
    scheduleId: post.scheduleId,
  });
}

export function savedOfDraft(draft: ComposerDraft): DraftInput {
  return {
    ...(draft.draftId ? { id: draft.draftId } : {}),
    text: draft.text,
    title: draft.title,
    link: draft.link,
    files: draft.files.flatMap((file) => (file.stored ? [file.stored] : [])),
    accountIds: [...draft.accountIds],
  };
}

/** Changing the kind keeps the files that still fit it. */
export function withKind(draft: ComposerDraft, kind: PostKind): ComposerDraft {
  const keep = kind === 'text' ? [] : draft.files.filter((file) => file.kind === mediaKindFor(kind));
  return { ...draft, kind, files: keep };
}

/** Picking a repeat sets its days and times from the day and time already chosen. */
export function withPreset(draft: ComposerDraft, preset: RepeatPreset): ComposerDraft {
  if (preset === 'once') return { ...draft, preset, days: [], times: [] };
  const when = dateOfField(draft.when) ?? new Date();
  const rule = ruleOfPreset(preset, { weekday: weekdayOf(when), time: clockTime(minutesOfDay(when)) }, { days: draft.days });
  return { ...draft, preset, days: rule.days, times: rule.times };
}

export function withDay(draft: ComposerDraft, day: number): ComposerDraft {
  if (draft.preset === 'week') return { ...draft, days: [day] };
  const days = draft.days.includes(day) ? draft.days.filter((entry) => entry !== day) : [...draft.days, day];
  return { ...draft, days: days.sort((a, b) => a - b) };
}

/** A new time of day for a repeat that has one time. The day field keeps its day, for when the repeat is taken off again. */
export function withTime(draft: ComposerDraft, time: string): ComposerDraft {
  if (!isClockTime(time) || draft.times.length !== 1) return draft;
  const when = `${draft.when.slice(0, 10)}T${time}`;
  return { ...draft, times: [time], when: dateOfField(when) ? when : draft.when };
}

/**
 * When a repeat goes out the first time: its first time after now. A
 * schedule has no first day of its own, so this is said on screen instead
 * of a day field that would be ignored.
 */
export function firstRepeatTime(draft: Pick<ComposerDraft, 'preset' | 'days' | 'times'>, timeZone: string, now: Date): Date | null {
  if (draft.preset === 'once' || draft.days.length === 0 || draft.times.length === 0) return null;
  return nextOccurrence(tidyRule({ days: draft.days, times: draft.times, timeZone }), now);
}

/**
 * A post that fills a free time of a schedule goes into the schedule only
 * when that time is the first one nothing waits for, as a host puts it
 * there. A later free time becomes the post's own time, or it would go out
 * earlier than the person chose.
 */
export function settleSlot(draft: ComposerDraft, firstFree: Date | null): ComposerDraft {
  if (!draft.scheduleId) return draft;
  const when = dateOfField(draft.when);
  return when && firstFree && when.getTime() === firstFree.getTime() ? draft : { ...draft, scheduleId: null };
}

/** A new day and time also moves the time of a repeat that has one time a day. */
export function withWhen(draft: ComposerDraft, when: string): ComposerDraft {
  const date = dateOfField(when);
  if (!date || draft.preset === 'once' || draft.times.length !== 1) return { ...draft, when };
  return { ...draft, when, times: [clockTime(minutesOfDay(date))] };
}

export type DraftProblem =
  | { code: 'no_account' }
  | { code: 'not_ready'; accountId: string }
  | { code: 'no_words' }
  | { code: 'needs_media'; networks: string[] }
  | { code: 'video_only'; networks: string[] }
  | { code: 'no_documents'; networks: string[] }
  | { code: 'too_long'; network: string; over: number }
  | { code: 'title_needed'; network: string }
  | { code: 'title_too_long'; network: string; over: number }
  | { code: 'board_needed'; accountId: string }
  | { code: 'audience_needed'; accountId: string }
  | { code: 'too_many_pictures'; network: string; most: number }
  | { code: 'video_too_long'; network: string; seconds: number }
  | { code: 'link_not_https' }
  | { code: 'uploading' }
  | { code: 'upload_failed' }
  | { code: 'time_passed' }
  | { code: 'no_day' };

export interface DraftCheck {
  accounts: readonly SocialAccount[];
  /** What each account allows, when the host could say. */
  rules?: Readonly<Record<string, PostingRules | undefined>>;
  now: Date;
  /** "now" skips the checks on the day and time. */
  mode: 'plan' | 'now';
}

const names = (ids: string[]) => [...new Set(ids)];

/** Everything that stops a draft from being sent, in the order a person would fix it. */
export function problemsOf(draft: ComposerDraft, check: DraftCheck): DraftProblem[] {
  const problems: DraftProblem[] = [];
  const chosen = draft.accountIds.flatMap((id) => check.accounts.find((account) => account.id === id) ?? []);
  if (chosen.length === 0) return [{ code: 'no_account' }];
  for (const account of chosen) if (!account.ready) problems.push({ code: 'not_ready', accountId: account.id });

  const kind = draft.kind;
  const files = kind === 'text' ? [] : draft.files;
  if (files.some((file) => file.state === 'uploading')) problems.push({ code: 'uploading' });
  if (files.some((file) => file.state === 'failed')) problems.push({ code: 'upload_failed' });
  const empty = files.length === 0;
  if (empty && draft.text.trim() === '') problems.push({ code: 'no_words' });

  const networks = chosen.map((account) => account.network);
  const needMedia = names(networks.filter((id) => empty && !rulesFor(id).kinds.includes('text')));
  if (needMedia.length > 0) problems.push({ code: 'needs_media', networks: needMedia });
  if (!empty) {
    const videoOnly = names(networks.filter((id) => kind !== 'video' && rulesFor(id).kinds.length === 1 && rulesFor(id).kinds[0] === 'video'));
    if (videoOnly.length > 0) problems.push({ code: 'video_only', networks: videoOnly });
    const noDocuments = names(networks.filter((id) => kind === 'document' && !rulesFor(id).kinds.includes('document')));
    if (noDocuments.length > 0) problems.push({ code: 'no_documents', networks: noDocuments });
  }

  const seen = new Set<string>();
  for (const account of chosen) {
    const rules = rulesFor(account.network);
    const options = draft.options[account.id] ?? {};
    if (!seen.has(account.network)) {
      seen.add(account.network);
      const over = lengthFor(rules.counting, draft.text) - rules.textMax;
      if (over > 0) problems.push({ code: 'too_long', network: account.network, over });
      if (rules.title === 'needed' && draft.title.trim() === '') problems.push({ code: 'title_needed', network: account.network });
      const titleOver = rules.title === 'unused' ? 0 : [...draft.title].length - rules.titleMax;
      if (titleOver > 0) problems.push({ code: 'title_too_long', network: account.network, over: titleOver });
      if (kind === 'photo' && files.length > roomFor('photo', rules.pictures) && rules.kinds.includes('photo')) {
        problems.push({ code: 'too_many_pictures', network: account.network, most: rules.pictures });
      }
    }
    if (rules.asks.includes('board') && !options.board) problems.push({ code: 'board_needed', accountId: account.id });
    if (rules.asks.includes('audience') && !options.audience) problems.push({ code: 'audience_needed', accountId: account.id });
    const longest = check.rules?.[account.id]?.maxSeconds ?? null;
    const seconds = files.find((file) => file.kind === 'video')?.seconds ?? null;
    if (longest !== null && seconds !== null && seconds > longest) problems.push({ code: 'video_too_long', network: account.network, seconds: longest });
  }

  if (draft.link.trim() !== '' && !/^https:\/\/\S+$/i.test(draft.link.trim())) problems.push({ code: 'link_not_https' });
  if (draft.preset !== 'once' && draft.days.length === 0) problems.push({ code: 'no_day' });
  // A repeat has no day of its own: it starts at its first time from now.
  if (check.mode === 'plan' && !draft.scheduleId && draft.preset === 'once') {
    const when = dateOfField(draft.when);
    if (!when || when.getTime() <= check.now.getTime()) problems.push({ code: 'time_passed' });
  }
  return problems;
}

export interface SendPlan {
  /** The posts to make, in order. A repeat makes two when an account cannot repeat. */
  posts: PostInput[];
  /** A schedule to make first, for a post that repeats. Its id then goes into `posts[0].scheduleId`. */
  schedule: ScheduleInput | null;
  /** The accounts that get the post once because their network forbids the same post twice. */
  onceOnly: string[];
}

/**
 * What to send for a draft. A post that repeats becomes a schedule that
 * holds just that post and starts again when it runs out. Accounts whose
 * network forbids the same post twice get it once, at the first time.
 */
export function sendPlan(draft: ComposerDraft, accounts: readonly SocialAccount[], timeZone: string, mode: 'plan' | 'now', scheduleName: string, now: Date): SendPlan {
  const chosen = draft.accountIds.flatMap((id) => accounts.find((account) => account.id === id) ?? []);
  const fileIds = draft.kind === 'text' ? [] : draft.files.flatMap((file) => (file.stored ? [file.stored.id] : []));
  const documentId = draft.kind === 'text' ? undefined : draft.files.find((file) => file.kind === 'document' && file.stored)?.stored?.id;
  const when = dateOfField(draft.when);
  const base = (ids: SocialAccount[], requestId: string): PostInput => ({
    requestId,
    text: draft.text,
    ...(draft.title.trim() ? { title: draft.title.trim() } : {}),
    ...(draft.link.trim() ? { link: draft.link.trim() } : {}),
    fileIds,
    ...(documentId ? { documentId } : {}),
    targets: ids.map((account) => ({ accountId: account.id, options: draft.options[account.id] ?? {} })),
  });
  const timed = (input: PostInput, at = when): PostInput => (mode === 'plan' && at ? { ...input, publishAt: at.toISOString() } : input);

  if (draft.preset === 'once' || mode === 'now') {
    const input = base(chosen, draft.requestId);
    return { posts: [draft.scheduleId && mode === 'plan' ? { ...input, scheduleId: draft.scheduleId } : timed(input)], schedule: null, onceOnly: [] };
  }
  const repeating = chosen.filter((account) => rulesFor(account.network).repeats);
  const once = chosen.filter((account) => !rulesFor(account.network).repeats);
  const posts: PostInput[] = [];
  if (repeating.length > 0) posts.push(base(repeating, draft.requestId));
  // An account that cannot repeat gets the post once, when the repeat goes out the first time.
  if (once.length > 0) posts.push(timed(base(once, `${draft.requestId}:once`), firstRepeatTime(draft, timeZone, now)));
  const rule = tidyRule({ days: draft.days, times: draft.times, timeZone });
  return {
    posts,
    schedule: repeating.length > 0 ? { ...rule, name: scheduleName, repeat: true, accountIds: repeating.map((account) => account.id), single: true } : null,
    onceOnly: once.map((account) => account.id),
  };
}

const STORED_VERSION = 2;
/** More unfinished posts than this are not kept: the oldest goes. */
const MOST_KEPT = 20;

/**
 * What is kept in the browser so that typing survives a reload: the person's
 * own words and choices, and the files that finished uploading. Files still
 * on their way are not kept, as their bytes cannot be.
 */
export function storeDraft(draft: ComposerDraft): string {
  return JSON.stringify({ version: STORED_VERSION, drafts: [forStore(draft)] });
}

function forStore(draft: ComposerDraft): ComposerDraft {
  const files = draft.files.filter((file) => file.state === 'done' && file.stored).map((file) => ({ ...file, preview: file.stored?.preview ?? null }));
  return { ...draft, files };
}

/**
 * Every unfinished post kept in the browser, the one written last first.
 * More than one is kept, so that a post started another way (from a free
 * time, from the page of an account, with files) never takes the place of
 * one that was not finished. Anything that does not look right is dropped,
 * never trusted.
 */
export function keptDrafts(stored: string | null, now: Date): ComposerDraft[] {
  if (!stored) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    if (!isRecord(parsed)) return [];
    // An earlier version kept one post, under `draft`.
    const held = parsed.version === 1 ? [parsed.draft] : parsed.version === STORED_VERSION && Array.isArray(parsed.drafts) ? parsed.drafts : [];
    return held.filter(isRecord).map((raw) => readDraft(raw, now));
  } catch {
    return [];
  }
}

/** What to store once `draft` is kept with the others: it takes the place of its own older copy and stands first. */
export function keepDraft(stored: string | null, draft: ComposerDraft, now: Date): string {
  const others = keptDrafts(stored, now).filter((entry) => entry.requestId !== draft.requestId);
  return JSON.stringify({ version: STORED_VERSION, drafts: [forStore(draft), ...others.map(forStore)].slice(0, MOST_KEPT) });
}

/** What to store once one post is sent or emptied, or null when no other is kept. */
export function dropKept(stored: string | null, requestId: string, now: Date): string | null {
  const others = keptDrafts(stored, now).filter((entry) => entry.requestId !== requestId);
  return others.length === 0 ? null : JSON.stringify({ version: STORED_VERSION, drafts: others.map(forStore) });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

/** The unfinished post written last, or null. */
export function restoreDraft(stored: string | null, now: Date): ComposerDraft | null {
  return keptDrafts(stored, now)[0] ?? null;
}

function readDraft(raw: Record<string, unknown>, now: Date): ComposerDraft {
  const kinds: PostKind[] = ['photo', 'video', 'document', 'text'];
  const presets: RepeatPreset[] = ['once', 'day', 'two', 'three', 'week', 'own'];
  const files = (Array.isArray(raw.files) ? raw.files : []).filter(
    (file): file is DraftFile => isRecord(file) && typeof file.key === 'string' && file.state === 'done' && isRecord(file.stored) && typeof file.stored.id === 'string',
  );
  const days = Array.isArray(raw.days) ? raw.days.filter((day): day is number => typeof day === 'number' && day >= 1 && day <= 7) : [];
  const options = isRecord(raw.options) ? (Object.fromEntries(Object.entries(raw.options).filter(([, value]) => isRecord(value))) as Record<string, TargetOptions>) : {};
  const draft = emptyDraft(now, {
    requestId: typeof raw.requestId === 'string' && raw.requestId ? raw.requestId : newRequestId(),
    draftId: typeof raw.draftId === 'string' ? raw.draftId : null,
    postId: typeof raw.postId === 'string' ? raw.postId : null,
    accountIds: strings(raw.accountIds),
    kind: kinds.includes(raw.kind as PostKind) ? (raw.kind as PostKind) : 'photo',
    text: typeof raw.text === 'string' ? raw.text : '',
    title: typeof raw.title === 'string' ? raw.title : '',
    link: typeof raw.link === 'string' ? raw.link : '',
    files,
    options,
    preset: presets.includes(raw.preset as RepeatPreset) ? (raw.preset as RepeatPreset) : 'once',
    days,
    times: strings(raw.times),
    scheduleId: typeof raw.scheduleId === 'string' ? raw.scheduleId : null,
    madeSchedule: isRecord(raw.madeSchedule) && typeof raw.madeSchedule.id === 'string' && typeof raw.madeSchedule.from === 'string' ? { id: raw.madeSchedule.id, from: raw.madeSchedule.from } : null,
  });
  const when = typeof raw.when === 'string' ? dateOfField(raw.when) : null;
  return when ? { ...draft, when: fieldValue(when) } : draft;
}

/** True when there is something worth keeping. */
export function hasContent(draft: ComposerDraft): boolean {
  return draft.text.trim() !== '' || draft.title.trim() !== '' || draft.link.trim() !== '' || draft.files.length > 0;
}

export { presetOfRule };

const sameWords = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((word, index) => word === b[index]);

/** The same choices whatever order their fields were written in. */
function sameOptions(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => key in right && sameOptions(left[key], right[key]));
}

/**
 * True when the post a host answered is not what was just sent: after a lost
 * answer the person may have changed the words and pressed again, and a host
 * answers a known request id with the post it made the first time. The
 * choices of an account are left out, as a host may add its own to them.
 */
export function differsFrom(made: SocialPost, input: PostInput): boolean {
  const held = made.targets.filter((target) => target.status !== 'cancelled').map((target) => target.accountId);
  return (
    made.text !== input.text ||
    (made.title ?? '') !== (input.title ?? '') ||
    (made.link ?? '') !== (input.link ?? '') ||
    !sameWords(made.files.map((file) => file.id), input.fileIds) ||
    !sameWords([...held].sort(), input.targets.map((target) => target.accountId).sort())
  );
}

/**
 * What a change to a waiting post has to carry. The files and the accounts
 * are sent only when the person changed them: sending them replaces what the
 * server holds, and it may hold more about them than this screen knows.
 */
export function editOf(before: SocialPost | undefined, input: PostInput): PostEdit {
  const edit: PostEdit = { text: input.text, title: input.title ?? null, link: input.link ?? null };
  const held = before?.targets.filter((target) => target.status !== 'cancelled') ?? [];
  const filesSame = before !== undefined && sameWords(before.files.map((file) => file.id), input.fileIds);
  const targetsSame =
    before !== undefined &&
    held.length === input.targets.length &&
    input.targets.every((target, index) => held[index]?.accountId === target.accountId && sameOptions(held[index]?.options ?? {}, target.options ?? {}));
  if (!filesSame) edit.fileIds = input.fileIds;
  if (!targetsSame) edit.targets = input.targets;
  return edit;
}
