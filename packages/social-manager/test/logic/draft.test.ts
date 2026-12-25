import { describe, expect, it } from 'vitest';
import { type ComposerDraft, differsFrom, draftOfPost, dropKept, editOf, emptyDraft, fileOfStored, firstRepeatTime, keepDraft, keptDrafts, problemsOf, restoreDraft, sendPlan, settleSlot, storeDraft, withDay, withKind, withPreset, withTime, withWhen } from '../../src/logic/draft';
import { localZone } from '../../src/logic/time';
import { countPosts, coverOf, headlineOf, isOpen, kindOfFiles, listPosts, stateOf, waitingFor } from '../../src/logic/posts';
import { ACCOUNTS, picture, post, schedule, target } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);
const draftWith = (more: Partial<ComposerDraft>) => emptyDraft(NOW, { accountIds: ['ig'], text: 'A wardrobe', files: [fileOfStored(picture('a'))], ...more });
const codes = (draft: ComposerDraft, mode: 'plan' | 'now' = 'plan') => problemsOf(draft, { accounts: ACCOUNTS, now: NOW, mode }).map((problem) => problem.code);

describe('what stops a draft', () => {
  it('lets a picture post with words through, tomorrow at ten', () => {
    expect(emptyDraft(NOW).when).toBe('2026-06-11T10:00');
    expect(codes(draftWith({}))).toEqual([]);
  });

  it('asks for an account before anything else', () => {
    expect(codes(draftWith({ accountIds: [] }))).toEqual(['no_account']);
  });

  it('will not post to an account that is signed out', () => {
    expect(codes(draftWith({ accountIds: ['fb'] }))).toEqual(['not_ready']);
  });

  it('needs words only when there is no file', () => {
    expect(codes(draftWith({ text: '  ' }))).toEqual([]);
    expect(codes(draftWith({ accountIds: ['x1'], kind: 'text', text: ' ' }))).toEqual(['no_words']);
  });

  it('names the networks that cannot take text alone, videos only, or documents', () => {
    expect(problemsOf(draftWith({ accountIds: ['ig', 'pin', 'x1'], kind: 'text' }), { accounts: ACCOUNTS, now: NOW, mode: 'plan' })).toContainEqual({ code: 'needs_media', networks: ['instagram', 'pinterest'] });
    expect(codes(draftWith({ accountIds: ['yt'], title: 'A title' }))).toEqual(['video_only']);
    const document = fileOfStored(picture('d', { kind: 'document', mime: 'application/pdf' }));
    expect(problemsOf(draftWith({ accountIds: ['li', 'ig'], kind: 'document', files: [document] }), { accounts: ACCOUNTS, now: NOW, mode: 'plan' })).toContainEqual({ code: 'no_documents', networks: ['instagram'] });
  });

  it('measures the text against each network, with X counting its own way', () => {
    const text = 'x'.repeat(290);
    expect(problemsOf(draftWith({ accountIds: ['ig', 'x1'], text }), { accounts: ACCOUNTS, now: NOW, mode: 'plan' })).toEqual([{ code: 'too_long', network: 'x', over: 10 }]);
  });

  it('asks for what each network needs: a title, a board, who can see it', () => {
    const video = fileOfStored(picture('v', { kind: 'video', mime: 'video/mp4', seconds: 20 }));
    expect(codes(draftWith({ accountIds: ['yt'], kind: 'video', files: [video] }))).toEqual(['title_needed']);
    expect(codes(draftWith({ accountIds: ['pin'] }))).toEqual(['board_needed']);
    expect(codes(draftWith({ accountIds: ['pin'], options: { pin: { board: 'b1' } } }))).toEqual([]);
    expect(codes(draftWith({ accountIds: ['tt'] }))).toEqual(['audience_needed']);
    const long = fileOfStored(picture('v', { kind: 'video', mime: 'video/mp4', seconds: 700 }));
    const found = problemsOf(draftWith({ accountIds: ['tt'], kind: 'video', files: [long], options: { tt: { audience: 'everyone' } } }), { accounts: ACCOUNTS, now: NOW, mode: 'plan', rules: { tt: { audiences: ['everyone'], comments: true, duet: true, stitch: true, maxSeconds: 600 } } });
    expect(found).toEqual([{ code: 'video_too_long', network: 'tiktok', seconds: 600 }]);
  });

  it('counts pictures against the network with the least room', () => {
    const files = ['a', 'b'].map((id) => fileOfStored(picture(id)));
    expect(problemsOf(draftWith({ accountIds: ['pin'], files, options: { pin: { board: 'b1' } } }), { accounts: ACCOUNTS, now: NOW, mode: 'plan' })).toEqual([{ code: 'too_many_pictures', network: 'pinterest', most: 1 }]);
  });

  it('waits for uploads, and refuses a failed one, a plain http link, a past time and a repeat with no day', () => {
    const busy = { ...fileOfStored(picture('a')), state: 'uploading' as const, stored: null };
    expect(codes(draftWith({ files: [busy] }))).toEqual(['uploading']);
    expect(codes(draftWith({ files: [{ ...busy, state: 'failed' }] }))).toEqual(['upload_failed']);
    expect(codes(draftWith({ link: 'http://example.com' }))).toEqual(['link_not_https']);
    expect(codes(draftWith({ when: '2026-06-10T11:59' }))).toEqual(['time_passed']);
    expect(codes(draftWith({ when: '2026-06-10T11:59' }), 'now')).toEqual([]);
    expect(codes(draftWith({ preset: 'own', days: [], times: ['10:00'] }))).toEqual(['no_day']);
  });
});

