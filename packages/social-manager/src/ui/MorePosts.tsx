import { type ReactElement, useEffect, useId, useRef, useState } from 'react';
import type { SocialPost } from '../client/types';
import type { BoardEntry } from '../logic/board';
import { clockTime, minutesOfDay } from '../logic/time';
import { cx } from './kit';
import { type CardWords, cardFacts } from './PostCard';
import { PostStateLabel } from './PostState';

export interface MorePostsProps {
  /** The posts that found no room on the board, in order of time. */
  entries: readonly BoardEntry[];
  words: CardWords;
  top: number;
  /** True in the last days of the week, where the list opens towards the start. */
  end: boolean;
  onOpenPost: (post: SocialPost) => void;
}

/**
 * The mark for posts that stand too close together to be drawn: "+4". It
 * opens a list of them with time, headline and state, each one to press.
 * Escape or a press beside it closes the list.
 */
export function MorePosts({ entries, words, top, end, onOpenPost }: MorePostsProps): ReactElement {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const first = entries[0];
  const label = words.strings.morePosts(entries.length, first ? clockTime(minutesOfDay(first.at)) : '');
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('li button')?.focus();
    const away = (event: PointerEvent) => (event.target instanceof Node && box.current?.contains(event.target) ? undefined : setOpen(false));
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  return (
    <div
      ref={box}
      className={cx('sm-more', open && 'is-open', end && 'is-end')}
      style={{ top }}
      data-sm-holds={entries.map((entry) => entry.key).join(' ')}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        box.current?.querySelector('button')?.focus();
      }}
      onBlur={(event) => (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget) ? setOpen(false) : undefined)}
    >
      <button type="button" className="sm-more-count sm-num" aria-label={label} aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(!open)}>
        +{entries.length}
      </button>
      {open ? (
        <ul id={listId} className="sm-more-list" aria-label={label}>
          {entries.map((entry) => {
            const facts = cardFacts(entry, words);
            return (
              <li key={entry.key}>
                <button type="button" onClick={() => (setOpen(false), onOpenPost(entry.post))}>
                  <time className="sm-num">{facts.time}</time>
                  <strong>{facts.headline}</strong>
                  <PostStateLabel state={entry.ghost ? 'repeats' : facts.state} strings={words.strings} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
