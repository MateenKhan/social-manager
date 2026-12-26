import { afterEach, describe, expect, it, vi } from 'vitest';
import { bringIntoSight } from '../../src/ui/into-sight';

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });

/** A page, a box around the list that hides its overflow, the list that scrolls, and one card in it. jsdom lays nothing out, so the sizes are given. */
function scene(card: { top: number; bottom: number }, margin = '') {
  const around = document.createElement('div');
  const list = document.createElement('div');
  const item = document.createElement('button');
  around.style.overflow = 'hidden';
  list.style.overflowY = 'auto';
  if (margin) item.style.scrollMargin = margin;
  document.body.append(around);
  around.append(list);
  list.append(item);
  for (const box of [around, list]) {
    Object.defineProperty(box, 'scrollHeight', { value: 2000 });
    Object.defineProperty(box, 'clientHeight', { value: 400 });
    box.getBoundingClientRect = () => rect(100, 500);
    box.scrollTo = vi.fn() as never;
    box.scrollIntoView = vi.fn();
  }
  list.scrollTop = 300;
  item.getBoundingClientRect = () => rect(card.top, card.bottom);
  item.scrollIntoView = vi.fn();
  return { around, list, item };
}

describe('bringing a thing into sight', () => {
  it('scrolls the list down just far enough for a card below its end, smoothly, and moves no box around the list', () => {
    const { around, list, item } = scene({ top: 700, bottom: 798 });
    bringIntoSight(item);
    expect(list.scrollTo).toHaveBeenCalledWith({ top: 300 + 298, behavior: 'smooth' });
    expect(around.scrollTo).not.toHaveBeenCalled();
    expect(item.scrollIntoView).not.toHaveBeenCalled();
  });

  it('scrolls up for a card above the start, and leaves the room the card asks for, under a row that stays in place', () => {
    const { list, item } = scene({ top: 60, bottom: 158 }, '52px 0px 10px');
    bringIntoSight(item);
    expect(list.scrollTo).toHaveBeenCalledWith({ top: 300 - 40 - 52, behavior: 'smooth' });
  });

  it('leaves a card alone that is in sight already', () => {
    const { list, item } = scene({ top: 200, bottom: 298 });
    bringIntoSight(item);
    expect(list.scrollTo).not.toHaveBeenCalled();
  });

  it('goes there at once for a person who asked for less motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
    const { list, item } = scene({ top: 700, bottom: 798 });
    bringIntoSight(item);
    expect(list.scrollTo).toHaveBeenCalledWith({ top: 598, behavior: 'auto' });
  });

  it('marks the list while it scrolls it, so that nothing takes the scroll for one made by hand, until the scroll has ended', () => {
    vi.useFakeTimers();
    const { list, item } = scene({ top: 700, bottom: 798 });
    bringIntoSight(item);
    expect(list.hasAttribute('data-sm-led')).toBe(true);
    list.dispatchEvent(new Event('scrollend'));
    expect(list.hasAttribute('data-sm-led')).toBe(false);
    bringIntoSight(item);
    expect(list.hasAttribute('data-sm-led')).toBe(true);
    // A browser without that event: the mark goes by itself.
    vi.advanceTimersByTime(1500);
    expect(list.hasAttribute('data-sm-led')).toBe(false);
    vi.useRealTimers();
  });

  it('does nothing without a thing, or where nothing scrolls', () => {
    bringIntoSight(null);
    const alone = document.createElement('button');
    document.body.append(alone);
    expect(() => bringIntoSight(alone)).not.toThrow();
  });
});
