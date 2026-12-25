import { describe, expect, it } from 'vitest';
import { occurrences, nextOccurrence, sentenceOf, ruleOfPreset, presetOfRule, freeSlots, validRule } from '../../src/logic/schedule';
import { clockTime, dateOfField, daysBetween, fieldValue, instantOf, minutesOf, wallTime } from '../../src/logic/time';
import { defaultStrings } from '../../src/strings';
import type { Schedule } from '../../src/client/types';

const iso = (date: Date) => date.toISOString();

describe('wall clocks in a named time zone', () => {
  it('reads the wall time of an instant, with Monday as day 1', () => {
    expect(wallTime(Date.UTC(2026, 0, 5, 4, 30), 'Asia/Kolkata')).toEqual({ year: 2026, month: 1, day: 5, hour: 10, minute: 0, weekday: 1 });
    expect(wallTime(Date.UTC(2026, 0, 4, 23, 0), 'America/New_York').weekday).toBe(7);
  });

  it('finds the instant of a wall time in summer and in winter', () => {
    expect(iso(instantOf(2026, 1, 15, 600, 'America/New_York'))).toBe('2026-01-15T15:00:00.000Z');
    expect(iso(instantOf(2026, 7, 15, 600, 'America/New_York'))).toBe('2026-07-15T14:00:00.000Z');
    expect(iso(instantOf(2026, 7, 15, 600, 'Asia/Kolkata'))).toBe('2026-07-15T04:30:00.000Z');
  });

  it('moves a time the clock skips to just after the skip', () => {
    // On 8 March 2026 clocks in New York go from 02:00 straight to 03:00.
    expect(iso(instantOf(2026, 3, 8, 150, 'America/New_York'))).toBe('2026-03-08T07:30:00.000Z');
    // On 29 March 2026 clocks in Berlin go from 02:00 straight to 03:00.
    expect(iso(instantOf(2026, 3, 29, 150, 'Europe/Berlin'))).toBe('2026-03-29T01:30:00.000Z');
  });

  it('takes a time that happens twice the first time', () => {
    // On 1 November 2026 01:30 happens twice in New York: 05:30 and 06:30 UTC.
    expect(iso(instantOf(2026, 11, 1, 90, 'America/New_York'))).toBe('2026-11-01T05:30:00.000Z');
    // On 25 October 2026 02:30 happens twice in Berlin: 00:30 and 01:30 UTC.
    expect(iso(instantOf(2026, 10, 25, 150, 'Europe/Berlin'))).toBe('2026-10-25T00:30:00.000Z');
  });

  it('turns clock words into minutes and back', () => {
    expect(minutesOf('18:05')).toBe(1085);
    expect(clockTime(1085)).toBe('18:05');
    expect(clockTime(-15)).toBe('23:45');
    expect(minutesOf('25:00')).toBe(0);
  });

  it('reads and writes the value of a day and time field', () => {
    const date = new Date(2026, 4, 9, 7, 5);
    expect(fieldValue(date)).toBe('2026-05-09T07:05');
    expect(dateOfField('2026-05-09T07:05')?.getTime()).toBe(date.getTime());
    expect(dateOfField('nonsense')).toBeNull();
    expect(daysBetween(new Date(2026, 2, 7, 23, 0), new Date(2026, 2, 9, 1, 0))).toBe(2);
  });
});

