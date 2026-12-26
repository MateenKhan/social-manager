import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError, type SocialAccount, type SocialNetwork } from '../../src/client/types';
import { openComposer } from '../../src/ui/open-composer';
import base from '../../src/styles/base.css?raw';
import board from '../../src/styles/board.css?raw';
import composerSheet from '../../src/styles/composer.css?raw';
import lists from '../../src/styles/lists.css?raw';
import phone from '../../src/styles/phone.css?raw';
import shell from '../../src/styles/shell.css?raw';
import { SocialManager } from '../../src/ui/SocialManager';
import { account, fakeClient } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);
const now = () => NOW;
// Instagram can be connected. YouTube is offered but not set up yet, X is not offered, LinkedIn says it is set up.
const NETWORKS: SocialNetwork[] = [{ id: 'instagram', open: true }, { id: 'youtube', open: true, ready: false }, { id: 'x', open: false }, { id: 'linkedin', open: true, ready: true }];
const film = () => new File(['abc'], 'film.mp4', { type: 'video/mp4' });

/** A host whose accounts can change while the form is open, as they do when one is connected in another tab. */
function host(accounts: SocialAccount[] = [], networks: SocialNetwork[] = NETWORKS) {
  const held = { accounts, networks };
  const use = fakeClient({ accounts });
  use.overview.mockImplementation(async () => ({ networks: held.networks, accounts: held.accounts }));
  return { use, held };
}

async function composer(use: object, more: object = {}) {
  // No login of the host's own is given, unless a test passes one.
  const view = render(<SocialManager client={use as never} now={now} locale="en-GB" layout="wide" storageKey={null} {...more} />);
  await act(async () => undefined);
  fireEvent.click(screen.getAllByRole('button', { name: 'New post' })[0] as HTMLElement);
  const words = (await screen.findByPlaceholderText('Write something')) as HTMLTextAreaElement;
  await act(async () => undefined);
  const pane = words.closest('[role="dialog"]') as HTMLElement;
  return { view, pane, words, row: within(pane).getByRole('group', { name: 'Post to' }) };
}

const tile = (row: HTMLElement, network: string) => within(row).getByRole('button', { name: `Preview on ${network}. Not connected` });

