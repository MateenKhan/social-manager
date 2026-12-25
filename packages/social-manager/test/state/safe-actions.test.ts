import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from '../../src/client/types';
import { fileOfStored } from '../../src/logic/draft';
import { localZone } from '../../src/logic/time';
import { ComposerStore } from '../../src/state/composer';
import { ManagerStore } from '../../src/state/store';
import { fakeClient, picture, post, schedule, target } from '../fake';

// A Wednesday at noon.
const NOW = new Date(2026, 5, 10, 12, 0);
const friday = new Date(2026, 5, 12, 10, 0);
const late = () => new ClientError('timeout', 'The server took too long to answer.');
const saved = (id: string) => ({ id, text: 'Words', title: '', link: '', files: [], accountIds: ['x1'], updatedAt: NOW.toISOString() });
const words = { accountIds: ['x1'], kind: 'text' as const, text: 'Words' };

async function started(client = fakeClient(), options = {}) {
  const store = new ManagerStore(client, { now: () => NOW, undoMs: 5000, navigate: vi.fn(), locale: 'en-GB', onError: vi.fn(), ...options });
  const stop = store.start();
  await vi.advanceTimersByTimeAsync(0);
  return { store, client, stop };
}

async function composing(client = fakeClient(), start = {}, options = {}) {
  const { store, stop } = await started(client, options);
  return { store, client, stop, composer: new ComposerStore(store, { start, storageKey: null }) };
}

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe('undo after a draft was put on the plan', () => {
  it('brings the draft back and takes the post off, and deletes nothing', async () => {
    const client = fakeClient({ drafts: [saved('d1')] });
    const { store, stop } = await started(client);
    expect(await store.planDraft(saved('d1'), friday)).toBe('planned');
    expect(store.getState().drafts.data).toEqual([]);
    expect(store.getState().posts.data.map((entry) => entry.id)).toEqual(['new1']);
    await vi.advanceTimersByTimeAsync(4000);
    expect(client.removeDraft).not.toHaveBeenCalled();
    store.getState().toast?.undo?.();
    await vi.advanceTimersByTimeAsync(6000);
    expect(store.getState().drafts.data.map((entry) => entry.id)).toEqual(['d1']);
    expect(client.removeDraft).not.toHaveBeenCalled();
    expect(client.cancelPost).toHaveBeenCalledWith('new1');
    expect(store.getState().posts.data).toEqual([]);
    stop();
  });

  it('deletes the draft once Undo has passed, or when the screen goes away before that', async () => {
    const client = fakeClient({ drafts: [saved('d1'), saved('d2')] });
    const { store, stop } = await started(client);
    await store.planDraft(saved('d1'), friday);
    await vi.advanceTimersByTimeAsync(4999);
    expect(client.removeDraft).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(client.removeDraft.mock.calls).toEqual([['d1']]);
    await store.planDraft(saved('d2'), friday);
    stop();
    expect(client.removeDraft.mock.calls).toEqual([['d1'], ['d2']]);
    expect(client.cancelPost).not.toHaveBeenCalled();
  });

  it('does not show the draft again when the list is read while Undo is offered', async () => {
    const client = fakeClient({ drafts: [saved('d1'), saved('d2')] });
    const { store, stop } = await started(client);
    await store.planDraft(saved('d1'), friday);
    store.load('drafts', true);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().drafts.data.map((entry) => entry.id)).toEqual(['d2']);
    stop();
  });

  it('does the same for a draft sent from the composer', async () => {
    const client = fakeClient({ drafts: [saved('d1')] });
    const { store, composer, stop } = await composing(client, { ...words, draftId: 'd1', when: '2026-06-12T10:00' });
    expect(await composer.send('plan')).toBe(true);
    expect(store.getState().drafts.data).toEqual([]);
    expect(client.removeDraft).not.toHaveBeenCalled();
    store.getState().toast?.undo?.();
    await vi.advanceTimersByTimeAsync(6000);
    expect(store.getState().drafts.data.map((entry) => entry.id)).toEqual(['d1']);
    expect(client.removeDraft).not.toHaveBeenCalled();
    expect(client.cancelPost).toHaveBeenCalledWith('new1');
    stop();
  });

  it('deletes the draft at once when the post went out now, where there is nothing to undo', async () => {
    const client = fakeClient({ drafts: [saved('d1')] });
    const { composer, stop } = await composing(client, { ...words, draftId: 'd1' });
    expect(await composer.send('now')).toBe(true);
    expect(client.removeDraft).toHaveBeenCalledWith('d1');
    stop();
  });

  it('makes a new post when the draft is planned again after an Undo, though the server still knows the first one', async () => {
    const client = fakeClient({ drafts: [saved('d1')] });
    const gone = post('first', friday.toISOString(), { text: 'Words', files: [], targets: [target('x1', 'cancelled')] });
    client.createPost.mockResolvedValueOnce({ post: gone, repeated: true });
    const { store, stop } = await started(client);
    expect(await store.planDraft(saved('d1'), friday)).toBe('planned');
    const ids = client.createPost.mock.calls.map((call) => call[0].requestId);
    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
    expect(store.getState().posts.data.filter((entry) => entry.targets.some((to) => to.status === 'waiting'))).toHaveLength(1);
    stop();
  });

  it('keeps the draft when the server answers with a post it made from it earlier, at another time', async () => {
    const client = fakeClient({ drafts: [saved('d1')] });
    const earlier = post('first', new Date(2026, 5, 11, 9, 0).toISOString(), { text: 'Words', files: [], targets: [target('x1')] });
    client.createPost.mockResolvedValueOnce({ post: earlier, repeated: true });
    const { store, stop } = await started(client);
    expect(await store.planDraft(saved('d1'), friday)).toBe('failed');
    expect(store.getState().toast).toMatchObject({ tone: 'bad', text: 'This post was already made the first time. Nothing was sent again: it is on your plan as it was.' });
    expect(store.getState().drafts.data.map((entry) => entry.id)).toEqual(['d1']);
    expect(store.getState().posts.data.map((entry) => entry.id)).toEqual(['first']);
    await vi.advanceTimersByTimeAsync(6000);
    expect(client.removeDraft).not.toHaveBeenCalled();
    stop();
  });
});

