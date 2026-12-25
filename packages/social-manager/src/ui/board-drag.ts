import { type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useEffect, useRef } from 'react';
import { atMinutes } from '../logic/time';

export interface DragItem {
  kind: 'post' | 'draft';
  id: string;
}

export interface DragOptions {
  /** The element that holds the day columns. */
  board: RefObject<HTMLElement | null>;
  hourHeight: number;
  firstHour: number;
  lastHour: number;
  /** The date of each column, in order. */
  days: readonly Date[];
  now: () => Date;
  /** Words for the time under the pointer, shown on the card while it is carried. */
  timeWords: (at: Date, item: DragItem) => string;
  onDrop: (item: DragItem, at: Date) => void;
  /** The card was let go where it cannot stay. */
  onMiss: () => void;
}

interface Carry {
  item: DragItem;
  node: HTMLElement;
  startX: number;
  startY: number;
  grabX: number;
  grabY: number;
  width: number;
  copy: HTMLElement | null;
  over: HTMLElement | null;
  to: Date | null;
}

const START_AFTER_PX = 5;
const STEP_MINUTES = 15;

/**
 * Carrying a card to another time with a mouse or a pen. A finger scrolls
 * instead; on a phone the day and time field moves a post.
 *
 * While a card is carried nothing is drawn through React: a copy of the card
 * follows the pointer, so the board does not have to draw itself on every
 * movement.
 */
export function useBoardDrag(options: DragOptions): { start: (event: ReactPointerEvent<HTMLElement>, item: DragItem) => void; wasDragged: () => boolean } {
  const latest = useRef(options);
  latest.current = options;
  const carry = useRef<Carry | null>(null);
  const dragged = useRef(false);
  const stop = useRef<() => void>(() => undefined);

  const end = useCallback((drop: boolean) => {
    const held = carry.current;
    carry.current = null;
    stop.current();
    if (!held) return;
    held.copy?.remove();
    held.node.classList.remove('is-leaving');
    held.over?.classList.remove('is-over');
    if (!held.copy) return;
    dragged.current = true;
    setTimeout(() => {
      dragged.current = false;
    }, 30);
    if (!drop) return;
    if (held.to) latest.current.onDrop(held.item, held.to);
    else latest.current.onMiss();
  }, []);

  useEffect(() => () => end(false), [end]);

  const move = useCallback((event: PointerEvent) => {
    const held = carry.current;
    if (!held) return;
    const { board, hourHeight, firstHour, lastHour, days, now, timeWords } = latest.current;
    const root = held.node.closest<HTMLElement>('.sm-root');
    if (!root) return;
    if (!held.copy) {
      if (Math.hypot(event.clientX - held.startX, event.clientY - held.startY) < START_AFTER_PX) return;
      const copy = held.node.cloneNode(true) as HTMLElement;
      copy.classList.add('is-lifted');
      copy.removeAttribute('id');
      copy.setAttribute('aria-hidden', 'true');
      Object.assign(copy.style, { position: 'absolute', width: `${held.width}px`, right: 'auto', zIndex: '40', margin: '0' });
      root.append(copy);
      held.copy = copy;
      held.node.classList.add('is-leaving');
    }
    event.preventDefault();
    const frame = root.getBoundingClientRect();
    held.copy.style.left = `${event.clientX - held.grabX - frame.left}px`;
    held.copy.style.top = `${event.clientY - held.grabY - frame.top}px`;
    const column = document.elementsFromPoint(event.clientX, event.clientY).find((element): element is HTMLElement => element instanceof HTMLElement && element.matches('.sm-col') && !!board.current?.contains(element));
    let to: Date | null = null;
    if (column) {
      const day = days[Number(column.dataset.smDay)];
      const top = event.clientY - (held.item.kind === 'draft' ? 0 : held.grabY) - column.getBoundingClientRect().top;
      const minutes = Math.round(((top / hourHeight + firstHour) * 60) / STEP_MINUTES) * STEP_MINUTES;
      if (day && minutes >= firstHour * 60 && minutes <= lastHour * 60 + 45) {
        const at = atMinutes(day, minutes);
        if (at.getTime() > now().getTime()) to = at;
      }
    }
    if (held.over && (held.over !== column || !to)) held.over.classList.remove('is-over');
    held.over = to && column ? column : null;
    held.over?.classList.add('is-over');
    held.to = to;
    const words = held.copy.querySelector<HTMLElement>('[data-sm-time]');
    if (words && to) words.textContent = timeWords(to, held.item);
  }, []);

  const start = useCallback(
    (event: ReactPointerEvent<HTMLElement>, item: DragItem) => {
      if (event.button !== 0 || event.pointerType === 'touch' || carry.current) return;
      const node = event.currentTarget;
      const box = node.getBoundingClientRect();
      carry.current = { item, node, startX: event.clientX, startY: event.clientY, grabX: event.clientX - box.left, grabY: event.clientY - box.top, width: box.width, copy: null, over: null, to: null };
      const up = () => end(true);
      const cancel = () => end(false);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      stop.current = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        stop.current = () => undefined;
      };
    },
    [end, move],
  );

  return { start, wasDragged: () => dragged.current };
}
