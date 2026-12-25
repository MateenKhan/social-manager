import { vi } from 'vitest';
import type { ActivityEntry, Draft, MediaFile, PostingRules, PostTarget, Schedule, SocialAccount, SocialClient, SocialPost, TargetStatus } from '../src/client/types';

export const account = (id: string, network: string, name = 'Example Studio', more: Partial<SocialAccount> = {}): SocialAccount => ({
  id,
  network,
  name,
  handle: `@${id}`,
  picture: null,
  followers: 1000,
  ready: true,
  problem: null,
  ...more,
});

export const ACCOUNTS: SocialAccount[] = [
  account('ig', 'instagram'),
  account('yt', 'youtube'),
  account('fb', 'facebook', 'Example Page', { ready: false, problem: 'Facebook signed you out.' }),
  account('x1', 'x', 'Example on X'),
  account('pin', 'pinterest'),
  account('tt', 'tiktok'),
  account('li', 'linkedin', 'Sample Person'),
];

export const picture = (id: string, more: Partial<MediaFile> = {}): MediaFile => ({
  id,
  kind: 'image',
  name: `${id}.jpg`,
  mime: 'image/jpeg',
  size: 1000,
  preview: `https://cdn.example/${id}.jpg`,
  width: 800,
  height: 1000,
  seconds: null,
  pages: null,
  ...more,
});

export const target = (accountId: string, status: TargetStatus = 'waiting', more: Partial<PostTarget> = {}): PostTarget => ({
  accountId,
  network: ACCOUNTS.find((entry) => entry.id === accountId)?.network ?? accountId,
  accountName: ACCOUNTS.find((entry) => entry.id === accountId)?.name ?? accountId,
  status,
  options: {},
  url: null,
  problem: null,
  ...more,
});

export const happened = (id: string, kind: ActivityEntry['kind'], more: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id,
  at: '2026-06-10T09:00:00.000Z',
  kind,
  network: 'instagram',
  accountId: 'ig',
  accountName: 'Example Studio',
  postId: '1',
  message: 'A plain reason',
  nextTryAt: null,
  tries: 1,
  reference: `SM-${id}`,
  ...more,
});

export const post = (id: string, publishAt: string | null, more: Partial<SocialPost> = {}): SocialPost => ({
  id,
  text: `Post ${id}`,
  title: null,
  link: null,
  files: [picture(`p-${id}`)],
  targets: [target('ig')],
  publishAt,
  scheduleId: null,
  createdAt: '2026-06-01T08:00:00.000Z',
  results: null,
  ...more,
});

export const schedule = (id: string, more: Partial<Schedule> = {}): Schedule => ({
  id,
  name: `Schedule ${id}`,
  days: [1, 2, 3, 4, 5, 6, 7],
  times: ['09:00'],
  timeZone: 'UTC',
  paused: false,
  repeat: false,
  accountIds: ['ig'],
  ...more,
});

export interface FakeData {
  accounts: SocialAccount[];
  posts: SocialPost[];
  drafts: Draft[];
  schedules: Schedule[];
  activity?: ActivityEntry[];
}

