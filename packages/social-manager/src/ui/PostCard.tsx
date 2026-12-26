import type { CSSProperties, KeyboardEvent, PointerEvent, ReactElement } from 'react';
import type { Schedule } from '../client/types';
import type { BoardEntry } from '../logic/board';
import { compactNumber, dayWord } from '../logic/format';
import { coverOf, headlineOf, kindOfFiles, networksOf, type PostState, smallPicture, stateOf } from '../logic/posts';
import { clockTime, minutesOfDay } from '../logic/time';
import type { Strings } from '../strings';
import type { IconName } from './icons';
import { cx, Icon, Picture } from './kit';
import { NetworkLogos } from './NetworkLogo';
import { kindIcon } from './PostState';

export interface CardWords {
  strings: Strings;
  locale: string | undefined;
  now: Date;
  schedules: readonly Schedule[];
}

/** What a card says about its post: the words under the picture and the small icon beside the time. */
export function cardFacts(entry: BoardEntry, words: CardWords): { state: PostState; headline: string; line: string; icon: IconName | null; time: string; label: string } {
  const { strings, locale, now, schedules } = words;
  const { post } = entry;
  const state = stateOf(post, schedules);
  const headline = headlineOf(post) || strings.textPost;
  const kind = kindOfFiles(post.files);
  const likes = post.results?.likes;
  const line = entry.ghost ? headline : state === 'posted' && typeof likes === 'number' ? strings.likesCount(compactNumber(likes, locale)) : state === 'failed' ? strings.didNotGoOut : state === 'attention' ? strings.stateAttention : headline;
  const icon: IconName | null = entry.ghost || state === 'repeats' ? 'repeat' : state === 'failed' || state === 'attention' ? 'alert' : state === 'posted' ? 'check' : state === 'sending' ? 'send' : kind === 'video' ? 'video' : kind === 'document' ? 'doc' : null;
  const time = clockTime(minutesOfDay(entry.at));
  const stateWord = state === 'failed' ? `, ${strings.stateFailed}` : state === 'attention' ? `, ${strings.stateAttention}` : state === 'posted' ? `, ${strings.statePosted}` : '';
  return { state, headline, line, icon, time, label: `${strings.postLabel(line, time, dayWord(entry.at, now, strings, locale))}${line === headline ? '' : `, ${headline}`}${stateWord}` };
}

export interface PostCardProps {
  entry: BoardEntry;
  words: CardWords;
  selected: boolean;
  style: CSSProperties;
  movable: boolean;
  hintId: string;
  onOpen: () => void;
  onPointerDown?: (event: PointerEvent<HTMLButtonElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

/** One post on the week board: its picture, its time, the networks it goes to. */
export function PostCard({ entry, words, selected, style, movable, hintId, onOpen, onPointerDown, onKeyDown }: PostCardProps): ReactElement {
  const facts = cardFacts(entry, words);
  const cover = coverOf(entry.post);
  return (
    <button
      type="button"
      className={cx('sm-post', entry.ghost && 'is-ghost', !cover && 'is-text', (facts.state === 'failed' || facts.state === 'attention') && 'is-failed')}
      data-sm-entry={entry.key}
      aria-pressed={selected}
      aria-label={facts.label}
      aria-describedby={movable ? hintId : undefined}
      aria-keyshortcuts={movable ? 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight' : undefined}
      style={style}
      onClick={onOpen}
      onPointerDown={movable ? onPointerDown : undefined}
      onKeyDown={movable ? onKeyDown : undefined}
    >
      {cover ? <Picture src={smallPicture(cover)} /> : null}
      <span className="sm-post-label">
        <b>
          {!cover && entry.post.files.length > 0 ? <Icon name={kindIcon(entry.post.files)} /> : null}
          {facts.line}
        </b>
      </span>{' '}
      <span className="sm-post-time sm-num">
        {facts.icon ? <Icon name={facts.icon} /> : null}
        <span data-sm-time="">{facts.time}</span>
      </span>
      <NetworkLogos networks={networksOf(entry.post)} limit={3} />
    </button>
  );
}