describe('changing a draft', () => {
  it('keeps only the files that fit a new kind', () => {
    const video = fileOfStored(picture('v', { kind: 'video', mime: 'video/mp4' }));
    const draft = draftWith({ files: [fileOfStored(picture('a')), video] });
    expect(withKind(draft, 'video').files.map((file) => file.key)).toEqual(['v']);
    expect(withKind(draft, 'text').files).toEqual([]);
  });

  it('takes the days and time of a repeat from the day and time chosen', () => {
    const draft = draftWith({ when: '2026-06-12T10:30' });
    expect(withPreset(draft, 'week')).toMatchObject({ days: [5], times: ['10:30'] });
    expect(withPreset(draft, 'three')).toMatchObject({ days: [1, 2, 3, 4, 5, 6, 7], times: ['08:00', '13:00', '19:00'] });
    expect(withPreset(withPreset(draft, 'week'), 'once')).toMatchObject({ days: [], times: [] });
    expect(withDay(withPreset(draft, 'week'), 2).days).toEqual([2]);
    expect(withDay(withPreset(draft, 'own'), 2).days).toEqual([2, 5]);
    expect(withWhen(withPreset(draft, 'own'), '2026-06-12T08:15').times).toEqual(['08:15']);
    expect(withWhen(withPreset(draft, 'two'), '2026-06-12T08:15').times).toEqual(['09:00', '18:00']);
  });
});