// A composer opened by itself is not known to the test library, so it is closed here.
const SHEETS = [base, board, composerSheet, lists, phone, shell].join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
let alone: ReturnType<typeof openComposer> | null = null;

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  act(() => alone?.close());
  alone = null;
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe('the composer before any account is connected', () => {
  it('shows each network as a tile, looks at the first one that takes the post, and offers Connect only where the network is open and set up', async () => {
    const { use } = host();
    const { pane, row, words } = await composer(use);
    expect(within(row).getAllByRole('button').map((button) => button.className)).toEqual(['is-tile', 'is-tile', 'is-tile', 'is-tile']);
    // A new post is a photo, and Instagram is the first network that takes one.
    expect(tile(row, 'Instagram').getAttribute('aria-pressed')).toBe('true');
    expect(within(pane).getByRole('button', { name: 'Connect Instagram' })).toBeTruthy();
    expect(within(pane).queryByText('Choose an account to see the post on it.')).toBeNull();

    fireEvent.click(tile(row, 'YouTube'));
    expect(tile(row, 'YouTube').getAttribute('aria-pressed')).toBe('true');
    expect(within(pane).getByText('Not open yet')).toBeTruthy();
    expect(within(pane).queryByRole('button', { name: /^Connect / })).toBeNull();
    fireEvent.click(tile(row, 'X'));
    expect(within(pane).getByText('Not open yet')).toBeTruthy();
    expect(within(pane).queryByRole('button', { name: /^Connect / })).toBeNull();

    fireEvent.click(tile(row, 'LinkedIn'));
    expect(within(pane).getByRole('button', { name: 'Connect LinkedIn' })).toBeTruthy();
    fireEvent.click(within(pane).getByRole('button', { name: 'Text only' }));
    fireEvent.change(words, { target: { value: 'A sage green wardrobe' } });
    const preview = await within(pane).findByRole('group', { name: 'Preview on LinkedIn' });
    expect(within(preview).getByText('Your name')).toBeTruthy();
    expect(within(preview).getByText('A sage green wardrobe')).toBeTruthy();
    // Looking at a tile never makes it a place the post goes to.
    expect(use.createPost).not.toHaveBeenCalled();
    expect((within(pane).getByRole('button', { name: 'Post now' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps the day, the repeat and the time usable, and says in one line why nothing can be posted yet', async () => {
    const { use } = host();
    const { pane } = await composer(use);
    const day = within(pane).getByLabelText('Day and time') as HTMLInputElement;
    fireEvent.change(day, { target: { value: '2026-06-12T09:30' } });
    expect(day.value).toBe('2026-06-12T09:30');
    const repeat = within(pane).getByRole('group', { name: 'Repeat' });
    fireEvent.click(within(repeat).getByRole('button', { name: 'Every day' }));
    expect(within(repeat).getByRole('button', { name: 'Every day' }).getAttribute('aria-pressed')).toBe('true');
    const time = within(pane).getByLabelText('Time') as HTMLInputElement;
    fireEvent.change(time, { target: { value: '18:15' } });
    expect(time.value).toBe('18:15');
    fireEvent.click(within(repeat).getByRole('button', { name: 'Choose days' }));
    expect(within(pane).getByRole('group', { name: 'Choose days' })).toBeTruthy();
    expect(within(pane).getByText('Connect an account to post.')).toBeTruthy();
    expect((within(pane).getByRole('button', { name: 'Add to plan' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(repeat).getByRole('button', { name: 'Once' }));
    expect((within(pane).getByRole('button', { name: 'Post now' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps that line beside the day and the buttons: nothing in its look takes the whole row or pushes them out, except on a phone', async () => {
    const { use } = host();
    const { pane } = await composer(use);
    const line = within(pane).getByText('Connect an account to post.');
    const footer = line.closest('footer') as HTMLElement;
    expect(within(footer).getByLabelText('Day and time')).toBeTruthy();
    expect(within(footer).getByRole('button', { name: 'Add to plan' })).toBeTruthy();
    const rules = [...SHEETS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector ?? '', body: body ?? '' }));
    const mine = rules.filter(({ selector }) => [...line.classList].some((name) => new RegExp(`\\.${name}(?![\\w-])`).test(selector)));
    expect(mine.length).toBeGreaterThan(0);
    const greedy = mine.filter(({ selector, body }) => !selector.includes("data-sm-layout='phone'") && /flex:\s*\d+\s+0\s+100%|flex-basis:\s*100%|width:\s*100%|white-space:\s*nowrap/.test(body));
    expect(greedy.map(({ selector }) => selector.trim())).toEqual([]);
  });

  it('asks to choose an account, not to connect one, when an account is there and none is chosen', async () => {
    const { use } = host([account('ig', 'instagram', 'Example Studio', { ready: false, problem: 'Signed out' })]);
    const { pane, row } = await composer(use);
    expect(within(pane).getByText('Choose an account to post.')).toBeTruthy();
    expect(within(pane).queryByText('Connect an account to post.')).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: /^Example Studio on Instagram/ }));
    expect(within(pane).queryByText('Choose an account to post.')).toBeNull();
  });

  it('connects in a new tab opened by the press itself, stays on the page, and chooses the new account with the words kept', async () => {
    const { use, held } = host();
    const tab = { opener: window as unknown, location: { replace: vi.fn() }, close: vi.fn() };
    const opened = vi.spyOn(window, 'open').mockReturnValue(tab as never);
    let answer: (login: { url: string }) => void = () => undefined;
    use.connect.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { pane, row, words } = await composer(use);
    fireEvent.change(words, { target: { value: 'Words written before the login' } });
    fireEvent.click(within(pane).getByRole('button', { name: 'Connect Instagram' }));
    // The tab is there before the host has answered: a browser stops one opened later.
    expect(opened).toHaveBeenCalledWith('', '_blank');
    expect(tab.location.replace).not.toHaveBeenCalled();
    await act(async () => answer({ url: 'https://network.example/login' }));
    expect(tab.location.replace).toHaveBeenCalledWith('https://network.example/login');
    expect(tab.opener).toBeNull();
    expect(opened).toHaveBeenCalledTimes(1);

    held.accounts = [account('ig', 'instagram')];
    const reads = use.overview.mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await act(async () => undefined);
    expect(use.overview.mock.calls.length).toBe(reads + 1);
    expect(within(row).getByRole('button', { name: 'Example Studio on Instagram' }).getAttribute('aria-pressed')).toBe('true');
    expect(words.value).toBe('Words written before the login');
    expect(within(pane).queryByText('Connect an account to post.')).toBeNull();
    expect(screen.getByRole('dialog')).toBe(pane);
  });

  it('uses the login of the host when it has one: no new tab, and the new account is chosen when that login ends', async () => {
    const { use, held } = host();
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    const login = vi.fn(async () => {
      held.accounts = [account('ig', 'instagram')];
    });
    const { pane, row, words } = await composer(use, { navigate: login });
    fireEvent.change(words, { target: { value: 'Kept through the login' } });
    fireEvent.click(within(pane).getByRole('button', { name: 'Connect Instagram' }));
    await act(async () => undefined);
    await act(async () => undefined);
    expect(opened).not.toHaveBeenCalled();
    expect(login).toHaveBeenCalledWith('https://network.example/login');
    expect(within(row).getByRole('button', { name: 'Example Studio on Instagram' }).getAttribute('aria-pressed')).toBe('true');
    expect(words.value).toBe('Kept through the login');
  });

  it('closes the new tab again when the host cannot give the login, and says what went wrong', async () => {
    const { use } = host();
    const tab = { opener: window as unknown, location: { replace: vi.fn() }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as never);
    use.connect.mockRejectedValue(new ClientError('refused', 'Instagram is closed for now.', { status: 409 }));
    const { pane, words } = await composer(use);
    fireEvent.change(words, { target: { value: 'Still here' } });
    fireEvent.click(within(pane).getByRole('button', { name: 'Connect Instagram' }));
    await act(async () => undefined);
    expect(tab.close).toHaveBeenCalledTimes(1);
    expect(tab.location.replace).not.toHaveBeenCalled();
    expect(document.querySelector('.sm-toast')?.textContent).toBeTruthy();
    expect(words.value).toBe('Still here');
  });

  it('says so when the browser stops the new tab, and asks the host for nothing', async () => {
    const { use } = host();
    vi.spyOn(window, 'open').mockReturnValue(null);
    const { pane } = await composer(use);
    fireEvent.click(within(pane).getByRole('button', { name: 'Connect Instagram' }));
    await act(async () => undefined);
    expect(screen.getByText('The browser stopped the new tab. Allow pop-ups for this page, then press Connect again.')).toBeTruthy();
    expect(use.connect).not.toHaveBeenCalled();
  });

  it('shows the host\'s own step in place of Connect, and reads the accounts again when the person comes back', async () => {
    const { use } = host();
    use.overview.mockRejectedValue(new ClientError('refused', 'Sign in first.', { status: 401 }));
    const onPress = vi.fn();
    const { pane } = await composer(use, { connectFirst: { label: 'Sign in to connect', onPress } });
    expect(within(pane).queryByRole('button', { name: /^Connect / })).toBeNull();
    expect(within(pane).queryByRole('button', { name: 'Try again' })).toBeNull();
    const reads = use.overview.mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(use.overview.mock.calls.length).toBe(reads);
    fireEvent.click(within(pane).getByRole('button', { name: 'Sign in to connect' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(use.overview.mock.calls.length).toBe(reads + 1);
  });
});

describe('a film handed to the composer before any account is connected', () => {
  const open = async (use: object, wait = 11_000) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => {
      alone = openComposer({ client: use as never, now, locale: 'en-GB', layout: 'wide', storageKey: null, files: [film()] });
    });
    const words = await screen.findByPlaceholderText('Write something');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(wait);
    });
    return words.closest('[role="dialog"]') as HTMLElement;
  };

  it('is shown at once and uploaded only when an account is chosen', async () => {
    const { use } = host([account('yt', 'youtube', 'Example Studio', { ready: false, problem: 'Signed out' })]);
    const pane = await open(use);
    expect(within(pane).getByText('film.mp4')).toBeTruthy();
    expect(within(pane).queryByRole('progressbar')).toBeNull();
    expect(use.startFile).not.toHaveBeenCalled();
    expect(use.uploadFile).not.toHaveBeenCalled();
    fireEvent.click(within(pane).getByRole('button', { name: /^Example Studio on YouTube/ }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(use.startFile).toHaveBeenCalledTimes(1);
    expect(use.uploadFile).toHaveBeenCalledTimes(1);
  });

  it('takes the step of the host away while it stays open, with the words and the film kept', async () => {
    const { use } = host();
    const onPress = vi.fn();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => {
      alone = openComposer({ client: use as never, now, locale: 'en-GB', layout: 'wide', storageKey: null, files: [film()], connectFirst: { label: 'Sign in to connect', onPress } });
    });
    const words = (await screen.findByPlaceholderText('Write something')) as HTMLTextAreaElement;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    const pane = words.closest('[role="dialog"]') as HTMLElement;
    fireEvent.change(words, { target: { value: 'Written before signing in' } });
    expect(within(pane).getByRole('button', { name: 'Sign in to connect' })).toBeTruthy();
    expect(within(pane).queryByRole('button', { name: 'Connect Instagram' })).toBeNull();
    await act(async () => {
      alone?.update({ connectFirst: undefined });
    });
    expect(within(pane).queryByRole('button', { name: 'Sign in to connect' })).toBeNull();
    expect(within(pane).getByRole('button', { name: 'Connect Instagram' })).toBeTruthy();
    expect(words.isConnected).toBe(true);
    expect(words.value).toBe('Written before signing in');
    expect(within(pane).getByText('film.mp4')).toBeTruthy();
  });

  it('still shows on a network while the networks load, and beside the retry when they could not be read', async () => {
    const { use } = host();
    let fail: (error: Error) => void = () => undefined;
    use.overview.mockImplementation(() => new Promise((_resolve, reject) => (fail = reject)));
    const pane = await open(use, 100);
    expect(pane.querySelectorAll('.sm-pick-skel').length).toBe(3);
    expect(await within(pane).findByRole('group', { name: 'Preview on YouTube' })).toBeTruthy();
    expect(within(pane).queryByText('Connect an account to post.')).toBeNull();
    use.overview.mockRejectedValue(new ClientError('refused', 'No.', { status: 500 }));
    await act(async () => {
      fail(new ClientError('refused', 'No.', { status: 500 }));
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(pane.querySelectorAll('.sm-pick-skel').length).toBe(0);
    expect(within(pane).getByText('This could not be loaded.')).toBeTruthy();
    expect(within(pane).getByRole('group', { name: 'Preview on YouTube' })).toBeTruthy();
    expect(within(pane).getByText('film.mp4')).toBeTruthy();
    const reads = use.overview.mock.calls.length;
    fireEvent.click(within(pane).getByRole('button', { name: 'Try again' }));
    expect(use.overview.mock.calls.length).toBe(reads + 1);
    expect(use.startFile).not.toHaveBeenCalled();
  });

  it('goes on waiting, with the words of the host, when the host will not take it yet: nothing is marked as failed and nothing is lost', async () => {
    const { use } = host();
    use.startFile.mockRejectedValue(new ClientError('refused', 'Not yet.', { status: 401, problems: ['Sign in to save a draft.'] }));
    const pane = await open(use);
    fireEvent.change(within(pane).getByPlaceholderText('Write something'), { target: { value: 'A sage green wardrobe' } });
    fireEvent.click(within(pane).getByRole('button', { name: 'Save draft' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.getByText('Sign in to save a draft.')).toBeTruthy();
    expect(screen.queryByText(/could not be uploaded/)).toBeNull();
    expect(use.saveDraft).not.toHaveBeenCalled();
    expect(within(pane).getByText('film.mp4')).toBeTruthy();
    expect((within(pane).getByPlaceholderText('Write something') as HTMLTextAreaElement).value).toBe('A sage green wardrobe');
    // It is asked again the next time, so it was not given up.
    fireEvent.click(within(pane).getByRole('button', { name: 'Save draft' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(use.startFile).toHaveBeenCalledTimes(2);
  });

  it('is not dropped by Save draft: it is uploaded then, and the person is asked to wait for it', async () => {
    const { use } = host();
    const pane = await open(use);
    expect(use.startFile).not.toHaveBeenCalled();
    fireEvent.click(within(pane).getByRole('button', { name: 'Save draft' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.getByText('Wait until the files have finished uploading.')).toBeTruthy();
    expect(use.saveDraft).not.toHaveBeenCalled();
    expect(use.startFile).toHaveBeenCalledTimes(1);
    fireEvent.click(within(pane).getByRole('button', { name: 'Save draft' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(use.saveDraft).toHaveBeenCalledTimes(1);
    expect((use.saveDraft.mock.calls[0]?.[0] as { files: unknown[] }).files).toHaveLength(1);
  });
});

describe('the accounts page', () => {
  it('offers Connect only for a network that is open and set up', async () => {
    const { use } = host();
    render(<SocialManager client={use as never} now={now} locale="en-GB" layout="wide" storageKey={null} navigate={vi.fn()} view="accounts" />);
    await screen.findByRole('navigation');
    await act(async () => undefined);
    expect(screen.getByRole('button', { name: 'Connect Instagram' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect LinkedIn' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect YouTube' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect X' })).toBeNull();
    expect(screen.getAllByText('Not open yet')).toHaveLength(2);
  });
});