describe('the Undo of a delete', () => {
  it('goes away at the moment the delete is sent, and cannot bring back what the server has deleted', async () => {
    const client = fakeClient({ posts: [post('1', friday.toISOString())] });
    const { store, stop } = await started(client);
    store.removePost('1');
    const undo = store.getState().toast?.undo;
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.cancelPost).toHaveBeenCalledWith('1');
    expect(store.getState().toast).toBeNull();
    undo?.();
    expect(store.getState().posts.data).toEqual([]);
    stop();
  });
});

describe('a repeat whose post fails', () => {
  const start = { accountIds: ['ig'], text: 'Hello', files: [fileOfStored(picture('a'))], when: '2026-06-12T10:00' };
  const down = () => new ClientError('failed', 'down');

  it('makes one schedule however often it is tried, and puts the post in it', async () => {
    const client = fakeClient();
    client.createPost.mockRejectedValueOnce(down());
    const { composer, stop } = await composing(client, start);
    composer.setPreset('day');
    expect(await composer.send('plan')).toBe(false);
    expect(await composer.send('plan')).toBe(true);
    expect(client.createSchedule).toHaveBeenCalledTimes(1);
    const made = await client.createSchedule.mock.results[0]?.value;
    expect(client.createPost.mock.calls.map((call) => call[0].scheduleId)).toEqual([made.id, made.id]);
    expect(client.deleteSchedule).not.toHaveBeenCalled();
    stop();
  });

  it('takes the schedule back when the server refuses the post', async () => {
    const client = fakeClient();
    client.createPost.mockRejectedValueOnce(new ClientError('refused', 'no', { status: 400, problems: ['Try a shorter text.'] }));
    const { composer, store, stop } = await composing(client, start);
    composer.setPreset('day');
    expect(await composer.send('plan')).toBe(false);
    const made = await client.createSchedule.mock.results[0]?.value;
    expect(client.deleteSchedule).toHaveBeenCalledWith(made.id);
    expect(store.getState().schedules.data).toEqual([]);
    expect(store.getState().toast?.text).toBe('Try a shorter text.');
    expect(await composer.send('plan')).toBe(true);
    expect(client.createSchedule).toHaveBeenCalledTimes(2);
    stop();
  });

  it('takes the schedule back when the repeat is changed, taken off or thrown away before the next try', async () => {
    const changed = fakeClient();
    changed.createPost.mockRejectedValueOnce(down());
    const first = await composing(changed, start);
    first.composer.setPreset('day');
    await first.composer.send('plan');
    first.composer.setTime('13:30');
    expect(await first.composer.send('plan')).toBe(true);
    const [old, fresh] = await Promise.all(changed.createSchedule.mock.results.map((result) => result.value));
    expect(changed.deleteSchedule.mock.calls).toEqual([[old.id]]);
    expect(changed.createPost.mock.calls[1]?.[0].scheduleId).toBe(fresh.id);
    first.stop();

    const once = fakeClient();
    once.createPost.mockRejectedValueOnce(down());
    const second = await composing(once, start);
    second.composer.setPreset('day');
    await second.composer.send('plan');
    second.composer.setPreset('once');
    expect(await second.composer.send('plan')).toBe(true);
    expect(once.deleteSchedule).toHaveBeenCalledTimes(1);
    expect(once.createPost.mock.calls[1]?.[0]).not.toHaveProperty('scheduleId');
    second.stop();

    const thrown = fakeClient();
    thrown.createPost.mockRejectedValueOnce(down());
    const third = await composing(thrown, start);
    third.composer.setPreset('day');
    await third.composer.send('plan');
    third.composer.discard();
    expect(thrown.deleteSchedule).toHaveBeenCalledTimes(1);
    third.stop();
  });
});