describe('what is sent', () => {
  it('sends one post with one request id and the chosen instant', () => {
    const draft = draftWith({ accountIds: ['ig', 'x1'], when: '2026-06-12T10:30', title: ' ', link: ' https://example.com ' });
    const plan = sendPlan(draft, ACCOUNTS, 'UTC', 'plan', 'name', NOW);
    expect(plan.schedule).toBeNull();
    expect(plan.posts).toEqual([{ requestId: draft.requestId, text: 'A wardrobe', link: 'https://example.com', fileIds: ['a'], targets: [{ accountId: 'ig', options: {} }, { accountId: 'x1', options: {} }], publishAt: new Date(2026, 5, 12, 10, 30).toISOString() }]);
    expect(sendPlan(draft, ACCOUNTS, 'UTC', 'now', 'name', NOW).posts[0]).not.toHaveProperty('publishAt');
  });

  it('fills a free time of a schedule without a time of its own', () => {
    const plan = sendPlan(draftWith({ scheduleId: 's1' }), ACCOUNTS, 'UTC', 'plan', 'name', NOW);
    expect(plan.posts[0]).toMatchObject({ scheduleId: 's1' });
    expect(plan.posts[0]).not.toHaveProperty('publishAt');
  });

  it('turns a repeat into a schedule that holds just that post, and sends X once', () => {
    const draft = withPreset(draftWith({ accountIds: ['ig', 'x1', 'pin'], when: '2026-06-12T10:30' }), 'own');
    const plan = sendPlan({ ...draft, days: [5, 3] }, ACCOUNTS, localZone(), 'plan', 'Repeat: A wardrobe', NOW);
    expect(plan.schedule).toEqual({ days: [3, 5], times: ['10:30'], timeZone: localZone(), name: 'Repeat: A wardrobe', repeat: true, accountIds: ['ig', 'pin'], single: true });
    expect(plan.onceOnly).toEqual(['x1']);
    expect(plan.posts.map((input) => [input.requestId, input.targets.map((entry) => entry.accountId), input.publishAt])).toEqual([
      [draft.requestId, ['ig', 'pin'], undefined],
      [`${draft.requestId}:once`, ['x1'], new Date(2026, 5, 12, 10, 30).toISOString()],
    ]);
  });

  it('starts a repeat at its first time from now, whatever day the field held before, and sends X at that time too', () => {
    // Now is Wednesday 10 June at noon. The day field said 10 July before the repeat was chosen.
    const draft = withPreset(draftWith({ accountIds: ['ig', 'x1'], when: '2026-07-10T10:00' }), 'day');
    const first = firstRepeatTime(draft, localZone(), NOW);
    expect(first).toEqual(new Date(2026, 5, 11, 10, 0));
    expect(sendPlan(draft, ACCOUNTS, localZone(), 'plan', 'name', NOW).posts[1]).toMatchObject({ requestId: `${draft.requestId}:once`, publishAt: first?.toISOString() });
    expect(firstRepeatTime(withTime(draft, '13:30'), localZone(), NOW)).toEqual(new Date(2026, 5, 10, 13, 30));
    expect(firstRepeatTime(draftWith({}), localZone(), NOW)).toBeNull();
    expect(firstRepeatTime({ ...draft, days: [] }, localZone(), NOW)).toBeNull();
    // The day field is not shown for a repeat, so a day in it that has passed stops nothing.
    expect(codes({ ...draft, when: '2026-06-01T10:00' })).toEqual([]);
  });

  it('changes the time of a repeat with one time, and leaves a repeat with fixed times alone', () => {
    const draft = withPreset(draftWith({ when: '2026-06-12T10:30' }), 'week');
    expect(withTime(draft, '08:15')).toMatchObject({ times: ['08:15'], when: '2026-06-12T08:15', days: [5] });
    expect(withTime(withPreset(draft, 'two'), '08:15').times).toEqual(['09:00', '18:00']);
    expect(withTime(draft, 'soon')).toEqual(draft);
  });

  it('names the document among the files, so a host can send it apart', () => {
    const pdf = fileOfStored(picture('doc', { kind: 'document', mime: 'application/pdf', name: 'plan.pdf' }));
    expect(sendPlan(draftWith({ accountIds: ['li'], kind: 'document', files: [pdf] }), ACCOUNTS, 'UTC', 'plan', 'name', NOW).posts[0]).toMatchObject({ fileIds: ['doc'], documentId: 'doc' });
    expect(sendPlan(draftWith({}), ACCOUNTS, 'UTC', 'plan', 'name', NOW).posts[0]).not.toHaveProperty('documentId');
  });

  it('puts a post in a schedule only at the first time nothing waits for, and gives a later time to the post itself', () => {
    const thursday = new Date(2026, 5, 11, 10, 0);
    const draft = draftWith({ scheduleId: 's1', when: '2026-06-11T10:00' });
    expect(settleSlot(draft, thursday).scheduleId).toBe('s1');
    expect(settleSlot(draft, new Date(2026, 5, 10, 18, 0)).scheduleId).toBeNull();
    expect(settleSlot(draft, null).scheduleId).toBeNull();
    const later = sendPlan(settleSlot(draft, new Date(2026, 5, 10, 18, 0)), ACCOUNTS, 'UTC', 'plan', 'name', NOW).posts[0];
    expect(later).toMatchObject({ publishAt: thursday.toISOString() });
    expect(later).not.toHaveProperty('scheduleId');
  });

  it('tells a post that was already made from the same one written again with other words', () => {
    const made = post('1', null, { text: 'A wardrobe', files: [picture('a')], targets: [target('ig')] });
    const input = sendPlan(draftWith({}), ACCOUNTS, 'UTC', 'plan', 'name', NOW).posts[0];
    if (!input) throw new Error('nothing to send');
    expect(differsFrom(made, input)).toBe(false);
    expect(differsFrom(made, { ...input, text: 'A wardrobe, now in oak' })).toBe(true);
    expect(differsFrom(made, { ...input, title: 'A title' })).toBe(true);
    expect(differsFrom(made, { ...input, fileIds: ['b'] })).toBe(true);
    expect(differsFrom(made, { ...input, targets: [{ accountId: 'pin' }] })).toBe(true);
    // What a server adds to the choices of an account is not a change by the person.
    expect(differsFrom({ ...made, targets: [target('ig', 'waiting', { options: { privacy: 'public' } })] }, input)).toBe(false);
  });

  it('makes no schedule when only X is chosen for a repeat', () => {
    const plan = sendPlan(withPreset(draftWith({ accountIds: ['x1'] }), 'day'), ACCOUNTS, 'UTC', 'plan', 'name', NOW);
    expect(plan.schedule).toBeNull();
    expect(plan.posts).toHaveLength(1);
  });
});

