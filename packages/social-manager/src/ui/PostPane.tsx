import { type ReactElement, useEffect, useState } from 'react';
import type { PostTarget, SocialPost } from '../client/types';
import { compactNumber, safeUrl } from '../logic/format';
import { rulesFor } from '../logic/networks';
import { isOpen, issueOf, kindOfFiles, stateOf } from '../logic/posts';
import { sentenceOf } from '../logic/schedule';
import { clockTime, dateOfField, fieldValue, minutesOfDay } from '../logic/time';
import { useManager, useManagerState } from './context';
import { Button, cx, Icon } from './kit';
import { LazyPreview } from './lazy-parts';
import { NetworkLogo } from './NetworkLogo';
import { Pane } from './Pane';
import { PostStateLabel } from './PostState';
import { ProblemSteps } from './ProblemSteps';

export interface PostPaneProps {
  postId: string;
  onClose: () => void;
  /** Left out, the Edit button is not shown. */
  onEdit?: (post: SocialPost) => void;
}

/** Why a post is not up on one account, what happens next, and what the person can do. */
function Why({ target, postId }: { target: PostTarget; postId: string }): ReactElement | null {
  const { strings, can } = useManager();
  const signedOut = useManagerState((state) => state.overview.data.accounts.some((account) => account.id === target.accountId && !account.ready));
  const issue = issueOf(target);
  if (!issue) return null;
  const name = rulesFor(target.network).name;
  const next =
    issue === 'retrying' ? (target.nextTryAt ? strings.triedAgainAt(clockTime(minutesOfDay(new Date(target.nextTryAt)))) : strings.triedAgainSoon) : issue === 'unsure' ? strings.lookFirst(name) : issue === 'failed' && signedOut && can.connect && can.retry ? strings.signInThenSend : '';
  return (
    <div className="sm-why">
      {[target.problem, next].filter(Boolean).join(' ')}
      <ProblemSteps kind={issue} network={target.network} accountId={target.accountId} postId={postId} url={target.url} />
    </div>
  );
}