describe('a request the server already knows', () => {
  const when = '2026-06-12T10:00';
  const first = () => post('first', friday.toISOString(), { text: 'The first words', files: [], targets: [target('x1')] });

  it('says the post was already made and opens it for editing, so the new words are saved to it and not lost', async () => {
    const client = fakeClient();
    client.createPost.mockResolvedValueOnce({ post: first(), repeated: true });
    const { composer, store, stop } = await composing(client, { ...words, text: 'Better words', when });
    expect(await composer.send('plan')).toBe(false);
    expect(store.getState().toast).toMatchObject({ tone: 'bad', text: 'This post was already made the first time. It is open here: press Save to change it to what you wrote now.' });
    expect(composer.getState()).toMatchObject({ sending: false, draft: { postId: 'first', text: 'Better words' } });
    expect(store.getState().posts.data.map((entry) => entry.id)).toEqual(['first']);
    expect(await composer.send('plan')).toBe(true);
    expect(client.createPost).toHaveBeenCalledTimes(1);
    expect(client.editPost).toHaveBeenCalledWith('first', { text: 'Better words', title: null, link: null });
    stop();
  });

  it('is plain success when what was sent is what the server holds', async () => {
    const client = fakeClient();
    client.createPost.mockResolvedValueOnce({ post: { ...first(), text: 'Words' }, repeated: true });
    const { composer, store, stop } = await composing(client, { ...words, when });
    expect(await composer.send('plan')).toBe(true);
    expect(store.getState().toast?.tone).toBe('plain');
    stop();
  });

  it('says so and sends nothing more when the post cannot be changed any longer', async () => {
    const client = fakeClient();
    client.createPost.mockResolvedValue({ post: { ...first(), targets: [target('x1', 'posted')] }, repeated: true });
    const { composer, store, stop } = await composing(client, { ...words, text: 'Better words', when });
    expect(await composer.send('now')).toBe(false);
    expect(store.getState().toast).toMatchObject({ tone: 'bad', text: 'This post was already made the first time. Nothing was sent again: it is on your plan as it was.' });
    expect(composer.getState().draft).toMatchObject({ postId: null, text: 'Better words' });
    expect(client.editPost).not.toHaveBeenCalled();
    stop();
  });
});