describe('keeping a draft in the browser', () => {
  it('brings back words, choices and finished files, with the same request id', () => {
    const draft = draftWith({ accountIds: ['ig', 'pin'], options: { pin: { board: 'b1' } }, preset: 'own', days: [2, 4], times: ['10:00'] });
    expect(restoreDraft(storeDraft(draft), NOW)).toEqual(draft);
  });

  it('leaves out files that had not finished, and anything that is not a draft', () => {
    const busy = { ...fileOfStored(picture('b')), state: 'uploading' as const, stored: null, preview: 'blob:x' };
    expect(restoreDraft(storeDraft(draftWith({ files: [fileOfStored(picture('a')), busy] })), NOW)?.files.map((file) => file.key)).toEqual(['a']);
    expect(restoreDraft('{"version":1,"draft":{"text":7,"days":["x",9,2],"kind":"hologram","options":[1]}}', NOW)).toMatchObject({ text: '', days: [2], kind: 'photo', options: {} });
    expect(restoreDraft('not json', NOW)).toBeNull();
    expect(restoreDraft('{"version":0}', NOW)).toBeNull();
    expect(restoreDraft(null, NOW)).toBeNull();
  });
});

describe('more than one unfinished post in the browser', () => {
  const texts = (stored: string | null) => keptDrafts(stored, NOW).map((draft) => draft.text);

  it('keeps each one, the one written last first, and a post takes the place of its own older copy only', () => {
    const a = draftWith({ text: 'A' });
    const b = draftWith({ text: 'B' });
    let stored = keepDraft(keepDraft(null, a, NOW), b, NOW);
    expect(texts(stored)).toEqual(['B', 'A']);
    stored = keepDraft(stored, { ...a, text: 'A, longer' }, NOW);
    expect(texts(stored)).toEqual(['A, longer', 'B']);
    expect(restoreDraft(stored, NOW)?.text).toBe('A, longer');
    const rest = dropKept(stored, a.requestId, NOW);
    expect(texts(rest)).toEqual(['B']);
    expect(dropKept(rest, b.requestId, NOW)).toBeNull();
    expect(dropKept(stored, 'an id nobody has', NOW)).toBe(stored);
  });

  it('reads the one post an earlier version kept, and stops at twenty', () => {
    expect(texts('{"version":1,"draft":{"text":"From before"}}')).toEqual(['From before']);
    expect(texts('{"version":2,"drafts":[7,{"text":"Good"},null]}')).toEqual(['Good']);
    let many: string | null = null;
    for (let index = 0; index < 25; index += 1) many = keepDraft(many, draftWith({ text: `Post ${index}` }), NOW);
    expect(texts(many)).toHaveLength(20);
    expect(texts(many)[0]).toBe('Post 24');
  });
});

