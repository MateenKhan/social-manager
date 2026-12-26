import { type CSSProperties, type KeyboardEvent, type ReactElement, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Draft, SocialPost } from '../client/types';
import type { BoardEntry } from '../logic/board';
import { draftOfSaved } from '../logic/draft';
import { dayWord } from '../logic/format';
import { layOutFolded } from '../logic/lanes';
import { isOpen } from '../logic/posts';
import type { FreeSlot } from '../logic/schedule';
import { addDays, atMinutes, clockTime, DAY, daysBetween, fieldValue, MINUTE, minutesOfDay, startOfDay } from '../logic/time';
import { isWaiting } from '../state/resource';
import { type BoardDay, useBoardData, useNow } from './board-data';
import { type DragItem, useBoardDrag } from './board-drag';
import type { ComposeRequest } from './compose-request';
import { useBarEnd, useManager, useManagerState } from './context';
import { DayList } from './DayList';
import { DraftTray } from './DraftTray';
import { Button, cx, Icon, Skeleton, WaitNote } from './kit';
import { MorePosts } from './MorePosts';
import { type CardWords, PostCard } from './PostCard';

export interface WeekBoardProps {
  /** The post whose panel is open, so its card is marked. */
  selectedPostId?: string | null;
  onOpenPost: (post: SocialPost) => void;
  onCompose: (request: ComposeRequest) => void;
  /** Left out, the button for the repeating schedules is not shown. */
  onOpenSchedules?: () => void;
}

const HOUR_PX = 48;
const NUDGE_SEND_MS = 600;
/** Where skeleton cards stand while the posts load: minutes after the first hour, one list per day. */
const SKELETON_AT: readonly (readonly number[])[] = [[120], [120, 660], [240], [120, 480], [360], [120, 600], [420]];

/** The room the mark of folded posts takes at the end of a day. */
const MARK_PX = 30;

function laneStyle(top: number, lane: number, of: number, tight = false): CSSProperties {
  const width = tight ? `(100% - ${MARK_PX}px)` : '100%';
  return of > 1 ? { top, left: `calc(${width} * ${lane / of} + 3px)`, right: 'auto', width: `calc(${width} / ${of} - 6px)` } : { top };
}

const lessMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The plan of a week. Each post stands at its exact time as a picture, free
 * times of the repeating schedules wait as dashed boxes, and drafts lie in a
 * tray underneath. On a phone it is a strip of days and the list of one day.
 */