describe('nothing that fails is kept from the host', () => {
  it('tells about a post that could not be sent', async () => {
    const onError = vi.fn();
    const client = fakeClient();
    const down = new ClientError('failed', 'down', { reference: 'SM-12' });
    client.createPost.mockRejectedValueOnce(down);
    const { composer, stop } = await composing(client, words, { onError });
    expect(await composer.send('now')).toBe(false);
    expect(onError).toHaveBeenCalledWith(down, { where: 'send', reference: 'SM-12' });
    stop();
  });

  it('tells when the rules of an account or its boards could not be read', async () => {
    const onError = vi.fn();
    const client = fakeClient();
    const rules = new ClientError('failed', 'no rules');
    const boards = new ClientError('failed', 'no boards');
    client.postingRules.mockRejectedValueOnce(rules);
    client.boards.mockRejectedValueOnce(boards);
    const { composer, stop } = await composing(client, { accountIds: ['tt', 'pin'] }, { onError });
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledWith(rules, { where: 'postingRules', reference: null });
    expect(onError).toHaveBeenCalledWith(boards, { where: 'boards', reference: null });
    expect(composer.getState().boards.pin?.state).toBe('failed');
    stop();
  });

  it('tells when a file could not be uploaded', async () => {
    const onError = vi.fn();
    const client = fakeClient();
    const full = new ClientError('refused', 'too much', { status: 413 });
    client.startFile.mockRejectedValueOnce(full);
    const { composer, stop } = await composing(client, {}, { onError });
    await composer.addFiles([new File(['x'], 'a.jpg', { type: 'image/jpeg' })]);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(composer.getState().draft.files[0]?.state).toBe('failed');
    expect(onError).toHaveBeenCalledWith(full, { where: 'upload', reference: null });
    stop();
  });
});

describe('after an answer that came too late, the list is read again', () => {
  it('reads the drafts after a draft was deleted or saved', async () => {
    const client = fakeClient({ drafts: [saved('d1'), saved('d2')] });
    const { store, stop } = await started(client);
    const count = () => client.listDrafts.mock.calls.length;
    let reads = count();
    client.removeDraft.mockRejectedValueOnce(late());
    expect(await store.removeDraft('d1')).toBe(false);
    expect(count()).toBe((reads += 1));
    await vi.advanceTimersByTimeAsync(0);
    client.removeDraft.mockRejectedValueOnce(late());
    store.deleteDraft('d2');
    await vi.advanceTimersByTimeAsync(5000);
    expect(count()).toBe((reads += 1));
    await vi.advanceTimersByTimeAsync(0);
    client.saveDraft.mockRejectedValueOnce(late());
    expect(await store.saveDraft({ text: 'Words', title: '', link: '', files: [], accountIds: [] })).toBeNull();
    expect(count()).toBe(reads + 1);
    stop();
  });

  it('reads the accounts after a disconnect', async () => {
    const client = fakeClient();
    const { store, stop } = await started(client);
    const reads = client.overview.mock.calls.length;
    client.disconnect.mockRejectedValueOnce(late());
    expect(await store.disconnect('ig')).toBe(false);
    expect(client.overview.mock.calls.length).toBe(reads + 1);
    stop();
  });

  it('reads the schedules after one was changed, deleted or made', async () => {
    const client = fakeClient({ schedules: [schedule('s1')] });
    const { store, stop } = await started(client);
    const count = () => client.listSchedules.mock.calls.length;
    let reads = count();
    client.editSchedule.mockRejectedValueOnce(late());
    expect(await store.editSchedule('s1', { paused: true })).toBe(false);
    expect(count()).toBe((reads += 1));
    await vi.advanceTimersByTimeAsync(0);
    const posts = client.listPosts.mock.calls.length;
    client.deleteSchedule.mockRejectedValueOnce(late());
    expect(await store.deleteSchedule('s1')).toBe(false);
    expect(count()).toBe((reads += 1));
    expect(client.listPosts.mock.calls.length).toBe(posts + 1);
    await vi.advanceTimersByTimeAsync(0);
    client.createSchedule.mockRejectedValueOnce(late());
    expect(await store.createSchedule({ name: 'Morning', days: [1], times: ['09:00'], timeZone: 'UTC', repeat: false, accountIds: ['ig'] })).toBeNull();
    expect(count()).toBe(reads + 1);
    stop();
  });

  it('reads the posts after a delete, and the email choices after they were saved', async () => {
    const client = fakeClient({ posts: [post('1', friday.toISOString())] });
    const { store, stop } = await started(client);
    const reads = client.listPosts.mock.calls.length;
    client.cancelPost.mockRejectedValueOnce(late());
    store.removePost('1');
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.getState().toast?.tone).toBe('bad');
    expect(client.listPosts.mock.calls.length).toBe(reads + 1);
    store.load('notices');
    await vi.advanceTimersByTimeAsync(0);
    client.saveNotices.mockRejectedValueOnce(late());
    expect(await store.saveNotices({ failed: false, posted: false })).toBe(false);
    expect(client.notices).toHaveBeenCalledTimes(2);
    stop();
  });

  it('does not read again after a plain refusal', async () => {
    const client = fakeClient({ drafts: [saved('d1')] });
    const { store, stop } = await started(client);
    const reads = client.listDrafts.mock.calls.length;
    client.removeDraft.mockRejectedValueOnce(new ClientError('refused', 'no', { status: 400 }));
    expect(await store.removeDraft('d1')).toBe(false);
    expect(client.listDrafts.mock.calls.length).toBe(reads);
    stop();
  });
});

