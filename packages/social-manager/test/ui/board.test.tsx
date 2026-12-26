/// <reference types="vite/client" />
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SocialPost } from '../../src/client/types';
import type { ManagerStore } from '../../src/state/store';
import { useManager } from '../../src/ui/context';
import { SocialProvider } from '../../src/ui/SocialProvider';
import { WeekBoard } from '../../src/ui/WeekBoard';
import base from '../../src/styles/base.css?raw';
import composerSheet from '../../src/styles/composer.css?raw';
import lists from '../../src/styles/lists.css?raw';
import phone from '../../src/styles/phone.css?raw';
import shell from '../../src/styles/shell.css?raw';
import { fakeClient, post, target } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);
const at = (days: number, hour: number, minute = 0) => new Date(2026, 5, 10 + days, hour, minute).toISOString();
const HOUR_PX = 48;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function board(posts: SocialPost[], layout: 'wide' | 'phone' = 'wide') {
  let store: ManagerStore | undefined;
  const Probe = () => ((store = useManager().store), null);
  const opened = vi.fn();
  const client = fakeClient({ posts });
  const brought = vi.fn();
  Element.prototype.scrollIntoView = function (this: Element, how?: boolean | ScrollIntoViewOptions) {
    brought(this.getAttribute('data-sm-entry') ?? this.getAttribute('data-sm-holds'), how);
    // A browser of today answers a scroll with a promise.
    return Promise.resolve() as never;
  };
  const view = render(
    <SocialProvider client={client as never} now={() => NOW} locale="en-GB" layout={layout} storageKey={null}>
      <Probe />
      <WeekBoard onOpenPost={opened} onCompose={vi.fn()} />
    </SocialProvider>,
  );
  await screen.findByRole('heading', { level: 1 });
  await act(async () => undefined);
  await act(async () => undefined);
  return { store: store as ManagerStore, opened, client, brought, scroller: view.container.querySelector<HTMLElement>('.sm-board') };
}

const calm = (reduce: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce && query.includes('reduce'), addEventListener: () => undefined, removeEventListener: () => undefined }));