export function WeekBoard({ selectedPostId = null, onOpenPost, onCompose, onOpenSchedules }: WeekBoardProps): ReactElement {
  const { store, strings, can, layout, locale } = useManager();
  const barEnd = useBarEnd();
  const posts = useManagerState((state) => state.posts);
  const schedules = useManagerState((state) => state.schedules);
  const accounts = useManagerState((state) => state.overview.data.accounts);
  const placedPost = useManagerState((state) => state.placed);
  const now = useNow(store.now);
  const [offset, setOffset] = useState(-1);
  const [phoneDay, setPhoneDay] = useState(0);
  const [nudge, setNudge] = useState<{ postId: string; at: Date } | null>(null);
  const hintId = useId();
  const board = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const seenPlaced = useRef(placedPost);
  const wanted = useRef<string | null>(null);
  const nudgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refocus = useRef<string | null>(null);
  const phone = layout === 'phone';

  const shownPosts = useMemo(() => (nudge ? posts.data.map((post) => (post.id === nudge.postId ? { ...post, publishAt: nudge.at.toISOString() } : post)) : posts.data), [posts.data, nudge]);
  const data = useBoardData(shownPosts, schedules.data, offset, now);
  const waiting = isWaiting(posts);
  const words: CardWords = useMemo(() => ({ strings, locale, now, schedules: schedules.data }), [strings, locale, now, schedules.data]);
  const dates = useMemo(() => data.days.map((day) => day.date), [data.days]);
  const height = (data.lastHour - data.firstHour + 1) * HOUR_PX;
  const topOf = (at: Date) => (minutesOfDay(at) / 60 - data.firstHour) * HOUR_PX;

  const fill = useCallback(
    (slot: FreeSlot) => {
      const ready = slot.schedule.accountIds.filter((id) => accounts.some((account) => account.id === id && account.ready));
      const video = ready.length > 0 && ready.every((id) => accounts.find((account) => account.id === id)?.network === 'youtube');
      onCompose({ start: { when: fieldValue(slot.at), scheduleId: slot.schedule.id, accountIds: ready, kind: video ? 'video' : 'photo' } });
    },
    [accounts, onCompose],
  );
  const openDraft = useCallback((draft: Draft, at?: Date) => onCompose({ start: { ...draftOfSaved(draft, store.now()), ...(at ? { when: fieldValue(at) } : {}) } }), [onCompose, store]);

  const drag = useBoardDrag({
    board,
    hourHeight: HOUR_PX,
    firstHour: data.firstHour,
    lastHour: data.lastHour,
    days: dates,
    now: store.now,
    timeWords: (at, item) => (item.kind === 'post' ? clockTime(minutesOfDay(at)) : strings.dayThenTime(...store.dayAndTime(at))),
    onDrop: (item: DragItem, at: Date) => {
      if (item.kind === 'post') return void store.retime(item.id, at);
      const draft = store.getState().drafts.data.find((entry) => entry.id === item.id);
      if (draft) void store.planDraft(draft, at).then((result) => (result === 'unfinished' ? openDraft(draft, at) : undefined));
    },
    onMiss: () => store.say(strings.dropLater),
  });

  // The board opens a little before the working day, as most posts go out after eight,
  // or at the first post of the week when that is earlier, so no post starts cut off.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (placed.current || phone || !board.current) return;
    const firstPost = Math.min(...data.days.flatMap((day) => day.entries.map((entry) => minutesOfDay(entry.at))));
    board.current.scrollTop = Math.max(0, Math.min(8.4 - data.firstHour, firstPost / 60 - data.firstHour - 8 / HOUR_PX) * HOUR_PX);
    placed.current = !waiting;
  }, [phone, data, waiting]);

  // A post the person has just planned, sent or moved is brought into sight, in another week if it lies there.
  const bring = (postId: string) => body.current?.querySelector(`[data-sm-entry="${CSS.escape(postId)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: lessMotion() ? 'auto' : 'smooth' });
  useEffect(() => {
    if (seenPlaced.current === placedPost || !placedPost) return;
    seenPlaced.current = placedPost;
    const at = store.getState().posts.data.find((post) => post.id === placedPost.postId)?.publishAt;
    const days = at ? daysBetween(store.now(), new Date(at)) : null;
    const week = days === null ? offset : Math.floor((days + 1) / 7) * 7 - 1;
    if (week === offset && (!phone || days === null || days === phoneDay)) return void bring(placedPost.postId);
    wanted.current = placedPost.postId;
    setOffset(week);
    if (days !== null) setPhoneDay(days);
  });

  // After a move with the keys the card is drawn in another column, so focus is put back on it.
  useLayoutEffect(() => {
    const key = refocus.current;
    if (!key) return;
    refocus.current = null;
    board.current?.querySelector<HTMLElement>(`[data-sm-entry="${CSS.escape(key)}"]`)?.focus();
  });
  useLayoutEffect(() => {
    const postId = wanted.current;
    wanted.current = null;
    if (postId) bring(postId);
  });
  useEffect(
    () => () => {
      if (nudgeTimer.current) clearTimeout(nudgeTimer.current);
    },
    [],
  );

  const movable = (entry: BoardEntry) => can.retime && !entry.ghost && !entry.fromSchedule && isOpen(entry.post);
  const onKeys = (event: KeyboardEvent<HTMLButtonElement>, entry: BoardEntry) => {
    const step = event.key === 'ArrowUp' ? -15 * MINUTE : event.key === 'ArrowDown' ? 15 * MINUTE : event.key === 'ArrowLeft' ? -DAY : event.key === 'ArrowRight' ? DAY : 0;
    if (!event.altKey || step === 0) return;
    event.preventDefault();
    const from = nudge?.postId === entry.post.id ? nudge.at : entry.at;
    const moved = Math.abs(step) === DAY ? atMinutes(addDays(startOfDay(from), step > 0 ? 1 : -1), minutesOfDay(from)) : new Date(from.getTime() + step);
    if (moved.getTime() <= store.now().getTime()) return store.say(strings.timePassed, { tone: 'bad' });
    const first = startOfDay(dates[0] ?? moved);
    if (moved < first) setOffset((value) => value - 7);
    else if (moved >= addDays(first, 7)) setOffset((value) => value + 7);
    setNudge({ postId: entry.post.id, at: moved });
    refocus.current = entry.key;
    if (nudgeTimer.current) clearTimeout(nudgeTimer.current);
    nudgeTimer.current = setTimeout(() => {
      nudgeTimer.current = null;
      void store.retime(entry.post.id, moved).then(() => setNudge((value) => (value?.postId === entry.post.id ? null : value)));
    }, NUDGE_SEND_MS);
  };

  // No more than two posts stand side by side. The one being moved or just placed is never the one folded away.
  const keptId = nudge?.postId ?? placedPost?.postId;
  const spread = useMemo(() => (phone ? [] : data.days.map((day) => layOutFolded(day.entries, (entry) => minutesOfDay(entry.at), (entry) => entry.post.id === keptId))), [phone, data.days, keptId]);

  const firstDay = data.days[0]?.date ?? now;
  const lastDay = data.days[6]?.date ?? now;
  const dayMonth = (date: Date) => date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const nowMinutes = minutesOfDay(now);
  const showNow = (day: BoardDay) => day.offset === 0 && nowMinutes > data.firstHour * 60 && nowMinutes < (data.lastHour + 1) * 60;

  return (
    <section className="sm-main" aria-label={strings.weekPlan}>
      <header className="sm-bar">
        <h1>{strings.range(dayMonth(firstDay), dayMonth(lastDay))}</h1>
        <Button quiet iconOnly icon="back" aria-label={strings.earlier} onClick={() => (setOffset(offset - 7), setPhoneDay(offset - 7))} />
        <Button quiet iconOnly icon="fwd" aria-label={strings.later} onClick={() => (setOffset(offset + 7), setPhoneDay(offset + 7))} />
        {offset === -1 ? null : (
          <Button quiet onClick={() => (setOffset(-1), setPhoneDay(0))}>
            {strings.today}
          </Button>
        )}
        <span className="sm-spacer" />
        {onOpenSchedules && can.schedules ? (
          <Button className="sm-wide" icon="repeat" onClick={onOpenSchedules}>
            {strings.repeatingSchedules}
          </Button>
        ) : null}
        <Button className="sm-wide" primary icon="plus" onClick={() => onCompose({})}>
          {strings.newPost}
        </Button>
        {barEnd}
      </header>
      <div className="sm-body" ref={body}>
        <WaitNote state={posts.loaded ? 'ready' : posts.state} strings={strings} onRetry={() => store.load('posts')} over />
        {phone ? (
          <div className="sm-plan">
            <DayList days={data.days} chosen={phoneDay} onChoose={setPhoneDay} words={words} waiting={waiting} onOpenPost={onOpenPost} onFill={fill} />
            {can.drafts ? <DraftTray onOpen={openDraft} /> : null}
          </div>
        ) : (
          <div className="sm-plan">
            <div className="sm-board" ref={board} aria-busy={waiting || undefined}>
              <div className="sm-grid" style={{ '--sm-hour': `${HOUR_PX}px` } as CSSProperties}>
                <div className="sm-dayhead is-corner" />
                {data.days.map((day) => (
                  <div key={day.key} className={cx('sm-dayhead', day.offset === 0 && 'is-today')}>
                    {day.date.getDate()} <span>{day.offset === 0 ? strings.today : day.date.toLocaleDateString(locale, { weekday: 'short' })}</span>
                  </div>
                ))}
                <div className="sm-hours sm-num" style={{ height }} aria-hidden="true">
                  {Array.from({ length: data.lastHour - data.firstHour }, (_, index) => (
                    <span key={index} style={{ top: (index + 1) * HOUR_PX }}>
                      {data.firstHour + index + 1}
                    </span>
                  ))}
                </div>
                {data.days.map((day, index) => (
                  <div key={day.key} className={cx('sm-col', day.offset < 0 && 'is-past')} data-sm-day={index} role="group" aria-label={dayWord(day.date, now, strings, locale)} style={{ height }}>
                    {waiting
                      ? (SKELETON_AT[index] ?? []).map((minutes) => <Skeleton key={minutes} className="sm-board-skel" style={{ top: (minutes / 60) * HOUR_PX }} />)
                      : day.slots.map((slot) => {
                          const time = clockTime(minutesOfDay(slot.at));
                          return (
                            <button key={`${slot.schedule.id}-${slot.at.getTime()}`} type="button" className="sm-slot" style={{ top: topOf(slot.at) }} aria-label={strings.fillSlot(time, slot.schedule.name)} onClick={() => fill(slot)}>
                              <Icon name="plus" />
                              <span>
                                {time} {slot.schedule.name}
                              </span>
                            </button>
                          );
                        })}
                    {waiting ? null : (
                      <>
                        {spread[index]?.laid.map(({ item: entry, lane, of, tight }) => (
                          <PostCard
                            key={entry.key}
                            entry={entry}
                            words={words}
                            selected={selectedPostId === entry.post.id && !entry.ghost}
                            style={laneStyle(topOf(entry.at), lane, of, tight)}
                            movable={movable(entry)}
                            hintId={hintId}
                            onOpen={() => (drag.wasDragged() ? undefined : onOpenPost(entry.post))}
                            onPointerDown={(event) => drag.start(event, { kind: 'post', id: entry.post.id })}
                            onKeyDown={(event) => onKeys(event, entry)}
                          />
                        ))}
                        {spread[index]?.folded.map((mark) => (
                          <MorePosts key={mark.minute} entries={mark.items} words={words} top={(mark.minute / 60 - data.firstHour) * HOUR_PX} end={index > 3} onOpenPost={onOpenPost} />
                        ))}
                      </>
                    )}
                    {showNow(day) ? <i className="sm-now" style={{ top: (nowMinutes / 60 - data.firstHour) * HOUR_PX }} /> : null}
                  </div>
                ))}
              </div>
              <span id={hintId} className="sm-hidden">
                {strings.moveHint}
              </span>
            </div>
            {can.drafts ? <DraftTray onOpen={openDraft} onPointerDown={(event, draft) => drag.start(event, { kind: 'draft', id: draft.id })} wasDragged={drag.wasDragged} /> : null}
          </div>
        )}
      </div>
    </section>
  );
}