describe('the state of a post', () => {
  const schedules = [schedule('q'), schedule('r', { single: true, repeat: true })];

  it('is one word for all its accounts', () => {
    const state = (statuses: Parameters<typeof target>[1][], scheduleId: string | null = null) => stateOf(post('1', null, { scheduleId, targets: statuses.map((status) => target('ig', status)) }), schedules);
    expect(state(['waiting'])).toBe('waiting');
    expect(state(['waiting'], 'q')).toBe('schedule');
    expect(state(['waiting'], 'r')).toBe('repeats');
    expect(state(['posted', 'posted'])).toBe('posted');
    expect(state(['posted', 'unsure'])).toBe('attention');
    expect(state(['unsure'])).toBe('attention');
    expect(state(['posted', 'failed'])).toBe('attention');
    expect(state(['failed', 'failed'])).toBe('failed');
    expect(state(['posted', 'waiting'])).toBe('sending');
    expect(state(['processing'])).toBe('sending');
    expect(state(['paused'])).toBe('paused');
    expect(state(['cancelled', 'posted'])).toBe('posted');
    expect(state(['cancelled'])).toBe('cancelled');
  });

  it('can be moved only while every account is still waiting', () => {
    expect(isOpen(post('1', null))).toBe(true);
    expect(isOpen(post('1', null, { targets: [target('ig', 'waiting'), target('x1', 'posted')] }))).toBe(false);
    expect(isOpen(post('1', null, { targets: [target('ig', 'cancelled')] }))).toBe(false);
  });

  it('lists waiting posts soonest first, then the rest newest first, and filters them', () => {
    const posts = [
      post('late', '2026-06-20T10:00:00Z'),
      post('done-old', '2026-06-01T10:00:00Z', { targets: [target('ig', 'posted')] }),
      post('soon', '2026-06-11T10:00:00Z', { text: 'Sliding doors', targets: [target('pin')] }),
      post('done-new', '2026-06-05T10:00:00Z', { targets: [target('ig', 'posted')] }),
      post('bad', '2026-06-03T10:00:00Z', { targets: [target('fb', 'failed')] }),
      post('gone', '2026-06-03T10:00:00Z', { targets: [target('ig', 'cancelled')] }),
    ];
    const ids = (search: Partial<Parameters<typeof listPosts>[2]>) => listPosts(posts, [], { filter: 'all', accountId: '', query: '', ...search }).map((entry) => entry.id);
    expect(ids({})).toEqual(['soon', 'late', 'done-new', 'bad', 'done-old']);
    expect(ids({ filter: 'failed' })).toEqual(['bad']);
    expect(ids({ accountId: 'pin' })).toEqual(['soon']);
    expect(ids({ query: 'SLIDING' })).toEqual(['soon']);
    expect(countPosts(posts, [])).toEqual({ all: 5, waiting: 2, posted: 2, failed: 1 });
    expect(waitingFor(posts, 'ig')).toBe(1);
  });

  it('reads the kind, cover and headline of a post, and makes a draft of it', () => {
    expect(kindOfFiles([])).toBe('text');
    expect(kindOfFiles([picture('a'), picture('v', { kind: 'video' })])).toBe('video');
    expect(coverOf(post('1', null, { files: [picture('a', { preview: null }), picture('b')] }))?.id).toBe('b');
    expect(headlineOf({ title: null, text: 'First line\nsecond' })).toBe('First line');
    expect(headlineOf({ title: 'Title', text: 'words' })).toBe('Title');
    const draft = draftOfPost(post('7', new Date(2026, 5, 12, 9, 0).toISOString(), { targets: [target('ig'), target('x1', 'cancelled')] }), NOW);
    expect(draft).toMatchObject({ postId: '7', accountIds: ['ig'], when: '2026-06-12T09:00', kind: 'photo' });
  });
});

describe('what a change to a waiting post carries', () => {
  const before = post('p1', new Date(2026, 5, 12, 10).toISOString(), { text: 'Old words', files: [picture('a'), picture('b')], targets: [target('ig', 'waiting'), target('pin', 'waiting', { options: { board: 'b1', comments: true } })] });
  const input = (more: Partial<ComposerDraft> = {}) => {
    const sent = sendPlan({ ...draftOfPost(before, NOW), ...more, preset: 'once' }, ACCOUNTS, 'UTC', 'plan', '', NOW).posts[0];
    if (!sent) throw new Error('nothing to send');
    return sent;
  };

  it('leaves the files and the accounts out when only the words changed', () => {
    expect(editOf(before, input({ text: 'New words' }))).toEqual({ text: 'New words', title: null, link: null });
  });

  it('does not take the same choices written in another order for a change', () => {
    const sent = input();
    const turned = { ...sent, targets: sent.targets.map((entry) => (entry.accountId === 'pin' ? { ...entry, options: { comments: true, board: 'b1' } } : entry)) };
    expect(editOf(before, turned)).not.toHaveProperty('targets');
  });

  it('carries the files when one was taken away or their order changed', () => {
    expect(editOf(before, input({ files: [fileOfStored(picture('a'))] })).fileIds).toEqual(['a']);
    expect(editOf(before, input({ files: [fileOfStored(picture('b')), fileOfStored(picture('a'))] })).fileIds).toEqual(['b', 'a']);
    expect(editOf(before, input({ files: [fileOfStored(picture('a'))] }))).not.toHaveProperty('targets');
  });

  it('carries the accounts when one was dropped or a choice changed', () => {
    expect(editOf(before, input({ accountIds: ['ig'] })).targets?.map((entry) => entry.accountId)).toEqual(['ig']);
    const moved = editOf(before, input({ options: { pin: { board: 'b2', comments: true } } }));
    expect(moved.targets?.find((entry) => entry.accountId === 'pin')?.options).toEqual({ board: 'b2', comments: true });
    expect(moved).not.toHaveProperty('fileIds');
  });

  it('carries everything when the post is not known here', () => {
    expect(Object.keys(editOf(undefined, input())).sort()).toEqual(['fileIds', 'link', 'targets', 'text', 'title']);
  });
});