describe('a free time of a schedule', () => {
  // Tuesdays and Thursdays at ten. From Wednesday noon the first free one is Thursday the 11th.
  const line = () => schedule('s1', { days: [2, 4], times: ['10:00'], timeZone: localZone(), accountIds: ['x1'] });

  it('goes into the schedule when it is the first one, and keeps its own time when it is a later one', async () => {
    const client = fakeClient({ schedules: [line()] });
    const first = await composing(client, { ...words, scheduleId: 's1', when: '2026-06-11T10:00' });
    expect(await first.composer.send('plan')).toBe(true);
    expect(client.createPost.mock.calls[0]?.[0]).toMatchObject({ scheduleId: 's1' });
    expect(client.createPost.mock.calls[0]?.[0]).not.toHaveProperty('publishAt');
    first.stop();

    const other = fakeClient({ schedules: [line()] });
    const later = await composing(other, { ...words, scheduleId: 's1', when: '2026-06-16T10:00' });
    expect(await later.composer.send('plan')).toBe(true);
    expect(other.createPost.mock.calls[0]?.[0]).toMatchObject({ publishAt: new Date(2026, 5, 16, 10, 0).toISOString() });
    expect(other.createPost.mock.calls[0]?.[0]).not.toHaveProperty('scheduleId');
    later.stop();
  });

  it('keeps its own time when a post already waits for the first one', async () => {
    const client = fakeClient({ schedules: [line()], posts: [post('w', null, { scheduleId: 's1', targets: [target('x1')] })] });
    const { composer, stop } = await composing(client, { ...words, scheduleId: 's1', when: '2026-06-11T10:00' });
    expect(await composer.send('plan')).toBe(true);
    expect(client.createPost.mock.calls[0]?.[0]).toMatchObject({ publishAt: new Date(2026, 5, 11, 10, 0).toISOString() });
    expect(client.createPost.mock.calls[0]?.[0]).not.toHaveProperty('scheduleId');
    stop();
  });
});

describe('a repeat has a time, not a day', () => {
  it('says when the first one goes out, and is not stopped by the day the field held', async () => {
    const client = fakeClient();
    const { composer, stop } = await composing(client, { accountIds: ['ig'], text: 'Hello', files: [fileOfStored(picture('a'))], when: '2026-06-01T10:00' });
    expect(composer.firstOut()).toBeNull();
    composer.setPreset('day');
    expect(composer.firstOut()).toEqual(new Date(2026, 5, 11, 10, 0));
    composer.setTime('13:30');
    expect(composer.firstOut()).toEqual(new Date(2026, 5, 10, 13, 30));
    expect(composer.repeatSentence()).toBe('Every day at 13:30');
    expect(await composer.send('plan')).toBe(true);
    expect(client.createSchedule.mock.calls[0]?.[0]).toMatchObject({ days: [1, 2, 3, 4, 5, 6, 7], times: ['13:30'] });
    stop();
  });
});

