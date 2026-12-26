/// <reference types="vite/client" />
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SocialManager } from '../../src/ui/SocialManager';
import phoneSheet from '../../src/styles/phone.css?raw';
import { fakeClient, post, target } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);
const at = (days: number, hour: number) => new Date(2026, 5, 10 + days, hour).toISOString();

// jsdom cannot read the whole style sheet, so the rules that take something off a phone are read from it here.
const HIDING = [...phoneSheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((rule) => /display:\s*none/.test(rule[2] ?? ''))
  .map((rule) => (rule[1] ?? '').replace(/\/\*[^]*?\*\//g, '').trim());

Element.prototype.scrollIntoView = () => undefined;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function posts(client: ReturnType<typeof fakeClient>, layout: 'phone' | 'wide') {
  render(<SocialManager client={client as never} now={() => NOW} locale="en-GB" layout={layout} storageKey={null} navigate={vi.fn()} view="posts" />);
  await screen.findByRole('navigation');
  await act(async () => undefined);
  return screen.findAllByRole('row');
}

const RULES = [...phoneSheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((rule) => ({ selector: (rule[1] ?? '').replace(/\/\*[^]*?\*\//g, '').trim(), body: rule[2] ?? '' }));

/** What the phone style sheet sets for one property of an element: the last rule that names it wins, as in the sheet. */
function phoneStyle(element: Element, property: string): string | null {
  let value: string | null = null;
  for (const rule of RULES) {
    const set = new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`).exec(rule.body)?.[1];
    if (set && element.matches(rule.selector)) value = set.trim();
  }
  return value;
}

const seen = (element: Element | null) => element !== null && !HIDING.some((selector) => element.matches(selector));

describe('the list of posts on a phone', () => {
  it('knows the rules that hide', () => {
    expect(HIDING).toContain(".sm-root[data-sm-layout='phone'] .sm-table td.is-extra");
  });

  it('shows the state of each post, so one that did not go out is not taken for one that did', async () => {
    const failed = post('1', at(-1, 9), { targets: [target('ig', 'failed')] });
    const sent = post('2', at(-1, 10), { targets: [target('ig', 'posted')], results: { likes: 12, comments: 3, views: 400 } });
    const rows = await posts(fakeClient({ posts: [failed, sent] }), 'phone');
    const bad = rows.find((row) => within(row).queryByText('Failed'));
    const good = rows.find((row) => within(row).queryByText('Posted'));
    expect(bad && good).toBeTruthy();
    expect(seen(within(bad as HTMLElement).getByText('Failed').closest('td'))).toBe(true);
    expect(seen(within(good as HTMLElement).getByText('Posted').closest('td'))).toBe(true);
    // Likes, comments and views stay off a phone.
    for (const figure of ['12', '3', '400']) expect(seen(within(good as HTMLElement).getByText(figure).closest('td'))).toBe(false);
  });
});
describe('the message at the bottom of a phone', () => {
  it('stands above the bar of the manager, and at the top while the form is open, clear of the day and time field and the buttons', async () => {
    render(<SocialManager client={fakeClient() as never} now={() => NOW} locale="en-GB" layout="phone" storageKey={null} navigate={vi.fn()} />);
    await screen.findByRole('navigation');
    await act(async () => undefined);
    fireEvent.click(screen.getAllByRole('button', { name: 'New post' })[0] as HTMLElement);
    const words = await screen.findByPlaceholderText('Write something');
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const message = (await screen.findByText('Write something or add a file first. An empty draft is not kept.')).closest('.sm-toast') as HTMLElement;
    expect(phoneStyle(message, 'bottom')).toBe('auto');
    expect(phoneStyle(message, 'top')).toBe('calc(var(--sm-bar) + var(--sm-safe-top) + 8px)');
    fireEvent.keyDown(words, { key: 'Escape' });
    await act(async () => undefined);
    expect(screen.queryByPlaceholderText('Write something')).toBeNull();
    expect(phoneStyle(message, 'bottom')).toBe('calc(84px + var(--sm-safe-bottom))');
  });
});