describe('repeating rules', () => {
  const rule = { days: [1, 3, 5], times: ['10:00'], timeZone: 'America/New_York' };

  it('keeps the wall time the same across the change to summer time', () => {
    const found = occurrences(rule, new Date('2026-03-02T00:00:00Z'), new Date('2026-03-14T00:00:00Z')).map(iso);
    expect(found).toEqual([
      '2026-03-02T15:00:00.000Z',
      '2026-03-04T15:00:00.000Z',
      '2026-03-06T15:00:00.000Z',
      '2026-03-09T14:00:00.000Z',
      '2026-03-11T14:00:00.000Z',
      '2026-03-13T14:00:00.000Z',
    ]);
  });

  it('fires once, not twice, at a time the clock repeats, and once at a time it skips', () => {
    const night = { days: [7], times: ['01:30', '02:30'], timeZone: 'America/New_York' };
    expect(occurrences(night, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-02T00:00:00Z')).map(iso)).toEqual(['2026-11-01T05:30:00.000Z', '2026-11-01T07:30:00.000Z']);
    expect(occurrences(night, new Date('2026-03-08T00:00:00Z'), new Date('2026-03-09T00:00:00Z')).map(iso)).toEqual(['2026-03-08T06:30:00.000Z', '2026-03-08T07:30:00.000Z']);
  });

  it('uses the weekday of the rule\'s own zone, not of the computer', () => {
    // 23:30 on Sunday in Auckland is still Sunday morning in UTC.
    const late = { days: [7], times: ['23:30'], timeZone: 'Pacific/Auckland' };
    const found = occurrences(late, new Date('2026-06-01T00:00:00Z'), new Date('2026-06-08T00:00:00Z'));
    expect(found.map(iso)).toEqual(['2026-06-07T11:30:00.000Z']);
    expect(wallTime(found[0] ?? 0, 'Pacific/Auckland').weekday).toBe(7);
  });

  it('gives the next time after an instant, and nothing for a rule with no day', () => {
    expect(iso(nextOccurrence(rule, new Date('2026-03-06T15:00:00Z')) ?? new Date(0))).toBe('2026-03-09T14:00:00.000Z');
    expect(nextOccurrence({ ...rule, days: [] }, new Date())).toBeNull();
    expect(validRule({ ...rule, timeZone: 'Mars/Olympus' })).toBe(false);
    expect(validRule({ ...rule, times: ['9am'] })).toBe(false);
  });

  it('says the rule in words', () => {
    expect(sentenceOf({ days: [3, 5], times: ['10:00'] }, defaultStrings)).toBe('Every Wed, Fri at 10:00');
    expect(sentenceOf({ days: [1, 2, 3, 4, 5, 6, 7], times: ['18:00', '09:00'] }, defaultStrings)).toBe('Every day at 09:00, 18:00');
    expect(sentenceOf({ days: [6], times: ['08:15'] }, defaultStrings)).toBe('Every Saturday at 08:15');
  });

  it('turns presets into days and times, and back', () => {
    const picked = { weekday: 4, time: '11:30' };
    expect(ruleOfPreset('day', picked)).toEqual({ days: [1, 2, 3, 4, 5, 6, 7], times: ['11:30'] });
    expect(ruleOfPreset('two', picked).times).toEqual(['09:00', '18:00']);
    expect(ruleOfPreset('week', picked)).toEqual({ days: [4], times: ['11:30'] });
    expect(ruleOfPreset('week', picked, { days: [2] }).days).toEqual([2]);
    expect(ruleOfPreset('own', picked, { days: [5, 1] }).days).toEqual([1, 5]);
    expect(ruleOfPreset('own', picked, { days: [1, 2, 3, 4, 5, 6, 7] }).days).toEqual([4]);
    expect(presetOfRule({ days: [1, 2, 3, 4, 5, 6, 7], times: ['a', 'b', 'c'] })).toBe('three');
    expect(presetOfRule({ days: [2], times: ['10:00'] })).toBe('week');
    expect(presetOfRule({ days: [2, 4], times: ['10:00'] })).toBe('own');
  });

  it('offers the free times of running schedules, away from posts and never in the past', () => {
    const schedule: Schedule = { id: 's1', name: 'Morning', days: [1, 2, 3, 4, 5, 6, 7], times: ['09:00'], timeZone: 'UTC', paused: false, repeat: false, accountIds: [] };
    const from = new Date('2026-06-01T00:00:00Z');
    const to = new Date('2026-06-04T00:00:00Z');
    const now = new Date('2026-06-01T12:00:00Z');
    const taken = [new Date('2026-06-02T10:00:00Z')];
    expect(freeSlots([schedule], taken, from, to, now).map((slot) => iso(slot.at))).toEqual(['2026-06-03T09:00:00.000Z']);
    expect(freeSlots([{ ...schedule, paused: true }], [], from, to, now)).toEqual([]);
    expect(freeSlots([{ ...schedule, single: true }], [], from, to, now)).toEqual([]);
  });
});
