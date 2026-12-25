import { describe, expect, it } from 'vitest';
import { groupByDay, needsLook, stepsFor, threadsOf } from '../../src/logic/activity';
import { filesGoSoon, issueOf, stateOf } from '../../src/logic/posts';
import { happened, post, target } from '../fake';

const ALL = { connect: true, retry: true, confirm: true };

describe('what can be done about a problem', () => {
  it('puts looking first for a post that may already be up, and sending again last', () => {
    expect(stepsFor('unsure', { accountReady: true, hasAddress: true, can: ALL })).toEqual(['look', 'isThere', 'sendAgain']);
  });

  it('leaves out every step the host cannot do', () => {
    expect(stepsFor('unsure', { accountReady: true, hasAddress: false, can: { connect: true, retry: false, confirm: false } })).toEqual([]);
    expect(stepsFor('unsure', { accountReady: true, hasAddress: false, can: { connect: false, retry: true, confirm: false } })).toEqual(['sendAgain']);
    expect(stepsFor('retrying', { accountReady: true, hasAddress: true, can: { connect: true, retry: false, confirm: true } })).toEqual([]);
    expect(stepsFor('reconnect', { accountReady: true, hasAddress: true, can: { connect: false, retry: true, confirm: true } })).toEqual([]);
  });

  it('asks for a sign-in when the account is signed out, and offers sending again when it is not', () => {
    expect(stepsFor('failed', { accountReady: false, hasAddress: true, can: ALL })).toEqual(['signIn']);
    expect(stepsFor('failed', { accountReady: true, hasAddress: true, can: ALL })).toEqual(['sendAgain']);
    expect(stepsFor('retrying', { accountReady: true, hasAddress: true, can: ALL })).toEqual(['tryNow']);
    expect(stepsFor('reconnect', { accountReady: true, hasAddress: true, can: ALL })).toEqual(['connectAgain']);
  });
});

describe('the state of a post with a problem', () => {
  const state = (...targets: ReturnType<typeof target>[]) => stateOf(post('1', null, { targets }));

  it('is never plain success when one network has it and another has not', () => {
    expect(state(target('ig', 'posted'), target('fb', 'failed'))).toBe('attention');
    expect(state(target('ig', 'posted'), target('tt', 'unsure'))).toBe('attention');
    expect(state(target('ig', 'posted'), target('pin', 'waiting', { nextTryAt: '2026-06-10T14:31:00.000Z' }))).toBe('attention');
    expect(state(target('ig', 'posted'), target('yt', 'posted'))).toBe('posted');
  });

  it('calls a post that failed everywhere failed, and one that is only being tried again sending', () => {
    expect(state(target('fb', 'failed'))).toBe('failed');
    expect(state(target('pin', 'sending', { nextTryAt: '2026-06-10T14:31:00.000Z' }))).toBe('sending');
    expect(state(target('tt', 'unsure'))).toBe('attention');
  });

  it('reads a next try as trying again only while the post is not up', () => {
    expect(issueOf({ status: 'waiting', nextTryAt: '2026-06-10T14:31:00.000Z' })).toBe('retrying');
    expect(issueOf({ status: 'posted', nextTryAt: '2026-06-10T14:31:00.000Z' })).toBeNull();
    expect(issueOf({ status: 'waiting', nextTryAt: null })).toBeNull();
    expect(issueOf({ status: 'unsure' })).toBe('unsure');
  });
});

describe('the list of what happened', () => {
  it('counts everything but a plain success as needing a look', () => {
    expect((['posted', 'retrying', 'failed', 'unsure', 'reconnect'] as const).map((kind) => needsLook({ kind }))).toEqual([false, true, true, true, true]);
  });

  const at = (day: number, hour: number) => new Date(2026, 5, day, hour).toISOString();

  it('takes the host at its word once a problem is solved', () => {
    expect(needsLook({ kind: 'failed', needsLook: false })).toBe(false);
    expect(needsLook({ kind: 'posted', needsLook: true })).toBe(true);
  });

  it('joins the tries of one post on one account into one line, the newest on top', () => {
    const threads = threadsOf([
      happened('t2', 'retrying', { at: at(10, 10), tries: 2, postId: '1', accountId: 'pin' }),
      happened('t1', 'retrying', { at: at(10, 9), tries: 1, postId: '1', accountId: 'pin' }),
      happened('t3', 'posted', { at: at(10, 11), tries: 3, postId: '1', accountId: 'pin' }),
      happened('other', 'posted', { at: at(10, 9), postId: '1', accountId: 'ig' }),
      happened('next', 'failed', { at: at(10, 12), postId: '2', accountId: 'pin' }),
      // The same entry arriving again with a later page is not a second step.
      happened('t1', 'retrying', { at: at(10, 9), tries: 1, postId: '1', accountId: 'pin' }),
    ]);
    expect(threads.map((thread) => [thread.entry.id, thread.steps.map((step) => step.id)])).toEqual([
      ['next', ['next']],
      ['t3', ['t1', 't2', 't3']],
      ['other', ['other']],
    ]);
    expect(needsLook(threads[1]?.entry ?? { kind: 'failed' })).toBe(false);
  });

  it('joins what is about no post by account, and keeps accounts apart', () => {
    const threads = threadsOf([
      happened('r1', 'reconnect', { postId: null, accountId: 'li', at: at(8, 9) }),
      happened('r2', 'reconnect', { postId: null, accountId: 'li', at: at(9, 9) }),
      happened('r3', 'reconnect', { postId: null, accountId: 'fb', at: at(9, 10) }),
    ]);
    expect(threads.map((thread) => thread.steps.map((step) => step.id))).toEqual([['r3'], ['r1', 'r2']]);
  });

  it('groups by day, newest first, each thread on the day of its newest entry', () => {
    const days = groupByDay(
      threadsOf([
        happened('a', 'posted', { at: at(9, 18), postId: 'a' }),
        happened('b1', 'retrying', { at: at(9, 20), postId: 'b' }),
        happened('b2', 'failed', { at: at(10, 9), postId: 'b', tries: 2 }),
        happened('c', 'posted', { at: at(10, 14), postId: 'c' }),
      ]),
    );
    expect(days.map((group) => [group.day.getDate(), group.threads.map((thread) => thread.entry.id)])).toEqual([
      [10, ['c', 'b2']],
      [9, ['a']],
    ]);
  });
});

describe('a draft whose files are kept only for a time', () => {
  const NOW = new Date(2026, 5, 10, 12);
  const draft = (days: number | null, files = 1) => ({ files: Array.from({ length: files }, () => ({}) as never), filesKeptUntil: days === null ? null : new Date(NOW.getTime() + days * 86_400_000).toISOString() });

  it('says so in its last five days, and not before', () => {
    expect(filesGoSoon(draft(6), NOW)).toBeNull();
    expect(filesGoSoon(draft(5), NOW)?.getDate()).toBe(15);
    expect(filesGoSoon(draft(0.5), NOW)).not.toBeNull();
    expect(filesGoSoon(draft(-1), NOW)).not.toBeNull();
  });

  it('says nothing for a draft without files or without a date', () => {
    expect(filesGoSoon(draft(2, 0), NOW)).toBeNull();
    expect(filesGoSoon(draft(null), NOW)).toBeNull();
    expect(filesGoSoon({ files: [{} as never], filesKeptUntil: 'soon' }, NOW)).toBeNull();
  });
});
