import { describe, expect, it } from 'vitest';
import { boardEntries, hoursFor, nextQueueTime } from '../../src/logic/board';
import { post, schedule, target } from '../fake';

const NOW = new Date('2026-06-10T12:00:00Z');
const FROM = new Date('2026-06-09T00:00:00Z');
const TO = new Date('2026-06-16T00:00:00Z');
const show = (entries: ReturnType<typeof boardEntries>) => entries.map((entry) => `${entry.post.id}${entry.ghost ? '~' : ''} ${entry.at.toISOString().slice(5, 16)}`);

describe('where posts stand on the board', () => {
  it('puts a post at its own time, and leaves out cancelled posts and other weeks', () => {
    const posts = [
      post('a', '2026-06-11T09:00:00Z'),
      post('gone', '2026-06-11T10:00:00Z', { targets: [target('ig', 'cancelled')] }),
      post('far', '2026-06-20T09:00:00Z'),
      post('done', '2026-06-09T09:00:00Z', { targets: [target('ig', 'posted')] }),
    ];
    expect(show(boardEntries(posts, [], FROM, TO, NOW))).toEqual(['done 06-09T09:00', 'a 06-11T09:00']);
  });

  it('gives posts waiting in a schedule its coming times, oldest post first', () => {
    const daily = schedule('s', { times: ['09:00'] });
    const posts = [post('second', null, { scheduleId: 's', createdAt: '2026-06-02T00:00:00Z' }), post('first', null, { scheduleId: 's', createdAt: '2026-06-01T00:00:00Z' })];
    expect(show(boardEntries(posts, [daily], FROM, TO, NOW))).toEqual(['first 06-11T09:00', 'second 06-12T09:00']);
  });

  it('leaves the later times of a schedule free, also when it starts again after its last post', () => {
    const daily = schedule('s', { times: ['09:00'], repeat: true });
    const posts = [post('one', null, { scheduleId: 's', createdAt: '2026-06-01T00:00:00Z' }), post('two', null, { scheduleId: 's', createdAt: '2026-06-02T00:00:00Z' })];
    expect(show(boardEntries(posts, [daily], FROM, TO, NOW))).toEqual(['one 06-11T09:00', 'two 06-12T09:00']);
  });

  it('follows the place a post was given in its schedule before its age', () => {
    const daily = schedule('s', { times: ['09:00'] });
    const posts = [post('old', null, { scheduleId: 's', createdAt: '2026-06-01T00:00:00Z', order: 1 }), post('new', null, { scheduleId: 's', createdAt: '2026-06-02T00:00:00Z', order: 0 })];
    expect(show(boardEntries(posts, [daily], FROM, TO, NOW))).toEqual(['new 06-11T09:00', 'old 06-12T09:00']);
  });

  it('repeats one post: its own time first, then a ghost at every later time', () => {
    const repeat = schedule('r', { days: [3, 5], times: ['10:00'], repeat: true, single: true });
    const posts = [post('p', '2026-06-10T10:00:00Z', { scheduleId: 'r', targets: [target('ig', 'posted')] }), post('q', '2026-06-12T10:00:00Z', { scheduleId: 'r' })];
    // Friday the 12th is the post itself; Wednesday the 17th would be the first ghost, outside this week.
    expect(show(boardEntries(posts, [repeat], FROM, TO, NOW))).toEqual(['p 06-10T10:00', 'q 06-12T10:00']);
    expect(show(boardEntries(posts, [repeat], FROM, new Date('2026-06-20T00:00:00Z'), NOW))).toContain('q~ 06-17T10:00');
  });

  it('shows nothing for a paused schedule or one that does not start again', () => {
    const posts = [post('one', null, { scheduleId: 's' })];
    expect(boardEntries(posts, [schedule('s', { paused: true })], FROM, TO, NOW)).toEqual([]);
    expect(show(boardEntries(posts, [schedule('s')], FROM, TO, NOW))).toEqual(['one 06-11T09:00']);
  });

  it('knows the time a new post in a schedule would get: the first one nothing waits for', () => {
    const daily = schedule('s', { times: ['09:00'] });
    const at = (posts: Parameters<typeof nextQueueTime>[1]) => nextQueueTime(daily, posts, NOW)?.toISOString().slice(5, 16);
    expect(at([])).toBe('06-11T09:00');
    expect(at([post('a', null, { scheduleId: 's' }), post('b', null, { scheduleId: 's' })])).toBe('06-13T09:00');
    // A post of the schedule that has its own time holds that time, and the line goes on behind it.
    expect(at([post('a', '2026-06-11T09:00:00Z', { scheduleId: 's' })])).toBe('06-12T09:00');
    // With an earlier time of the schedule standing empty, hosts differ on where a new post would go: no answer.
    expect(at([post('a', '2026-06-12T09:00:00Z', { scheduleId: 's' })])).toBeUndefined();
    expect(at([post('gone', null, { scheduleId: 's', targets: [target('ig', 'cancelled')] }), post('other', null, { scheduleId: 'z' })])).toBe('06-11T09:00');
    // What it says is where the board draws the next waiting post.
    const next = [post('a', null, { scheduleId: 's' }), post('b', null, { scheduleId: 's', createdAt: '2026-06-02T08:00:00.000Z' })];
    expect(show(boardEntries([...next, post('new', null, { scheduleId: 's', createdAt: '2026-06-03T08:00:00.000Z' })], [daily], FROM, TO, NOW)).at(-1)).toBe(`new ${at(next)}`);
    expect(nextQueueTime(schedule('s', { paused: true }), [], NOW)).toBeNull();
  });

  it('gives every entry a key of its own', () => {
    const daily = schedule('s', { repeat: true, single: true });
    const keys = boardEntries([post('one', null, { scheduleId: 's' })], [daily], FROM, TO, NOW).map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBe(5);
  });

  it('grows the hours shown to hold an early or a late post', () => {
    expect(hoursFor([600, 900])).toEqual({ first: 7, last: 21 });
    expect(hoursFor([330, 1350])).toEqual({ first: 5, last: 23 });
    expect(hoursFor([0, 1439])).toEqual({ first: 0, last: 23 });
  });
});
