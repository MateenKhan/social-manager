import { boardEntries } from '@jugaaadi/social-manager/logic';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoClient, sampleData } from '../src/demo-client';

// Every hour of a whole week, and the half hours: the sample has to be honest whenever the page is opened.
const MOMENTS = Array.from({ length: 7 * 48 }, (_, index) => new Date(2026, 5, 8, 0, index * 30 + 7));
const DAY = 86_400_000;
const hourOf = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()} ${date.getHours()}h`;

describe('the sample posts, whenever the demo is opened', () => {
  it('never has a waiting post in the past, nor one that went out in the future', () => {
    for (const now of MOMENTS) {
      for (const post of sampleData(40, now).posts) {
        if (!post.publishAt) continue;
        const at = new Date(post.publishAt);
        const waits = post.targets.every((target) => target.status === 'waiting' && !target.nextTryAt);
        if (waits) expect(at.getTime(), `${post.text} waits, opened ${now}`).toBeGreaterThan(now.getTime());
        else expect(at.getTime(), `${post.text} is out, opened ${now}`).toBeLessThanOrEqual(now.getTime());
      }
    }
  });

  it('never tries again in the past', () => {
    for (const now of MOMENTS) {
      const { posts, activity } = sampleData(0, now);
      const tries = [...posts.flatMap((post) => post.targets.map((target) => target.nextTryAt)), ...activity.map((entry) => entry.nextTryAt)].filter((at) => at != null);
      expect(tries.length).toBeGreaterThan(0);
      for (const at of tries) expect(Date.parse(at)).toBeGreaterThan(now.getTime());
      for (const entry of activity) expect(Date.parse(entry.at)).toBeLessThanOrEqual(now.getTime());
    }
  });

  it('puts no two posts in the same hour of the plan, schedules included', () => {
    for (const now of MOMENTS) {
      const { posts, schedules } = sampleData(0, now);
      const entries = boardEntries(posts, schedules, new Date(now.getTime() - 8 * DAY), new Date(now.getTime() + 8 * DAY), now);
      expect(entries.length).toBeGreaterThan(12);
      const hours = entries.map((entry) => hourOf(entry.at));
      const twice = hours.filter((hour, index) => hours.indexOf(hour) !== index);
      expect(twice, `opened ${now}`).toEqual([]);
      for (const entry of entries) if (entry.fromSchedule) expect(entry.at.getTime()).toBeGreaterThan(now.getTime());
    }
  });

  it('shows each kind of trouble once at least, and links only to example.com', () => {
    const { posts, activity, accounts } = sampleData(0, MOMENTS[20] ?? new Date());
    expect([...new Set(activity.map((entry) => entry.kind))].sort()).toEqual(['failed', 'posted', 'reconnect', 'retrying', 'unsure']);
    const links = [...accounts.map((account) => account.url), ...posts.flatMap((post) => post.targets.map((target) => target.url))].filter((url) => url != null);
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) expect(new URL(link).hostname).toBe('example.com');
  });
});

describe('signing in again in the demo', () => {
  beforeEach(() => vi.stubGlobal('navigator', { onLine: true }));
  afterEach(() => vi.unstubAllGlobals());

  it('can start with nothing connected, and an account is there once its network is connected', async () => {
    const client = createDemoClient({ now: MOMENTS[20], empty: true });
    const before = await client.overview();
    expect(before.accounts).toEqual([]);
    expect(before.networks.length).toBe(9);
    expect((await client.listPosts({})).posts).toEqual([]);
    client.finishConnect((await client.connect?.('instagram', '/'))?.url ?? '');
    expect((await client.overview()).accounts.map((account) => account.network)).toEqual(['instagram']);
  });

  it('makes the account ready and sends nothing: the post that did not go out waits for Send again', async () => {
    const client = createDemoClient({ now: MOMENTS[20] });
    const failedOnes = async () => (await client.listPosts({})).posts.flatMap((post) => post.targets.filter((target) => target.status === 'failed').map((target) => `${post.id} ${target.accountId}`));
    const before = await failedOnes();
    expect(before.length).toBeGreaterThan(0);
    const out = (await client.overview()).accounts.filter((account) => !account.ready);
    expect(out.map((account) => account.network)).toEqual(['facebook']);
    client.finishConnect((await client.connect?.('facebook', '/'))?.url ?? '');
    expect((await client.overview()).accounts.filter((account) => !account.ready)).toEqual([]);
    expect(await failedOnes()).toEqual(before);
    const [postId, accountId] = (before[0] ?? '').split(' ');
    const sent = await client.retryTarget?.(postId ?? '', accountId ?? '');
    expect(sent?.targets.find((target) => target.accountId === accountId)?.status).toBe('posted');
  });
});

describe('the pictures of the sample', () => {
  beforeEach(() => vi.stubGlobal('navigator', { onLine: true }));
  afterEach(() => vi.unstubAllGlobals());

  it('are all files of the demo, drawn by the script: every one that is named exists', async () => {
    // The names of the files in the folder, without reading them.
    const kept = Object.keys(import.meta.glob('../public/m/*')).map((path) => path.slice(path.lastIndexOf('/') + 1));
    const client = createDemoClient({ now: MOMENTS[20] });
    const { posts, drafts, accounts } = sampleData(12, MOMENTS[20] ?? new Date());
    const named = new Set<string>();
    for (const file of [...posts, ...drafts].flatMap((entry) => entry.files)) for (const path of [file.preview, file.thumb, file.source]) if (path) named.add(path);
    for (const account of accounts) {
      if (account.picture) named.add(account.picture);
      const page = await client.accountPage?.(account.id);
      for (const post of page?.posts ?? []) if (post.picture) named.add(post.picture);
    }
    for (const file of (await client.listFiles?.()) ?? []) for (const path of [file.preview, file.thumb]) if (path) named.add(path);
    expect(named.size).toBeGreaterThan(20);
    for (const path of named) {
      expect(path, 'a file of the demo, not an address').toMatch(/^m\/[\w-]+\.(svg|webm)$/);
      expect(kept, `${path} exists`).toContain(path.slice(2));
    }
    expect(kept.filter((name) => !/\.svg$/.test(name))).toEqual(['film.webm']);
    expect(kept.filter((name) => !named.has(`m/${name}`))).toEqual([]);
  });
});
