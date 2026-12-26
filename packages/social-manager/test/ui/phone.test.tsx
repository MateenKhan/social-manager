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
