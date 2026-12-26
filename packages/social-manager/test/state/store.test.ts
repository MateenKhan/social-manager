import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError, type SocialPost } from '../../src/client/types';
import { draftOfPost, fileOfStored } from '../../src/logic/draft';
import { ComposerStore } from '../../src/state/composer';
import { abilitiesOf } from '../../src/state/abilities';
import { ManagerStore } from '../../src/state/store';
import { defaultStrings } from '../../src/strings';
import { fakeClient, flush, picture, post, schedule, target } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);
const later = (days: number, hour = 10) => new Date(2026, 5, 10 + days, hour, 0);

async function started(client = fakeClient(), options = {}) {
  const store = new ManagerStore(client, { now: () => NOW, undoMs: 5000, navigate: vi.fn(), locale: 'en-GB', ...options });
  const stop = store.start();
  await vi.advanceTimersByTimeAsync(0);
  return { store, client, stop };
}

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe('loading', () => {
  it('goes from loading to ready, and marks what a host cannot do as empty', async () => {
    const client = fakeClient({ posts: [post('1', later(1).toISOString())] });
    const bare = { overview: client.overview, listPosts: client.listPosts, createPost: client.createPost };
    const store = new ManagerStore(bare, { now: () => NOW });
    expect(store.getState().posts.state).toBe('idle');
    const stop = store.start();
    expect(store.getState().posts.state).toBe('loading');
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().posts).toMatchObject({ state: 'ready', loaded: true });
    expect(store.getState().drafts).toMatchObject({ state: 'ready', data: [] });
    expect(Object.values(abilitiesOf(bare)).some(Boolean)).toBe(false);
    expect(Object.values(abilitiesOf(client)).every(Boolean)).toBe(true);
    stop();
  });

  it('says slow after four seconds and gives up after ten, with a retry that works', async () => {
    const client = fakeClient();
    client.listPosts.mockImplementationOnce(() => new Promise(() => undefined));
    const { store, stop } = await started(client);
    expect(store.getState().posts.state).toBe('loading');
    await vi.advanceTimersByTimeAsync(4000);
    expect(store.getState().posts.state).toBe('slow');
    await vi.advanceTimersByTimeAsync(6000);
    expect(store.getState().posts.state).toBe('failed');
    store.load('posts');
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().posts.state).toBe('ready');
    stop();
  });

  it('shows offline, and loads by itself when the connection is back', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { store, client, stop } = await started();
    expect(store.getState().overview.state).toBe('offline');
    expect(client.overview).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().overview.state).toBe('ready');
    stop();
  });

  it('keeps what is on screen during a quiet reload that fails', async () => {
    const client = fakeClient({ posts: [post('1', later(1).toISOString())] });
    const { store, stop } = await started(client);
    client.listPosts.mockRejectedValueOnce(new ClientError('failed', 'down'));
    store.load('posts', true);
    expect(store.getState().posts.state).toBe('ready');
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().posts).toMatchObject({ state: 'ready', data: [{ id: '1' }] });
    stop();
  });

  it('asks again for a post whose time has come, and not for one that is planned for later', async () => {
    const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000).toISOString();
    const due = await started(fakeClient({ posts: [post('1', ago(5))] }));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(due.client.listPosts).toHaveBeenCalledTimes(2);
    due.stop();
    const planned = await started(fakeClient({ posts: [post('1', later(1).toISOString())] }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(planned.client.listPosts).toHaveBeenCalledTimes(1);
    planned.stop();
    const tryAgain = (at: string) => fakeClient({ posts: [post('1', ago(600), { targets: [target('ig', 'waiting', { nextTryAt: at })] })] });
    const retried = await started(tryAgain(ago(1)));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(retried.client.listPosts).toHaveBeenCalledTimes(2);
    retried.stop();
    const notYet = await started(tryAgain(new Date(NOW.getTime() + 300_000).toISOString()));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(notYet.client.listPosts).toHaveBeenCalledTimes(1);
    notYet.stop();
  });

  it('reads Activity again while a post is on its way, so a try that ends by itself shows there', async () => {
    const { client, store, stop } = await started(fakeClient({ posts: [post('1', later(-1).toISOString(), { targets: [target('ig', 'sending')] })] }));
    store.load('activity');
    await vi.advanceTimersByTimeAsync(0);
    const before = client.listActivity.mock.calls.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(client.listActivity.mock.calls.slice(before).map((call) => call[0]?.needsLook === true)).toEqual([true, false]);
    stop();
    const calm = await started(fakeClient({ posts: [post('1', later(1).toISOString())] }));
    calm.store.load('activity');
    await vi.advanceTimersByTimeAsync(0);
    const asked = calm.client.listActivity.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calm.client.listActivity.mock.calls.length).toBe(asked);
    calm.stop();
  });

  it('reads the accounts again while a post is on its way, so one the network signed out meanwhile shows as such', async () => {
    const { client, stop } = await started(fakeClient({ posts: [post('1', later(-1).toISOString(), { targets: [target('ig', 'sending')] })] }));
    expect(client.overview).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(client.overview).toHaveBeenCalledTimes(2);
    stop();
    const calm = await started(fakeClient({ posts: [post('1', later(1).toISOString())] }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calm.client.overview).toHaveBeenCalledTimes(1);
    calm.stop();
  });

  it('reads the accounts and Activity once more after the last post on its way has ended, then stops', async () => {
    // The reads of one round go out side by side: the accounts may be answered just before the post ends, the posts just after.
    const { client, stop } = await started(fakeClient({ posts: [post('1', later(-1).toISOString(), { targets: [target('ig', 'sending')] })] }));
    client.listPosts.mockResolvedValue({ posts: [post('1', later(-1).toISOString(), { targets: [target('ig', 'failed')] })], next: null });
    const attention = () => client.listActivity.mock.calls.filter((call) => call[0]?.needsLook === true).length;
    expect([client.overview.mock.calls.length, attention()]).toEqual([1, 1]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(client.listPosts).toHaveBeenCalledTimes(2);
    expect([client.overview.mock.calls.length, attention()]).toEqual([3, 3]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(client.listPosts).toHaveBeenCalledTimes(2);
    expect([client.overview.mock.calls.length, attention()]).toEqual([3, 3]);
    stop();
  });

  it('stops asking for a waiting post that is more than an hour late', async () => {
    const { client, stop } = await started(fakeClient({ posts: [post('1', new Date(NOW.getTime() - 3_700_000).toISOString())] }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(client.listPosts).toHaveBeenCalledTimes(1);
    stop();
  });

  it('leaves no listener or timer behind when it stops', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { stop } = await started();
    stop();
    expect(add.mock.calls.length).toBeGreaterThan(0);
    expect(remove.mock.calls.map((call) => call[0]).sort()).toEqual(add.mock.calls.map((call) => call[0]).sort());
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('actions answer at once and are undone when the server refuses', () => {
  it('moves a post at once and keeps the answer of the server', async () => {
    const client = fakeClient({ posts: [post('1', later(1).toISOString())] });
    const { store, stop } = await started(client);
    const moving = store.retime('1', later(2, 9));
    expect(store.getState().posts.data[0]?.publishAt).toBe(later(2, 9).toISOString());
    expect(await moving).toBe(true);
    expect(client.retimePost).toHaveBeenCalledWith('1', later(2, 9).toISOString());
    expect(store.getState().toast).toMatchObject({ text: 'Moved to Fri 12 Jun, 09:00', tone: 'plain' });
    store.getState().toast?.undo?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(client.retimePost).toHaveBeenLastCalledWith('1', later(1).toISOString());
    stop();
  });

  it('puts the post back and says why when the server refuses the move', async () => {
    const client = fakeClient({ posts: [post('1', later(1).toISOString())] });
    client.retimePost.mockRejectedValueOnce(new ClientError('refused', 'no', { problems: ['That time is taken.'] }));
    const { store, stop } = await started(client);
    expect(await store.retime('1', later(2))).toBe(false);
    expect(store.getState().posts.data[0]?.publishAt).toBe(later(1).toISOString());
    expect(store.getState().toast).toMatchObject({ text: 'That time is taken.', tone: 'bad' });
    stop();
  });

  it('puts the post back when the server does not answer within ten seconds', async () => {
    const client = fakeClient({ posts: [post('1', later(1).toISOString())] });
    client.retimePost.mockImplementationOnce(() => new Promise(() => undefined));
    const { store, stop } = await started(client);
    const moving = store.retime('1', later(2));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await moving).toBe(false);
    expect(store.getState().posts.data[0]?.publishAt).toBe(later(1).toISOString());
    expect(store.getState().toast?.text).toBe(defaultStrings.actionTimeout);
    stop();
  });

  it('refuses a move into the past without asking the server', async () => {
    const client = fakeClient({ posts: [post('1', later(1).toISOString())] });
    const { store, stop } = await started(client);
    expect(await store.retime('1', later(-1))).toBe(false);
    expect(client.retimePost).not.toHaveBeenCalled();
    stop();
  });

  it('deletes only after the Undo has gone, and Undo brings the post back unsent', async () => {
    const client = fakeClient({ posts: [post('1', later(1).toISOString()), post('2', later(2).toISOString())] });
    const { store, stop } = await started(client);
    store.removePost('1');
    expect(store.getState().posts.data.map((entry) => entry.id)).toEqual(['2']);
    store.getState().toast?.undo?.();
    await vi.advanceTimersByTimeAsync(6000);
    expect(client.cancelPost).not.toHaveBeenCalled();
    expect(store.getState().posts.data.map((entry) => entry.id).sort()).toEqual(['1', '2']);
    store.removePost('2');
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.cancelPost).toHaveBeenCalledWith('2');
    stop();
  });

  it('sends a waiting delete when the screen goes away, and restores the post if the server refuses', async () => {
    const client = fakeClient({ posts: [post('1', later(1).toISOString())] });
    client.cancelPost.mockRejectedValueOnce(new ClientError('failed', 'down'));
    const { store, stop } = await started(client);
    store.removePost('1');
    stop();
    expect(client.cancelPost).toHaveBeenCalledWith('1');
    await flush();
    expect(store.getState().posts.data.map((entry) => entry.id)).toEqual(['1']);
    expect(store.getState().toast?.tone).toBe('bad');
    store.clearToast();
  });

  it('pauses a schedule at once and undoes it on a refusal', async () => {
    const client = fakeClient({ schedules: [schedule('s1')] });
    client.editSchedule.mockRejectedValueOnce(new ClientError('offline', 'offline'));
    const { store, stop } = await started(client);
    const pausing = store.editSchedule('s1', { paused: true });
    expect(store.getState().schedules.data[0]?.paused).toBe(true);
    expect(await pausing).toBe(false);
    expect(store.getState().schedules.data[0]?.paused).toBe(false);
    expect(store.getState().toast?.text).toBe(defaultStrings.actionOffline);
    stop();
  });

  it('opens only an https login page', async () => {
    const navigate = vi.fn();
    const client = fakeClient();
    const { store, stop } = await started(client, { navigate, returnTo: '/social' });
    await store.connect('instagram');
    expect(client.connect).toHaveBeenCalledWith('instagram', '/social');
    expect(navigate).toHaveBeenCalledWith('https://network.example/login');
    client.connect.mockResolvedValueOnce({ url: 'javascript:alert(1)' });
    await store.connect('instagram');
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(store.getState().toast?.tone).toBe('bad');
    stop();
  });
});

describe('the composer', () => {
  const ready = async (client = fakeClient(), options = {}) => {
    const { store, stop } = await started(client);
    const composer = new ComposerStore(store, options);
    return { store, composer, client, stop };
  };

  it('starts with the first signed-in account and a time of tomorrow at ten', async () => {
    const { composer, stop } = await ready();
    expect(composer.getState().draft).toMatchObject({ accountIds: ['ig'], when: '2026-06-11T10:00', kind: 'photo' });
    stop();
  });

  it('starts with the accounts the newest post went to, leaving out one that is signed out', async () => {
    const older = post('old', null, { createdAt: '2026-06-01T08:00:00.000Z', targets: [target('x1')] });
    const newest = post('new', null, { createdAt: '2026-06-09T08:00:00.000Z', targets: [target('yt'), target('fb'), target('pin')] });
    const { composer, stop } = await ready(fakeClient({ posts: [newest, older] }));
    expect(composer.getState().draft.accountIds).toEqual(['yt', 'pin']);
    stop();
  });

  it('attaches a file the host already holds without sending anything, once', async () => {
    const client = fakeClient();
    const { composer, store, stop } = await ready(client);
    store.load('library');
    await vi.advanceTimersByTimeAsync(0);
    const [first, , film] = store.getState().library.data;
    if (!first || !film) throw new Error('the library is empty');
    composer.addStored(first);
    composer.addStored(first);
    expect(composer.getState().draft.files.map((file) => [file.stored?.id, file.state])).toEqual([['held-1', 'done']]);
    composer.addStored(film);
    expect(composer.getState().draft).toMatchObject({ kind: 'video', files: [{ kind: 'video', state: 'done' }] });
    expect(client.startFile).not.toHaveBeenCalled();
    stop();
  });

  it('names the post the person has just planned, sent, saved or moved, for a view to bring into sight, and never one that only came with a reload', async () => {
    const client = fakeClient({ posts: [post('1', later(1).toISOString())] });
    const { composer, store, stop } = await ready(client, { start: { accountIds: ['x1'], kind: 'text', text: 'Hello' } });
    expect(store.getState().placed).toBeNull();
    expect(await composer.send('plan')).toBe(true);
    const planned = store.getState().placed;
    expect(planned).toEqual({ postId: 'new1' });

    const second = new ComposerStore(store, { start: { accountIds: ['x1'], kind: 'text', text: 'Now' } });
    expect(await second.send('now')).toBe(true);
    expect(store.getState().placed).toEqual({ postId: 'new2' });

    expect(await store.retime('1', later(3))).toBe(true);
    const moved = store.getState().placed;
    expect(moved).toEqual({ postId: '1' });

    store.load('posts');
    await vi.advanceTimersByTimeAsync(0);
    await flush(10);
    expect(store.getState().placed).toBe(moved);

    const edit = new ComposerStore(store, { start: { ...draftOfPost(store.getState().posts.data.find((entry) => entry.id === '1') as SocialPost, NOW) } });
    expect(await edit.send('plan')).toBe(true);
    expect(store.getState().placed).toEqual({ postId: '1' });
    expect(store.getState().placed).not.toBe(moved);
    stop();
  });

  it('posts once when the button is pressed twice, and keeps the request id for a retry after a refusal', async () => {
    const client = fakeClient();
    client.createPost.mockRejectedValueOnce(new ClientError('refused', 'no', { problems: ['Try a shorter text.'] }));
    const { composer, store, stop } = await ready(client, { start: { accountIds: ['x1'], kind: 'text', text: 'Hello' } });
    const requestId = composer.getState().draft.requestId;
    const first = composer.send('plan');
    const second = composer.send('plan');
    expect(await second).toBe(false);
    expect(await first).toBe(false);
    expect(client.createPost).toHaveBeenCalledTimes(1);
    expect(store.getState().toast?.text).toBe('Try a shorter text.');
    expect(composer.getState().draft.text).toBe('Hello');
    expect(await composer.send('plan')).toBe(true);
    expect(client.createPost.mock.calls.map((call) => call[0].requestId)).toEqual([requestId, requestId]);
    expect(store.getState().posts.data).toHaveLength(1);
    stop();
  });

  it('says what is missing in the form instead of sending', async () => {
    const { composer, store, client, stop } = await ready(fakeClient(), { start: { accountIds: ['tt'], text: 'Hi' } });
    expect(await composer.send('plan')).toBe(false);
    expect(client.createPost).not.toHaveBeenCalled();
    expect(composer.problemWords()[0]).toBe('TikTok cannot take text alone.');
    expect(composer.problemWords()).toContain('Choose who can see it on TikTok.');
    // The form says it in red, so it is not said a second time at the bottom.
    expect(store.getState().toast).toBeNull();
    stop();
  });

  it('makes a schedule for a repeat, puts the post in it, and sends X once', async () => {
    const { composer, client, store, stop } = await ready(fakeClient(), { start: { accountIds: ['ig', 'x1'], text: 'Hello', files: [fileOfStored(picture('a'))] } });
    composer.setWhen('2026-06-12T10:00');
    composer.setPreset('own');
    composer.toggleDay(3);
    expect(composer.repeatSentence()).toBe('Every Wed, Fri at 10:00');
    expect(await composer.send('plan')).toBe(true);
    expect(client.createSchedule.mock.calls[0]?.[0]).toMatchObject({ days: [3, 5], times: ['10:00'], repeat: true, single: true, accountIds: ['ig'] });
    const made = await client.createSchedule.mock.results[0]?.value;
    expect(client.createPost.mock.calls.map((call) => [call[0].scheduleId, call[0].targets.map((entry: { accountId: string }) => entry.accountId)])).toEqual([
      [made.id, ['ig']],
      [undefined, ['x1']],
    ]);
    expect(store.getState().toast?.text).toBe('Every Wed, Fri at 10:00, until you stop it.');
    stop();
  });

  it('keeps what was typed through a reload, and forgets it once the post is sent', async () => {
    const first = await ready(fakeClient(), {});
    first.composer.toggleAccount('ig');
    first.composer.toggleAccount('x1');
    first.composer.change({ text: 'Half a thought' });
    first.composer.setKind('text');
    await vi.advanceTimersByTimeAsync(500);
    first.stop();
    const second = await ready(fakeClient(), {});
    expect(second.composer.getState()).toMatchObject({ restored: true, draft: { text: 'Half a thought', accountIds: ['x1'], kind: 'text', requestId: first.composer.getState().draft.requestId } });
    expect(await second.composer.send('now')).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    second.composer.dispose();
    expect(window.localStorage.length).toBe(0);
    second.stop();
  });

  it('keeps nothing when the host asks for that', async () => {
    const { composer, stop } = await ready(fakeClient(), { storageKey: null });
    composer.change({ text: 'Private' });
    await vi.advanceTimersByTimeAsync(500);
    composer.dispose();
    expect(window.localStorage.length).toBe(0);
    stop();
  });

  it('uploads a chosen file with progress and refuses a kind that cannot be posted', async () => {
    const { composer, client, store, stop } = await ready(fakeClient(), { start: { accountIds: ['ig'] } });
    await composer.addFiles([new File(['x'], 'notes.txt', { type: 'text/plain' })]);
    expect(store.getState().toast?.text).toBe('notes.txt: This kind of file cannot be posted.');
    expect(client.startFile).not.toHaveBeenCalled();
    await composer.addFiles([new File(['abc'], 'door.jpg', { type: 'image/jpeg' })]);
    await vi.advanceTimersByTimeAsync(0);
    await flush(20);
    expect(client.startFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'door.jpg', mime: 'image/jpeg', size: 3, kind: 'image' }));
    expect(composer.getState().draft.files[0]).toMatchObject({ state: 'done', progress: 1, stored: { id: 'up-door.jpg' } });
    stop();
  });

  it('does not save a draft over a file that failed or is still uploading: it says which file and what to do, and keeps the form', async () => {
    const client = fakeClient();
    client.uploadFile.mockRejectedValueOnce(new ClientError('failed', 'down'));
    const done = vi.fn();
    const { composer, store, stop } = await ready(client, { start: { accountIds: ['ig'], text: 'Walnut kitchen' }, onDone: done });
    await composer.addFiles([new File(['abc'], 'door.jpg', { type: 'image/jpeg' })]);
    await flush(20);
    expect(composer.getState().draft.files[0]?.state).toBe('failed');
    expect(await composer.saveAsDraft()).toBe(false);
    expect(store.getState().toast?.text).toBe('door.jpg did not upload. Try it again or take it off, then save.');

    let arrive: () => void = () => undefined;
    client.uploadFile.mockImplementationOnce(() => new Promise<void>((resolve) => (arrive = resolve)));
    composer.retryFile(composer.getState().draft.files[0]?.key ?? '');
    await flush(20);
    expect(composer.getState().draft.files[0]?.state).toBe('uploading');
    expect(await composer.saveAsDraft()).toBe(false);
    expect(store.getState().toast?.text).toBe(defaultStrings.problem.uploading);
    expect(client.saveDraft).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(composer.getState().draft).toMatchObject({ text: 'Walnut kitchen', files: [{ name: 'door.jpg' }] });

    arrive();
    await flush(20);
    expect(await composer.saveAsDraft()).toBe(true);
    expect(client.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ text: 'Walnut kitchen', files: [expect.objectContaining({ id: 'up-door.jpg' })] }));
    expect(done).toHaveBeenCalledWith('draft', []);
    stop();
  });

  it('says which file is not kept when the form is closed before the file arrived, and nothing when all arrived', async () => {
    const client = fakeClient();
    client.uploadFile.mockRejectedValueOnce(new ClientError('failed', 'down'));
    const first = await ready(client, { start: { accountIds: ['ig'], text: 'Walnut kitchen' } });
    await first.composer.addFiles([new File(['abc'], 'door.jpg', { type: 'image/jpeg' })]);
    await flush(20);
    first.store.clearToast();
    first.composer.dispose();
    expect(first.store.getState().toast?.text).toBe('door.jpg had not finished uploading, so it is not kept.');
    first.stop();
    const second = await ready(fakeClient(), { start: { accountIds: ['ig'], text: 'Walnut kitchen' } });
    await second.composer.addFiles([new File(['abc'], 'door.jpg', { type: 'image/jpeg' })]);
    await flush(20);
    second.composer.dispose();
    expect(second.store.getState().toast).toBeNull();
    second.stop();
  });

  it('marks a failed upload and sends it again on a retry', async () => {
    const client = fakeClient();
    client.uploadFile.mockRejectedValueOnce(new ClientError('failed', 'down'));
    const { composer, stop } = await ready(client, { start: { accountIds: ['ig'] } });
    await composer.addFiles([new File(['abc'], 'door.jpg', { type: 'image/jpeg' })]);
    await flush(20);
    const file = composer.getState().draft.files[0];
    expect(file?.state).toBe('failed');
    composer.retryFile(file?.key ?? '');
    await flush(20);
    expect(composer.getState().draft.files[0]?.state).toBe('done');
    stop();
  });
});