describe('where the week board stands', () => {
  it('opens a little before the working day when no post of the week is earlier', async () => {
    const { scroller } = await board([post('1', at(1, 14))]);
    expect(scroller?.scrollTop).toBeCloseTo((8.4 - 7) * HOUR_PX);
  });

  it('opens at the first post of the week when that is earlier, with its time in sight', async () => {
    const { scroller } = await board([post('1', at(1, 14)), post('2', at(2, 7, 40))]);
    expect(scroller?.scrollTop).toBeCloseTo((40 / 60) * HOUR_PX - 8);
  });

  it('brings a post planned late in the day into sight, smoothly', async () => {
    calm(false);
    const faults = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { store, brought } = await board([post('1', at(1, 10))]);
    expect(brought).not.toHaveBeenCalled();
    await act(async () => store.putPost(post('9', at(1, 21, 15)), true));
    expect(brought).toHaveBeenCalledTimes(1);
    expect(brought).toHaveBeenCalledWith('9', { block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    await act(async () => store.putPost(post('10', at(2, 21, 15)), true));
    expect(brought).toHaveBeenCalledTimes(2);
    expect(faults.mock.calls.map((call) => String(call[0]))).toEqual([]);
  });

  it('brings it into sight at once for a person who asked for less motion', async () => {
    calm(true);
    const { store, brought } = await board([post('1', at(1, 10))]);
    await act(async () => store.putPost(post('9', at(1, 21, 15)), true));
    expect(brought).toHaveBeenCalledWith('9', { block: 'nearest', inline: 'nearest', behavior: 'auto' });
  });

  it('changes the week for a post planned in another one, and brings it into sight there', async () => {
    calm(false);
    const { store, brought } = await board([post('1', at(1, 10))]);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('9 Jun to 15 Jun');
    await act(async () => store.putPost(post('9', at(20, 9)), true));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('30 Jun to 6 Jul');
    expect(screen.getByRole('button', { name: /Post 9/ })).toBeTruthy();
    expect(brought).toHaveBeenCalledWith('9', expect.objectContaining({ behavior: 'smooth' }));
  });

  it('brings a moved post into sight, and leaves the board alone when posts only come with a reload', async () => {
    calm(false);
    const { store, brought, client } = await board([post('1', at(1, 10))]);
    await act(async () => void (await store.retime('1', new Date(at(2, 20)))));
    expect(brought).toHaveBeenCalledTimes(1);
    expect(brought).toHaveBeenLastCalledWith('1', expect.anything());
    client.listPosts.mockResolvedValueOnce({ posts: [post('1', at(2, 20)), post('7', at(3, 22))], next: null });
    await act(async () => {
      store.load('posts');
      await Promise.resolve();
    });
    await act(async () => undefined);
    expect(screen.getByRole('button', { name: /Post 7/ })).toBeTruthy();
    expect(brought).toHaveBeenCalledTimes(1);
  });

  it('shows the day of a planned post on a phone', async () => {
    calm(false);
    const { store, brought } = await board([post('1', at(0, 15))], 'phone');
    expect(screen.queryByRole('button', { name: /Post 9/ })).toBeNull();
    await act(async () => store.putPost(post('9', at(9, 9)), true));
    expect(screen.getByRole('button', { name: /Post 9/ })).toBeTruthy();
    expect(brought).toHaveBeenCalledWith('9', expect.anything());
  });
});

describe('many posts close together on the board', () => {
  const crowd = () => [0, 10, 20, 30, 40, 50].map((minute, index) => post(String(index + 1), at(1, 9, minute), { text: `Crowd ${index + 1}`, targets: [target('ig', index === 4 ? 'failed' : 'waiting')] }));

  it('shows two of six, and one mark that says how many more there are', async () => {
    await board(crowd());
    const day = screen.getByRole('group', { name: 'Tomorrow' });
    expect(within(day).getAllByRole('button', { name: /Crowd/ }).map((card) => card.getAttribute('data-sm-entry'))).toEqual(['1', '2']);
    const mark = within(day).getByRole('button', { name: '4 more posts around 09:20' });
    expect(mark.textContent).toBe('+4');
    expect(mark.getAttribute('aria-expanded')).toBe('false');
  });

  it('opens the list of the others with time, headline and state, each one to press, from the keyboard too', async () => {
    const { opened } = await board(crowd());
    const mark = screen.getByRole('button', { name: '4 more posts around 09:20' });
    mark.focus();
    fireEvent.click(mark);
    expect(mark.getAttribute('aria-expanded')).toBe('true');
    const list = screen.getByRole('list', { name: '4 more posts around 09:20' });
    const rows = within(list).getAllByRole('button');
    expect(rows.map((row) => row.textContent)).toEqual(['09:20Crowd 3Waiting', '09:30Crowd 4Waiting', '09:40Crowd 5Failed', '09:50Crowd 6Waiting']);
    expect(document.activeElement).toBe(rows[0]);
    fireEvent.keyDown(rows[0] as HTMLElement, { key: 'Escape' });
    expect(screen.queryByRole('list', { name: '4 more posts around 09:20' })).toBeNull();
    expect(document.activeElement).toBe(mark);
    fireEvent.click(mark);
    fireEvent.click(within(screen.getByRole('list', { name: '4 more posts around 09:20' })).getByRole('button', { name: /Crowd 5/ }));
    expect(opened).toHaveBeenCalledWith(expect.objectContaining({ id: '5' }));
    expect(screen.queryByRole('list', { name: '4 more posts around 09:20' })).toBeNull();
  });

  it('closes the list on a press beside it', async () => {
    await board(crowd());
    fireEvent.click(screen.getByRole('button', { name: '4 more posts around 09:20' }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('list', { name: '4 more posts around 09:20' })).toBeNull();
  });

  it('keeps a post that is moved with the keys drawn and in focus, though it lands in the crowd', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { client } = await board([...crowd(), post('8', at(1, 13), { text: 'Alone' })]);
    const card = screen.getByRole('button', { name: /Alone/ });
    card.focus();
    for (let step = 0; step < 13; step += 1) fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowUp', altKey: true });
    const moved = document.activeElement as HTMLElement;
    expect(moved.getAttribute('data-sm-entry')).toBe('8');
    expect(moved.getAttribute('aria-label')).toContain('09:45');
    expect(screen.getByRole('button', { name: '5 more posts around 09:10' })).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(client.retimePost).toHaveBeenCalledWith('8', at(1, 9, 45));
    expect((document.activeElement as HTMLElement).getAttribute('data-sm-entry')).toBe('8');
    vi.useRealTimers();
  });

  it('brings a post that was planned into the crowd into sight as a card, not folded away', async () => {
    calm(false);
    const { store, brought } = await board(crowd());
    await act(async () => store.putPost(post('9', at(1, 9, 55), { text: 'Late one' }), true));
    expect(screen.getByRole('button', { name: /Late one/ }).getAttribute('data-sm-entry')).toBe('9');
    expect(brought).toHaveBeenCalledWith('9', expect.anything());
  });

  it('is styled by its own class only: no other sheet has a rule for it that could push it over a post', async () => {
    await board(crowd());
    const mark = screen.getByRole('button', { name: '4 more posts around 09:20' });
    const names = [mark.className.split(' ')[0], (mark.parentElement as HTMLElement).className.split(' ')[0]];
    expect(names).toEqual(['sm-fold-count', 'sm-fold']);
    const others = [base, composerSheet, lists, phone, shell].join('\n');
    expect(others.length).toBeGreaterThan(20_000);
    for (const name of names) expect(new RegExp(`\\.${name}(?![\\w-])`).test(others)).toBe(false);
  });
});
