import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from '../../src/client/types';
import { readWithRetries, RETRY_WAITS_MS } from '../../src/state/resource';
import { ManagerStore } from '../../src/state/store';
import { fakeClient, happened, post, target } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);

async function started(client = fakeClient(), options = {}) {
  const store = new ManagerStore(client, { now: () => NOW, undoMs: 5000, navigate: vi.fn(), locale: 'en-GB', onError: vi.fn(), ...options });
  const stop = store.start();
  await vi.advanceTimersByTimeAsync(0);
  return { store, client, stop };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('reads are asked again, writes are not', () => {
  it('asks a failed read twice more, with a longer wait each time', async () => {
    const run = vi.fn().mockRejectedValueOnce(new ClientError('failed', 'down')).mockRejectedValueOnce(new Error('network')).mockResolvedValue('there');
    const answer = readWithRetries(run, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RETRY_WAITS_MS[0] ?? 0);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync((RETRY_WAITS_MS[1] ?? 0) - 1);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await expect(answer).resolves.toBe('there');
    expect(run).toHaveBeenCalledTimes(3);
    expect((RETRY_WAITS_MS[1] ?? 0) > (RETRY_WAITS_MS[0] ?? 0)).toBe(true);
  });

  it('gives up after the third try', async () => {
    const run = vi.fn().mockRejectedValue(new ClientError('failed', 'down'));
    const answer = readWithRetries(run, new AbortController().signal).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await answer).toBeInstanceOf(ClientError);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it.each(['refused', 'limit', 'offline', 'timeout'] as const)('does not ask again after "%s"', async (kind) => {
    const run = vi.fn().mockRejectedValue(new ClientError(kind, 'no'));
    const answer = readWithRetries(run, new AbortController().signal).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await answer).toBeInstanceOf(ClientError);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('shows the list after a read that failed once', async () => {
    const client = fakeClient({ posts: [post('1', null)] });
    client.listPosts.mockRejectedValueOnce(new ClientError('failed', 'down'));
    const { store, stop } = await started(client);
    expect(store.getState().posts.state).toBe('loading');
    await vi.advanceTimersByTimeAsync(RETRY_WAITS_MS[0] ?? 0);
    expect(store.getState().posts).toMatchObject({ state: 'ready', data: [{ id: '1' }] });
    stop();
  });

  it('never repeats a write by itself', async () => {
    const client = fakeClient({ posts: [post('1', new Date(2026, 5, 11, 10).toISOString())] });
    client.retimePost.mockRejectedValue(new ClientError('failed', 'down'));
    client.cancelPost.mockRejectedValue(new ClientError('failed', 'down'));
    client.saveNotices.mockRejectedValue(new Error('network'));
    const { store, stop } = await started(client);
    await store.retime('1', new Date(2026, 5, 12, 10));
    await store.saveNotices({ failed: false, posted: true });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(client.retimePost).toHaveBeenCalledTimes(1);
    expect(client.saveNotices).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('a post that may or may not be up', () => {
  const unsure = () => post('1', new Date(2026, 5, 9, 18).toISOString(), { targets: [target('ig', 'posted'), target('tt', 'unsure', { problem: 'TikTok did not answer.' })] });

  it('is never sent again unless the person asks: not on loading, refreshing or coming back online', async () => {
    const client = fakeClient({ posts: [unsure()], activity: [happened('a', 'unsure', { accountId: 'tt', network: 'tiktok' })] });
    const { store, stop } = await started(client);
    await vi.advanceTimersByTimeAsync(120_000);
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    store.load('posts');
    store.load('activity');
    store.load('attention');
    store.activitySeen();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(client.retryTarget).not.toHaveBeenCalled();
    expect(client.confirmTarget).not.toHaveBeenCalled();
    expect(client.createPost).not.toHaveBeenCalled();
    stop();
  });

  it('is marked as up at once when the person says it is there, and put back if the server refuses', async () => {
    const client = fakeClient({ posts: [unsure()] });
    const { store, stop } = await started(client);
    const done = store.confirmTarget('1', 'tt');
    expect(store.getState().posts.data[0]?.targets[1]?.status).toBe('posted');
    expect(await done).toBe(true);
    expect(client.confirmTarget).toHaveBeenCalledWith('1', 'tt');
    expect(store.getState().toast?.text).toBe('Noted. It will not be sent again.');

    client.confirmTarget.mockRejectedValueOnce(new ClientError('refused', 'no', { problems: ['TikTok says it is not there.'] }));
    store.putPost(unsure());
    expect(await store.confirmTarget('1', 'tt')).toBe(false);
    expect(store.getState().posts.data[0]?.targets[1]?.status).toBe('unsure');
    expect(store.getState().toast).toMatchObject({ text: 'TikTok says it is not there.', tone: 'bad' });
    stop();
  });

  it('is sent again once when the person presses Send again', async () => {
    const client = fakeClient({ posts: [unsure()] });
    const { store, stop } = await started(client);
    const done = store.retryTarget('1', 'tt');
    expect(store.getState().posts.data[0]?.targets[1]).toMatchObject({ status: 'sending', problem: null });
    expect(await done).toBe(true);
    expect(client.retryTarget).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('errors reach the host', () => {
  it('tells where a read failed, and passes on the number the server gave', async () => {
    const onError = vi.fn();
    const client = fakeClient();
    const refused = new ClientError('refused', 'no', { reference: 'SM-77' });
    client.listSchedules.mockRejectedValue(refused);
    const { stop } = await started(client, { onError });
    expect(onError).toHaveBeenCalledWith(refused, { where: 'load:schedules', reference: 'SM-77' });
    stop();
  });

  it('tells about a failed action as well as saying it on screen', async () => {
    const onError = vi.fn();
    const client = fakeClient({ posts: [post('1', new Date(2026, 5, 11, 10).toISOString())] });
    const down = new ClientError('failed', 'down');
    client.retimePost.mockRejectedValue(down);
    const { store, stop } = await started(client, { onError });
    await store.retime('1', new Date(2026, 5, 12, 10));
    expect(onError).toHaveBeenCalledWith(down, { where: 'retime', reference: null });
    expect(store.getState().toast?.tone).toBe('bad');
    stop();
  });

  it('does not let a host handler that throws break the screen', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const client = fakeClient();
    client.listDrafts.mockRejectedValue(new ClientError('refused', 'no'));
    const { store, stop } = await started(client, {
      onError: () => {
        throw new Error('the host logger is broken');
      },
    });
    expect(store.getState().drafts.state).toBe('failed');
    expect(store.getState().posts.state).toBe('ready');
    expect(quiet).toHaveBeenCalled();
    stop();
  });
});

describe('the connection', () => {
  it('knows when it is cut, and reads quietly again when it is back', async () => {
    const client = fakeClient({ posts: [post('1', null)] });
    const { store, stop } = await started(client);
    window.dispatchEvent(new Event('offline'));
    expect(store.getState().online).toBe(false);
    const before = client.listPosts.mock.calls.length;
    window.dispatchEvent(new Event('online'));
    expect(store.getState()).toMatchObject({ online: true, toast: { text: 'You are back online' } });
    expect(store.getState().posts.state).toBe('ready');
    await vi.advanceTimersByTimeAsync(0);
    expect(client.listPosts.mock.calls.length).toBe(before + 1);
    stop();
    window.dispatchEvent(new Event('offline'));
    expect(store.getState().online).toBe(true);
  });
});

describe('activity, emails and drafts', () => {
  it('reads only what needs a look at the start, the rest when it is asked for, and tells the host what was seen', async () => {
    const client = fakeClient({ activity: [happened('a', 'failed'), happened('b', 'posted'), happened('c', 'failed', { needsLook: false })] });
    const { store, stop } = await started(client);
    expect(client.listActivity).toHaveBeenCalledTimes(1);
    expect(client.listActivity.mock.calls[0]?.[0]).toEqual({ needsLook: true });
    expect(store.getState().attention.data.map((entry) => entry.id)).toEqual(['a']);
    expect(store.getState().activity).toMatchObject({ state: 'idle', data: [] });
    store.load('activity');
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().activity.data.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    store.activitySeen();
    expect(client.markActivitySeen).toHaveBeenCalledWith(['a', 'b', 'c']);
    stop();
  });

  it('filters again when a host ignores the question for what needs a look', async () => {
    const client = fakeClient();
    client.listActivity.mockResolvedValue({ entries: [happened('a', 'posted'), happened('b', 'unsure')], next: null });
    const { store, stop } = await started(client);
    expect(store.getState().attention.data.map((entry) => entry.id)).toEqual(['b']);
    stop();
  });

  it('words a refusal the server names, and looks again at what changed in the meantime', async () => {
    const client = fakeClient({ posts: [post('1', new Date(2026, 5, 9, 18).toISOString(), { targets: [target('tt', 'unsure')] })] });
    client.confirmTarget.mockRejectedValueOnce(new ClientError('refused', 'not_unsure', { status: 409, code: 'not_unsure' }));
    const { store, stop } = await started(client);
    const before = client.listPosts.mock.calls.length;
    expect(await store.confirmTarget('1', 'tt')).toBe(false);
    expect(store.getState().toast?.text).toBe('This is already settled. Nothing was changed.');
    await vi.advanceTimersByTimeAsync(0);
    expect(client.listPosts.mock.calls.length).toBe(before + 1);
    client.retryTarget.mockRejectedValueOnce(new ClientError('refused', 'a_name_nobody_knows', { status: 400, code: 'a_name_nobody_knows' }));
    await store.retryTarget('1', 'tt');
    expect(store.getState().toast?.text).toBe('That did not work. Nothing was changed.');
    stop();
  });

  it('changes an email choice at once and puts it back when it cannot be saved', async () => {
    const client = fakeClient();
    const { store, stop } = await started(client);
    store.load('notices');
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().notices.data).toEqual({ failed: true, posted: false });
    client.saveNotices.mockRejectedValueOnce(new ClientError('failed', 'down'));
    const saving = store.saveNotices({ failed: true, posted: true });
    expect(store.getState().notices.data).toEqual({ failed: true, posted: true });
    expect(await saving).toBe(false);
    expect(store.getState().notices.data).toEqual({ failed: true, posted: false });
    stop();
  });

  it('deletes a draft in view at once, for good after the undo time, and not at all after Undo', async () => {
    const draft = { id: 'd1', text: 'Words', title: '', link: '', files: [], accountIds: ['ig'], updatedAt: NOW.toISOString() };
    const client = fakeClient({ drafts: [draft, { ...draft, id: 'd2' }] });
    const { store, stop } = await started(client);
    store.deleteDraft('d1');
    expect(store.getState().drafts.data.map((entry) => entry.id)).toEqual(['d2']);
    store.getState().toast?.undo?.();
    await vi.advanceTimersByTimeAsync(6000);
    expect(store.getState().drafts.data.map((entry) => entry.id)).toEqual(['d1', 'd2']);
    expect(client.removeDraft).not.toHaveBeenCalled();
    store.deleteDraft('d2');
    await vi.advanceTimersByTimeAsync(6000);
    expect(client.removeDraft).toHaveBeenCalledWith('d2');
    stop();
  });
});
