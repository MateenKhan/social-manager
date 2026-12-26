import type { ReactElement } from 'react';
import type { SocialPost } from '../client/types';
import type { BoardEntry } from '../logic/board';
import { coverOf, networksOf, smallPicture } from '../logic/posts';
import type { FreeSlot } from '../logic/schedule';
import { clockTime, minutesOfDay } from '../logic/time';
import type { BoardDay } from './board-data';
import { useManager } from './context';
import { cx, Icon, Picture, Skeleton } from './kit';
import { NetworkLogos } from './NetworkLogo';
import { cardFacts, type CardWords } from './PostCard';
import { kindIcon, PostStateLabel } from './PostState';

export interface DayListProps {
  days: readonly BoardDay[];
  /** The offset of the day whose posts are listed. */
  chosen: number;
  onChoose: (offset: number) => void;
  words: CardWords;
  waiting: boolean;
  onOpenPost: (post: SocialPost) => void;
  onFill: (slot: FreeSlot) => void;
}

type Row = { at: Date; entry: BoardEntry } | { at: Date; slot: FreeSlot };

/** The plan on a phone: seven days to choose from and the posts of one day, in the order they go out. */
export function DayList({ days, chosen, onChoose, words, waiting, onOpenPost, onFill }: DayListProps): ReactElement {
  const { strings, locale } = useManager();
  const day = days.find((entry) => entry.offset === chosen) ?? days[0];
  const rows: Row[] = day ? [...day.entries.map((entry) => ({ at: entry.at, entry })), ...day.slots.map((slot) => ({ at: slot.at, slot }))].sort((a, b) => a.at.getTime() - b.at.getTime()) : [];
  const dayName = (date: Date, offset: number) => (offset === 0 ? strings.today.toLowerCase() : date.toLocaleDateString(locale, { weekday: 'long' }));
  return (
    <>
      <div className="sm-strip" role="group" aria-label={strings.weekPlan}>
        {days.map((entry) => (
          <button key={entry.key} type="button" aria-pressed={entry.offset === day?.offset} onClick={() => onChoose(entry.offset)}>
            {entry.date.toLocaleDateString(locale, { weekday: 'short' })} <b className="sm-num">{entry.date.getDate()}</b>
            <span className="sm-sr"> {entry.date.toLocaleDateString(locale, { month: 'long' })}</span>
            <span className="sm-strip-dots" aria-hidden="true">
              {entry.entries.slice(0, 5).map((post) => (
                <i key={post.key} />
              ))}
            </span>
          </button>
        ))}
      </div>
      <ul className="sm-daylist" aria-busy={waiting || undefined}>
        {waiting ? (
          [0, 1, 2].map((index) => (
            <li key={index}>
              <Skeleton line style={{ width: 34, marginTop: 12 }} />
              <Skeleton className="sm-daycard" />
            </li>
          ))
        ) : rows.length === 0 && day ? (
          <li className="is-empty">
            <h3>{strings.nothingOn(dayName(day.date, day.offset))}</h3>
            <span className="sm-small">{strings.nothingHint}</span>
          </li>
        ) : (
          rows.map((row) => {
            const time = clockTime(minutesOfDay(row.at));
            if ('slot' in row) {
              return (
                <li key={`slot-${row.slot.schedule.id}-${row.at.getTime()}`}>
                  <time className="sm-num">{time}</time>
                  <button type="button" className="sm-slot" onClick={() => onFill(row.slot)}>
                    <Icon name="plus" />
                    <span>{strings.freeIn(row.slot.schedule.name)}</span>
                  </button>
                </li>
              );
            }
            const facts = cardFacts(row.entry, words);
            const cover = coverOf(row.entry.post);
            return (
              <li key={row.entry.key}>
                <time className="sm-num">{time}</time>
                <button type="button" className={cx('sm-daycard', row.entry.ghost && 'is-ghost')} data-sm-entry={row.entry.key} onClick={() => onOpenPost(row.entry.post)}>
                  {cover ? <Picture src={smallPicture(cover)} /> : null}
                  <span className="sm-daycard-text">
                    <strong className="sm-daycard-title">
                      {!cover && row.entry.post.files.length > 0 ? <Icon name={kindIcon(row.entry.post.files)} /> : null}
                      {facts.headline}
                    </strong>
                    <span className="sm-daycard-foot">
                      <NetworkLogos networks={networksOf(row.entry.post)} />
                      <PostStateLabel state={row.entry.ghost ? 'repeats' : facts.state} strings={strings} />
                    </span>
                  </span>
                </button>
              </li>
            );
          })
        )}
      </ul>
    </>
  );
}