/** A client that keeps everything in memory. Every method is a spy, and any of them can be made to fail. */
export function fakeClient(data: Partial<FakeData> = {}) {
  const held: FakeData = { accounts: ACCOUNTS, posts: [], drafts: [], schedules: [], ...data };
  let made = 0;
  const client = {
    overview: vi.fn(async () => ({ networks: ['youtube', 'instagram', 'facebook', 'tiktok', 'threads', 'x', 'linkedin', 'linkedin_page', 'pinterest'].map((id) => ({ id, open: id !== 'threads' })), accounts: held.accounts })),
    listPosts: vi.fn(async () => ({ posts: held.posts, next: null })),
    createPost: vi.fn(async (input) => {
      made += 1;
      const created = post(`new${made}`, input.publishAt ?? null, {
        text: input.text,
        title: input.title ?? null,
        files: input.fileIds.map((id: string) => picture(id)),
        targets: input.targets.map((entry: { accountId: string }) => target(entry.accountId, input.publishAt || input.scheduleId ? 'waiting' : 'sending')),
        scheduleId: input.scheduleId ?? null,
      });
      held.posts = [...held.posts, created];
      return { post: created, repeated: false };
    }),
    connect: vi.fn(async () => ({ url: 'https://network.example/login' })),
    disconnect: vi.fn(async () => undefined),
    boards: vi.fn(async () => [{ id: 'b1', name: 'Wardrobe ideas' }, { id: 'b2', name: 'Small rooms' }]),
    postingRules: vi.fn(async (): Promise<PostingRules> => ({ audiences: ['everyone', 'friends', 'only_me'], comments: true, duet: false, stitch: true, maxSeconds: 600 })),
    startFile: vi.fn(async (file) => ({ file: picture(`up-${file.name}`, { kind: file.kind, name: file.name, mime: file.mime, size: file.size }), uploadUrl: 'https://store.example/put/1' })),
    uploadFile: vi.fn(async (_upload, _bytes, control) => control.onProgress(1)),
    finishFile: vi.fn(async (id: string) => picture(id)),
    listFiles: vi.fn(async () => [picture('held-1'), picture('held-2'), picture('held-film', { kind: 'video', mime: 'video/mp4', name: 'film.mp4' })]),
    cancelPost: vi.fn(async () => undefined),
    retimePost: vi.fn(async (id: string, publishAt: string) => ({ ...(held.posts.find((entry) => entry.id === id) ?? post(id, publishAt)), publishAt })),
    editPost: vi.fn(async (id: string, edit) => ({ ...(held.posts.find((entry) => entry.id === id) ?? post(id, null)), text: edit.text ?? '' })),
    listDrafts: vi.fn(async () => held.drafts),
    saveDraft: vi.fn(async (input) => ({ ...input, id: input.id ?? `d${(made += 1)}`, updatedAt: '2026-06-01T08:00:00.000Z' })),
    removeDraft: vi.fn(async () => undefined),
    listSchedules: vi.fn(async () => held.schedules),
    createSchedule: vi.fn(async (input) => ({ ...input, id: `s${(made += 1)}`, paused: false })),
    editSchedule: vi.fn(async (id: string, edit) => ({ ...(held.schedules.find((entry) => entry.id === id) ?? schedule(id)), ...edit })),
    deleteSchedule: vi.fn(async () => ({ cancelled: 2 })),
    orderSchedule: vi.fn(async () => undefined),
    listActivity: vi.fn(async (query?: { needsLook?: boolean }) => ({ entries: (held.activity ?? []).filter((entry) => !query?.needsLook || (entry.needsLook ?? entry.kind !== 'posted')), next: null })),
    markActivitySeen: vi.fn(async () => undefined),
    retryTarget: vi.fn(async (id: string, accountId: string) => {
      const before = held.posts.find((entry) => entry.id === id) ?? post(id, null);
      return { ...before, targets: before.targets.map((entry) => (entry.accountId === accountId ? { ...entry, status: 'sending' as const, nextTryAt: null } : entry)) };
    }),
    confirmTarget: vi.fn(async (id: string, accountId: string) => {
      const before = held.posts.find((entry) => entry.id === id) ?? post(id, null);
      return { ...before, targets: before.targets.map((entry) => (entry.accountId === accountId ? { ...entry, status: 'posted' as const } : entry)) };
    }),
    notices: vi.fn(async () => ({ failed: true, posted: false })),
    saveNotices: vi.fn(async (notices: { failed: boolean; posted: boolean }) => notices),
    accountPage: vi.fn(async () => ({ profile: { name: 'Example Studio', handle: '@example', picture: null, bio: null, followers: 8240, following: null, posts: null, url: 'https://example.com/instagram' }, posts: [], next: null, note: null })),
  } satisfies SocialClient;
  return client;
}

export const flush = async (times = 5) => {
  for (let index = 0; index < times; index += 1) await Promise.resolve();
};