describe('saving a draft', () => {
  it('saves a draft that holds only a file as it is, with no words put in', async () => {
    const client = fakeClient();
    const { composer, stop } = await composing(client, { accountIds: ['ig'], files: [fileOfStored(picture('a'))] });
    expect(await composer.saveAsDraft()).toBe(true);
    expect(client.saveDraft.mock.calls[0]?.[0]).toMatchObject({ text: '', title: '', files: [{ id: 'a' }] });
    stop();
  });

  it('does not ask the server to save an empty draft, or one whose only file is still on its way', async () => {
    const client = fakeClient();
    const { composer, store, stop } = await composing(client, { accountIds: ['ig'] });
    expect(await composer.saveAsDraft()).toBe(false);
    expect(store.getState().toast?.text).toBe('Write something or add a file first. An empty draft is not kept.');
    const busy = { ...fileOfStored(picture('a')), state: 'uploading' as const, stored: null };
    const waiting = new ComposerStore(store, { start: { accountIds: ['ig'], files: [busy] }, storageKey: null });
    expect(await waiting.saveAsDraft()).toBe(false);
    expect(store.getState().toast?.text).toBe('Wait until the files have finished uploading.');
    expect(client.saveDraft).not.toHaveBeenCalled();
    stop();
  });
});

describe('an unfinished post kept in the browser', () => {
  it('is not overwritten by a post started another way: each is kept until it is sent or emptied', async () => {
    const { store, stop } = await started();
    const open = (start?: object) => new ComposerStore(store, start ? { start } : {});
    const first = open();
    first.change({ text: 'The first post' });
    first.dispose();
    // Opened from a free time, an account page or with files: it starts empty and must leave the first one alone.
    const second = open({ accountIds: ['x1'], kind: 'text', when: '2026-06-12T10:00' });
    expect(second.getState().draft.text).toBe('');
    second.change({ text: 'From a free time' });
    second.dispose();
    const third = open();
    expect(third.getState()).toMatchObject({ restored: true, draft: { text: 'From a free time', when: '2026-06-12T10:00' } });
    expect(await third.send('plan')).toBe(true);
    const fourth = open();
    expect(fourth.getState()).toMatchObject({ restored: true, draft: { text: 'The first post' } });
    fourth.change({ text: '' });
    fourth.dispose();
    expect(open().getState().restored).toBe(false);
    expect(window.localStorage.getItem('social-manager:draft')).toBeNull();
    stop();
  });

  it('does not keep a post that was only opened and looked at, such as a saved draft', async () => {
    const { store, stop } = await started();
    const looked = new ComposerStore(store, { start: { ...words, draftId: 'd1' } });
    looked.accountsLoaded();
    looked.dispose();
    expect(window.localStorage.getItem('social-manager:draft')).toBeNull();
    const changed = new ComposerStore(store, { start: { ...words, draftId: 'd1' } });
    changed.change({ text: 'Words, and more' });
    changed.dispose();
    expect(new ComposerStore(store, {}).getState().draft).toMatchObject({ draftId: 'd1', text: 'Words, and more' });
    stop();
  });

  it('keeps two posts written side by side apart', async () => {
    const { store, stop } = await started();
    const one = new ComposerStore(store, {});
    const two = new ComposerStore(store, { start: { accountIds: ['x1'] } });
    one.change({ text: 'One' });
    two.change({ text: 'Two' });
    await vi.advanceTimersByTimeAsync(1000);
    one.change({ text: 'One, longer' });
    one.dispose();
    two.dispose();
    const kept = [new ComposerStore(store, {})];
    kept[0]?.discard();
    kept.push(new ComposerStore(store, {}));
    expect(kept.map((composer) => composer.getState().draft.text).sort()).toEqual(['One, longer', 'Two']);
    stop();
  });
});

describe('a post sent now', () => {
  it('is said to be on its way, never to be posted, before a network has answered', async () => {
    for (const [accountIds, said] of [[['x1'], 'Sending to 1 account'], [['x1', 'li'], 'Sending to 2 accounts']] as const) {
      const { composer, store, stop } = await composing(fakeClient(), { ...words, accountIds: [...accountIds] });
      expect(await composer.send('now')).toBe(true);
      expect(store.getState().posts.data.flatMap((entry) => entry.targets.map((to) => to.status))).toEqual(accountIds.map(() => 'sending'));
      expect(store.getState().toast?.text).toBe(said);
      expect(store.getState().toast?.text).not.toMatch(/posted/i);
      stop();
    }
  });
});