/** One post: how it looks on each network, what came of it, and the ways to move, edit, copy or delete it. */
export function PostPane({ postId, onClose, onEdit }: PostPaneProps): ReactElement | null {
  const { store, strings, can, locale } = useManager();
  const post = useManagerState((state) => state.posts.data.find((entry) => entry.id === postId));
  const schedules = useManagerState((state) => state.schedules.data);
  const accounts = useManagerState((state) => state.overview.data.accounts);
  const [see, setSee] = useState<string | null>(null);
  const [when, setWhen] = useState('');
  const publishAt = post?.publishAt ?? null;
  useEffect(() => setWhen(publishAt ? fieldValue(new Date(publishAt)) : ''), [publishAt]);
  // A post that is gone, for example deleted from this panel, closes it.
  useEffect(() => {
    if (!post) onClose();
  }, [post, onClose]);
  if (!post) return null;

  const targets = post.targets.filter((target) => target.status !== 'cancelled');
  const shown = targets.find((target) => target.accountId === see) ?? targets[0];
  const state = stateOf(post, schedules);
  const open = isOpen(post);
  const schedule = post.scheduleId ? schedules.find((entry) => entry.id === post.scheduleId) : undefined;
  const account = (target: PostTarget) => accounts.find((entry) => entry.id === target.accountId);
  const results = post.results;
  const hasResults = results && [results.likes, results.comments, results.views].some((value) => typeof value === 'number');
  const figure = (value: number | null | undefined) => (typeof value === 'number' ? compactNumber(value, locale) : '–');
  const moveTo = (value: string) => {
    const at = dateOfField(value);
    if (!at || !publishAt || at.getTime() === Date.parse(publishAt)) return;
    void store.retime(post.id, at).then((moved) => (moved ? undefined : setWhen(fieldValue(new Date(publishAt)))));
  };

  const rowEnd = (target: PostTarget): ReactElement => {
    const url = safeUrl(target.url);
    if (target.status === 'posted') {
      return url ? (
        <a className="sm-state is-ok" href={url} target="_blank" rel="noopener noreferrer">
          <Icon name="open" />
          {strings.seePost}
        </a>
      ) : (
        <span className="sm-state is-ok">
          <Icon name="check" />
          {strings.statePosted}
        </span>
      );
    }
    const issue = issueOf(target);
    if (issue) {
      return (
        <span className="sm-state is-bad">
          <Icon name="alert" />
          {issue === 'failed' && account(target)?.ready === false ? strings.signedOutShort : strings.issue[issue]}
        </span>
      );
    }
    if (target.status === 'sending') return <span className="sm-state">{strings.stateSending}</span>;
    if (target.status === 'processing') return <span className="sm-state">{strings.stateProcessing}</span>;
    if (target.status === 'paused') return <span className="sm-state">{strings.statePaused}</span>;
    return <span className="sm-small sm-num">{publishAt ? clockTime(minutesOfDay(new Date(publishAt))) : strings.stateWaiting}</span>;
  };

  return (
    <Pane label={strings.post} onClose={onClose}>
      <header>
        <PostStateLabel state={state} strings={strings} />
        <span className="sm-spacer" />
        {can.drafts ? <Button quiet iconOnly icon="copy" aria-label={strings.duplicate} onClick={() => void store.duplicate(post)} /> : null}
        {can.cancel && open ? <Button quiet iconOnly icon="bin" aria-label={strings.deletePost} onClick={() => store.removePost(post.id)} /> : null}
        <Button quiet iconOnly icon="x" aria-label={strings.close} data-sm-autofocus="" onClick={onClose} />
      </header>
      <div className="sm-pane-in">
        {targets.length > 1 ? (
          <div className="sm-sees" role="group" aria-label={strings.accounts}>
            {targets.map((target) => (
              <button key={target.accountId} type="button" aria-pressed={target === shown} aria-label={strings.accountOn(target.accountName, rulesFor(target.network).name)} onClick={() => setSee(target.accountId)}>
                <NetworkLogo network={target.network} size="m" />
              </button>
            ))}
          </div>
        ) : null}
        {shown ? (
          <LazyPreview
            network={shown.network}
            name={account(shown)?.name ?? shown.accountName}
            handle={account(shown)?.handle}
            picture={account(shown)?.picture}
            text={post.text}
            title={post.title ?? ''}
            kind={kindOfFiles(post.files)}
            files={post.files}
            strings={strings}
          />
        ) : null}
        {hasResults ? (
          <div className="sm-results sm-num">
            {(
              [
                [results.likes, strings.likes],
                [results.comments, strings.comments],
                [results.views, strings.views],
              ] as const
            ).map(([value, unit]) => (
              <div key={unit}>
                <b>{figure(value)}</b>
                <span className="sm-small">{unit}</span>
              </div>
            ))}
          </div>
        ) : null}
        {state === 'repeats' && schedule ? (
          <div className="sm-note is-center is-inline">
            <Icon name="repeat" />
            <div>
              <h3>{sentenceOf(schedule, strings)}</h3>
              <span className="sm-small">{strings.untilYouStop}</span>
            </div>
            {can.editSchedules ? <Button onClick={() => void store.stopRepeat(post)}>{strings.stop}</Button> : null}
          </div>
        ) : null}
        <div className="sm-rows">
          {targets.map((target) => (
            <div className="sm-row" key={target.accountId}>
              <NetworkLogo network={target.network} />
              <span>{targets.filter((other) => other.network === target.network).length > 1 && target.accountName ? target.accountName : rulesFor(target.network).name}</span>
              {rowEnd(target)}
              {issueOf(target) ? <Why target={target} postId={post.id} /> : null}
            </div>
          ))}
        </div>
      </div>
      {open && ((can.retime && publishAt) || (can.edit && onEdit)) ? (
        <footer>
          {can.retime && publishAt ? (
            <input className={cx('sm-field', 'sm-spacer')} type="datetime-local" value={when} aria-label={strings.dayAndTime} onChange={(event) => setWhen(event.target.value)} onBlur={(event) => moveTo(event.target.value)} onKeyDown={(event) => (event.key === 'Enter' ? moveTo(event.currentTarget.value) : undefined)} />
          ) : (
            <span className="sm-spacer" />
          )}
          {can.edit && onEdit ? <Button onClick={() => onEdit(post)}>{strings.edit}</Button> : null}
        </footer>
      ) : null}
    </Pane>
  );
}
