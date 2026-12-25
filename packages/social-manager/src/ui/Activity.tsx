import { type ReactElement, useEffect, useMemo, useState } from 'react';
import { type ActivityThread, groupByDay, needsLook, threadsOf } from '../logic/activity';
import { dayWord } from '../logic/format';
import { rulesFor } from '../logic/networks';
import { clockTime, minutesOfDay } from '../logic/time';
import { isWaiting } from '../state/resource';
import { useManager, useManagerState } from './context';
import { Button, cx, Icon, Segmented, Skeleton, Switch, WaitNote } from './kit';
import { NetworkLogo } from './NetworkLogo';
import { Pane } from './Pane';
import { ProblemSteps } from './ProblemSteps';

export interface ActivityProps {
  onClose: () => void;
  /** Left out, an entry has no "See post". */
  onOpenPost?: (postId: string) => void;
}

function Entry({ thread, open, onToggle, onOpenPost }: { thread: ActivityThread; open: boolean; onToggle: () => void; onOpenPost: ((postId: string) => void) | undefined }): ReactElement {
  const { store, strings, can } = useManager();
  const { entry, steps } = thread;
  const known = useManagerState((state) => entry.postId !== null && state.posts.data.some((post) => post.id === entry.postId));
  const signedOut = useManagerState((state) => state.overview.data.accounts.some((account) => account.id === entry.accountId && !account.ready));
  const name = rulesFor(entry.network).name;
  const time = (at: string) => clockTime(minutesOfDay(new Date(at)));
  const bad = needsLook(entry);
  const sameDay = (at: string) => new Date(at).toDateString() === new Date(entry.at).toDateString();
  const next =
    entry.kind === 'retrying' ? (entry.nextTryAt ? strings.triedAgainAt(time(entry.nextTryAt)) : strings.triedAgainSoon) : entry.kind === 'unsure' ? strings.lookFirst(name) : entry.kind === 'failed' && signedOut && can.connect && can.retry ? strings.signInThenSend : '';
  // "Connect again" is asked for more than one reason, some of them days ahead, so only the event's own sentence says which.
  const said = entry.kind === 'reconnect' ? entry.message : '';
  const copy = (reference: string) => {
    const done = () => store.say(strings.copied(reference));
    navigator.clipboard?.writeText(reference).then(done, (error: unknown) => store.report(error, 'copy'));
  };
  return (
    <li className={cx('sm-log', bad ? 'is-bad' : 'is-ok')}>
      <Icon name={entry.kind === 'posted' ? 'check' : entry.kind === 'retrying' ? 'clock' : 'alert'} />
      <div>
        <h3>{said || strings.activityTitle[entry.kind](name)}</h3>
        <p>{[entry.reason || (bad && !said ? entry.message : ''), next].filter(Boolean).join(' ')}</p>
        {bad ? <ProblemSteps kind={entry.kind} network={entry.network} accountId={entry.accountId} postId={entry.postId} /> : null}
        <div className="sm-steps is-quiet">
          <Button quiet aria-expanded={open} onClick={onToggle}>
            {open ? strings.hideDetails : strings.details}
          </Button>
          {known && entry.postId !== null && onOpenPost ? (
            <Button quiet onClick={() => onOpenPost(entry.postId ?? '')}>
              {strings.seeThePost}
            </Button>
          ) : null}
        </div>
        {open ? (
          <ul className="sm-tries sm-num">
            {steps.map((step) => (
              <li key={step.id}>
                {sameDay(step.at) ? time(step.at) : store.dayAndTime(new Date(step.at)).join(' ')} {step.message}
              </li>
            ))}
            {entry.reference ? (
              <li>
                {strings.supportNumber(entry.reference)}{' '}
                <button type="button" onClick={() => copy(entry.reference ?? '')}>
                  {strings.copy}
                </button>
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>
      <NetworkLogo network={entry.network} />
      <time className="sm-small sm-num" dateTime={entry.at}>
        {time(entry.at)}
      </time>
    </li>
  );
}

/**
 * What happened to the posts: what went out, what is being tried again,
 * what failed and what may or may not be up, each with its reason and what
 * to do. Below it, the choice of emails.
 */
export function Activity({ onClose, onOpenPost }: ActivityProps): ReactElement {
  const { store, strings, can, locale } = useManager();
  const activity = useManagerState((state) => state.activity);
  const attention = useManagerState((state) => state.attention);
  const more = useManagerState((state) => state.activityMore);
  const notices = useManagerState((state) => state.notices);
  const [filter, setFilter] = useState<'all' | 'look'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const waiting = isWaiting(activity);
  const all = useMemo(() => threadsOf(activity.data), [activity.data]);
  const look = useMemo(() => threadsOf(attention.data).filter((thread) => needsLook(thread.entry)), [attention.data]);
  const days = groupByDay(filter === 'all' ? all : look);
  const now = store.now();
  useEffect(() => {
    store.load('activity', true);
    store.load('attention', true);
    if (can.notices) store.load('notices', true);
  }, [store, can.notices]);
  useEffect(() => {
    if (activity.loaded) store.activitySeen();
    // Told once for each opening, when the list has arrived.
  }, [activity.loaded, store]);

  return (
    <Pane label={strings.activity} kind="schedules" onClose={onClose}>
      <header>
        <h2>{strings.activity}</h2>
        <span className="sm-spacer" />
        <Button quiet iconOnly icon="x" aria-label={strings.close} data-sm-autofocus="" onClick={onClose} />
      </header>
      <div className="sm-pane-in">
        <Segmented
          label={strings.activity}
          value={filter}
          onChange={setFilter}
          options={[
            // While older entries are still to come, a number would be a wrong one.
            { value: 'all', label: strings.everything, count: activity.loaded && !more.next ? all.length : undefined },
            { value: 'look', label: strings.needsLook, count: look.length },
          ]}
        />
        <WaitNote state={activity.loaded ? 'ready' : activity.state} strings={strings} onRetry={() => store.load('activity')} />
        {waiting ? (
          <div aria-busy="true">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="sm-log-skel" />
            ))}
          </div>
        ) : days.length === 0 && activity.loaded ? (
          <p className="sm-small sm-log-none">{filter === 'all' ? strings.noActivity : strings.nothingNeedsYou}</p>
        ) : (
          days.map((group) => (
            <section key={group.day.getTime()}>
              <h3 className="sm-log-day">{dayWord(group.day, now, strings, locale)}</h3>
              <ul>
                {group.threads.map((thread) => {
                  const id = thread.steps[0]?.id ?? thread.entry.id;
                  return <Entry key={id} thread={thread} open={open === id} onToggle={() => setOpen(open === id ? null : id)} onOpenPost={onOpenPost} />;
                })}
              </ul>
            </section>
          ))
        )}
        {more.next && filter === 'all' ? (
          <div className="sm-more">
            <Button busy={more.state === 'loading' || more.state === 'slow'} onClick={() => store.loadMoreActivity()}>
              {more.state === 'failed' || more.state === 'offline' ? strings.retry : strings.showOlder}
            </Button>
          </div>
        ) : null}
        {can.notices && notices.data ? (
          <ul className="sm-set sm-log-mail">
            <li>
              <Icon name="bell" />
              <span>{strings.emailWhenFails}</span>
              <Switch checked={notices.data.failed} label={strings.emailWhenFails} onChange={(failed) => void store.saveNotices({ failed, posted: notices.data?.posted ?? false })} />
            </li>
            <li>
              <Icon name="check" />
              <span>{strings.emailWhenPosted}</span>
              <Switch checked={notices.data.posted} label={strings.emailWhenPosted} onChange={(posted) => void store.saveNotices({ failed: notices.data?.failed ?? false, posted })} />
            </li>
          </ul>
        ) : null}
      </div>
    </Pane>
  );
}

/** The bell at the end of a page's bar, with the number of things that need a look. */
export function ActivityBell({ onOpen, open }: { onOpen: () => void; open: boolean }): ReactElement | null {
  const { strings, can } = useManager();
  const attention = useManagerState((state) => state.attention.data);
  const count = useMemo(() => threadsOf(attention).filter((thread) => needsLook(thread.entry)).length, [attention]);
  if (!can.activity) return null;
  return (
    <Button iconOnly icon="bell" className="sm-bell" aria-label={strings.activityCount(count)} aria-expanded={open} onClick={onOpen}>
      {count > 0 ? (
        <span className="sm-bell-count sm-num" aria-hidden="true">
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
    </Button>
  );
}
