import type { ActivityEntry, ActivityKind } from '../client/types';
import type { TargetIssue } from './posts';
import { startOfDay } from './time';

/** Everything but a post that simply went out wants the person to look, until the host says it is solved. */
export const needsLook = (entry: Pick<ActivityEntry, 'kind' | 'needsLook'>): boolean => entry.needsLook ?? entry.kind !== 'posted';

/** What happened to one post on one account: where it stands now, and each step that led there. */
export interface ActivityThread {
  /** The newest entry: the state of things. */
  entry: ActivityEntry;
  /** Every entry of the thread, oldest first, the newest included. */
  steps: ActivityEntry[];
}

/**
 * Joins the entries of one post on one account, since each try is an entry
 * of its own. Entries about no post, such as an account that has to be
 * connected again, are joined by account and kind. Newest thread first.
 */
export function threadsOf(entries: readonly ActivityEntry[]): ActivityThread[] {
  const threads = new Map<string, ActivityEntry[]>();
  for (const entry of entries) {
    const key = entry.postId !== null ? `post ${entry.postId} ${entry.accountId ?? ''}` : `${entry.kind} ${entry.accountId ?? entry.id}`;
    const held = threads.get(key);
    if (held) held.push(entry);
    else threads.set(key, [entry]);
  }
  return [...threads.values()]
    .map((steps) => {
      const sorted = [...new Map(steps.map((step) => [step.id, step])).values()].sort((x, y) => x.at.localeCompare(y.at) || x.tries - y.tries);
      return { entry: sorted[sorted.length - 1] as ActivityEntry, steps: sorted };
    })
    .sort((x, y) => y.entry.at.localeCompare(x.entry.at));
}

export interface ActivityDay {
  day: Date;
  threads: ActivityThread[];
}

/** Newest first, with the threads of one day together. A thread stands on the day of its newest entry. */
export function groupByDay(threads: readonly ActivityThread[]): ActivityDay[] {
  const days: ActivityDay[] = [];
  for (const thread of [...threads].sort((x, y) => y.entry.at.localeCompare(x.entry.at))) {
    const day = startOfDay(new Date(thread.entry.at));
    const last = days[days.length - 1];
    if (last && last.day.getTime() === day.getTime()) last.threads.push(thread);
    else days.push({ day, threads: [thread] });
  }
  return days;
}

/** What the person can do about a problem. */
export type Step = 'signIn' | 'connectAgain' | 'tryNow' | 'look' | 'isThere' | 'sendAgain';

export interface StepFacts {
  /** False when the network signed the account out. */
  accountReady: boolean;
  /** An https address at which the person can look for the post. */
  hasAddress: boolean;
  can: { connect: boolean; retry: boolean; confirm: boolean };
}

/**
 * The buttons for a problem, in order. A post that may already be up offers
 * "look" first and never sends by itself: "send again" is the person's choice.
 * A step the host cannot do is left out.
 */
export function stepsFor(kind: ActivityKind | TargetIssue, facts: StepFacts): Step[] {
  const { can } = facts;
  const steps: Step[] = [];
  if (kind === 'reconnect') return can.connect ? ['connectAgain'] : [];
  if (kind === 'retrying') return can.retry ? ['tryNow'] : [];
  if (kind === 'failed') {
    if (!facts.accountReady) return can.connect ? ['signIn'] : [];
    return can.retry ? ['sendAgain'] : [];
  }
  if (kind === 'unsure') {
    if (facts.hasAddress) steps.push('look');
    if (can.confirm) steps.push('isThere');
    if (can.retry) steps.push('sendAgain');
  }
  return steps;
}
