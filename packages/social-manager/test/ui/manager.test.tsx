import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Boundary } from '../../src/ui/Boundary';
import { useManager } from '../../src/ui/context';
import { SocialManager } from '../../src/ui/SocialManager';
import { SocialProvider } from '../../src/ui/SocialProvider';
import { ACCOUNTS, fakeClient, happened, picture, post, schedule, target } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);
const now = () => NOW;
const at = (days: number, hour: number) => new Date(2026, 5, 10 + days, hour).toISOString();

async function shown(client: ReturnType<typeof fakeClient> | object, props: Record<string, unknown> = {}) {
  const view = render(<SocialManager client={client as never} now={now} locale="en-GB" layout="wide" storageKey={null} navigate={vi.fn()} {...props} />);
  await screen.findByRole('navigation');
  await act(async () => undefined);
  return view;
}

// jsdom draws nothing, so it has nowhere to scroll to.
Element.prototype.scrollIntoView = () => undefined;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('what a host cannot do is not shown', () => {
  it('has no bell, no schedules, no drafts and no editing for a client with only the basics', async () => {
    const full = fakeClient({ posts: [post('1', at(1, 10))] });
    await shown({ overview: full.overview, listPosts: full.listPosts, createPost: full.createPost });
    expect(screen.queryByRole('button', { name: /^Activity/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Repeat/ })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Drafts' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /Post 1/ }));
    const pane = await screen.findByRole('dialog', { name: 'Post' });
    expect(within(pane).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(pane).queryByRole('button', { name: 'Delete post' })).toBeNull();
    expect(within(pane).queryByRole('button', { name: 'Duplicate' })).toBeNull();
  });

  it('has them for a client that can do everything, and the bell says how many need a look', async () => {
    await shown(fakeClient({ posts: [post('1', at(1, 10))], activity: [happened('a', 'failed'), happened('b', 'unsure', { postId: '2' }), happened('c', 'posted', { postId: '3' })] }));
    expect(screen.getByRole('button', { name: 'Activity, 2 need a look' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Repeat/ })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Drafts' })).toBeTruthy();
  });

  it('offers no way to send again when the host has none, and still says to look first', async () => {
    const full = fakeClient({ posts: [post('1', at(-1, 18), { targets: [target('ig', 'posted'), target('tt', 'unsure', { problem: 'TikTok did not answer.' })] })] });
    const { retryTarget: _retry, confirmTarget: _confirm, ...rest } = full;
    await shown(rest, { defaultView: 'posts' });
    fireEvent.click(await screen.findByRole('button', { name: 'Post 1' }));
    const pane = await screen.findByRole('dialog', { name: 'Post' });
    expect(within(pane).getByText(/TikTok did not answer\. Look on TikTok first, so it does not go out twice\./)).toBeTruthy();
    expect(within(pane).queryByRole('button', { name: 'Send again' })).toBeNull();
    expect(within(pane).queryByRole('button', { name: 'It is there' })).toBeNull();
  });
});

describe('a post that may already be up', () => {
  const unsure = () => fakeClient({ accounts: ACCOUNTS.map((entry) => (entry.id === 'tt' ? { ...entry, url: 'https://example.com/tiktok' } : entry)), posts: [post('1', at(-1, 18), { targets: [target('ig', 'posted'), target('tt', 'unsure', { problem: 'TikTok did not answer.' })] })], activity: [happened('a', 'unsure', { network: 'tiktok', accountId: 'tt', postId: '1', reason: 'TikTok did not answer.' })] });

  it('says Needs a look, never plain success, and puts looking before sending', async () => {
    const client = unsure();
    await shown(client, { defaultView: 'posts' });
    const row = (await screen.findByRole('button', { name: 'Post 1' })).closest('tr') as HTMLElement;
    expect(within(row).getByText('Needs a look')).toBeTruthy();
    expect(within(row).queryByText('Posted')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Activity, 1 needs a look' }));
    const pane = await screen.findByRole('dialog', { name: 'Activity' });
    const entry = (await within(pane).findByText('This may already be on TikTok')).closest('li') as HTMLElement;
    const steps = [...entry.querySelectorAll('.sm-steps:not(.is-quiet) > *')].map((element) => element.textContent);
    expect(steps).toEqual(['Look on TikTok', 'It is there', 'Send again']);
    const look = within(entry).getByRole('link', { name: 'Look on TikTok' });
    expect([look.getAttribute('rel'), look.getAttribute('target'), look.getAttribute('href')?.startsWith('https://')]).toEqual(['noopener noreferrer', '_blank', true]);
    expect(client.retryTarget).not.toHaveBeenCalled();
  });

  it('is settled without sending when the person says it is there', async () => {
    const client = unsure();
    await shown(client);
    fireEvent.click(screen.getByRole('button', { name: /^Activity/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'It is there' }));
    await act(async () => undefined);
    expect(client.confirmTarget).toHaveBeenCalledWith('1', 'tt');
    expect(client.retryTarget).not.toHaveBeenCalled();
    expect(client.createPost).not.toHaveBeenCalled();
    expect(await screen.findByText('Noted. It will not be sent again.')).toBeTruthy();
  });
});

describe('a waiting post that is edited', () => {
  it('sends the new words only, so what the server holds about its accounts and files stays', async () => {
    const client = fakeClient({ posts: [post('1', at(1, 10), { files: [picture('a')], targets: [target('ig', 'waiting'), target('pin', 'waiting', { options: { board: 'b1' } })] })] });
    await shown(client, { defaultView: 'posts' });
    fireEvent.click(await screen.findByRole('button', { name: 'Post 1' }));
    fireEvent.click(await within(await screen.findByRole('dialog', { name: 'Post' })).findByRole('button', { name: 'Edit' }));
    const pane = await screen.findByRole('dialog', { name: 'Edit post' });
    fireEvent.change(within(pane).getByPlaceholderText('Write something'), { target: { value: 'Better words' } });
    await act(async () => undefined);
    fireEvent.click(within(pane).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(client.editPost).toHaveBeenCalledTimes(1));
    expect(client.editPost.mock.calls[0]).toEqual(['1', { text: 'Better words', title: null, link: null }]);
  });
});

describe('a permission that ends soon', () => {
  it('is told in the words the server sent, not as a sign-out', async () => {
    const sentence = 'The permission of LinkedIn ends on 19 June. Connect again before then.';
    await shown(fakeClient({ activity: [happened('r', 'reconnect', { network: 'linkedin', accountId: 'li', postId: null, message: sentence })] }));
    fireEvent.click(screen.getByRole('button', { name: 'Activity, 1 needs a look' }));
    const pane = await screen.findByRole('dialog', { name: 'Activity' });
    expect((await within(pane).findByRole('heading', { name: sentence })).closest('li')?.textContent).not.toMatch(/signed|needs you to connect/i);
    expect(within(pane).getAllByText(sentence)).toHaveLength(1);
  });
});

describe('the page of an account', () => {
  const page = (more: object) => ({ profile: { name: 'Example Studio', handle: '@example', picture: null, bio: null, followers: 12500, following: null, posts: 64, url: null }, posts: [], next: null, note: null, ...more });

  it('lists what was sent from here when the network gives no posts of its own', async () => {
    const client = fakeClient({ posts: [post('1', at(-1, 10), { targets: [target('li', 'posted', { url: 'https://example.com/li/1' })] }), post('2', at(1, 10), { targets: [target('li', 'waiting')] })] });
    client.accountPage.mockImplementation(async () => page({ note: 'This network shows a personal profile only to its owner.' }) as never);
    await shown(client, { defaultView: 'account:li' });
    const wall = (await screen.findByText('This network shows a personal profile only to its owner.')).closest('.sm-wall') as HTMLElement;
    expect(await within(wall).findByText('Post 1')).toBeTruthy();
    expect(within(wall).queryByText('Post 2')).toBeNull();
    expect(within(wall).queryByText('Nothing is posted here yet.')).toBeNull();
  });

  it('counts in the words of the network, and shows views and likes only when they are given', async () => {
    const client = fakeClient();
    client.accountPage.mockImplementation(async () => page({ profile: { ...page({}).profile, views: 1200000 } }) as never);
    await shown(client, { defaultView: 'account:yt' });
    const figures = (await screen.findByText('subscribers')).closest('.sm-nums') as HTMLElement;
    expect([...figures.querySelectorAll('span')].map((unit) => unit.textContent)).toEqual(['subscribers', 'views', 'videos']);
  });
});

describe('text from people and networks', () => {
  it('is shown as text, never as markup, and only https links become links', async () => {
    const words = '<img src=x onerror="window.hacked=1"><b>bold</b>';
    const client = fakeClient({
      posts: [post('1', at(-1, 10), { text: words, targets: [target('ig', 'posted', { url: 'javascript:alert(1)' }), target('pin', 'posted', { url: 'https://example.com/pin/1' }), target('fb', 'failed', { problem: '<script>window.hacked=2</script>' })] })],
      activity: [happened('a', 'failed', { reason: '<i>reason</i>', message: '<u>step</u>' })],
    });
    const { container } = await shown(client, { defaultView: 'posts' });
    fireEvent.click(await screen.findByRole('button', { name: words }));
    const pane = await screen.findByRole('dialog', { name: 'Post' });
    await act(async () => undefined);
    expect(container.querySelector('img[src="x"], script, u')).toBeNull();
    expect([...container.querySelectorAll('b')].some((bold) => bold.textContent === 'bold')).toBe(false);
    expect((window as unknown as { hacked?: number }).hacked).toBeUndefined();
    expect(within(pane).getByText(/<script>window\.hacked=2<\/script>/)).toBeTruthy();
    const links = within(pane).getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(links).toContain('https://example.com/pin/1');
    expect(links.some((href) => href?.startsWith('javascript:'))).toBe(false);
    for (const link of container.querySelectorAll('a[href]')) expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

describe('panels and the keyboard', () => {
  it('moves focus into an opened panel, keeps Tab inside it, and gives focus back on Escape', async () => {
    await shown(fakeClient({ activity: [happened('a', 'failed')] }));
    const bell = screen.getByRole('button', { name: /^Activity/ });
    bell.focus();
    fireEvent.click(bell);
    const pane = await screen.findByRole('dialog', { name: 'Activity' });
    expect(pane.contains(document.activeElement)).toBe(true);
    // jsdom lays nothing out, so every stop is given a box for the walk.
    for (const stop of pane.querySelectorAll<HTMLElement>('button, a')) stop.getClientRects = () => [{}] as unknown as DOMRectList;
    const stops = [...pane.querySelectorAll<HTMLElement>('button:not(:disabled), [href]')];
    stops[stops.length - 1]?.focus();
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Tab' });
    expect(document.activeElement).toBe(stops[0]);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(stops[stops.length - 1]);
    fireEvent.keyDown(pane, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Activity' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Activity/ }));
  });
});

describe('schedules', () => {
  const data = () => ({ schedules: [schedule('q', { name: 'Morning', accountIds: ['ig', 'pin'], days: [1, 3], times: ['09:00'] })], posts: [post('1', null, { scheduleId: 'q', order: 1 }), post('2', null, { scheduleId: 'q', order: 2 }), post('3', at(-2, 9), { scheduleId: 'q', targets: [target('ig', 'posted')] })] });

  it('asks before deleting, naming the waiting posts that will not go out, and keeps on "Keep it"', async () => {
    const client = fakeClient(data());
    await shown(client);
    fireEvent.click(screen.getByRole('button', { name: /^Repeat/ }));
    const pane = await screen.findByRole('dialog', { name: 'Repeating schedules' });
    fireEvent.click(await within(pane).findByRole('button', { name: 'Delete Morning' }));
    expect(within(pane).getByText('2 waiting posts in it will not go out. Posts already out stay.')).toBeTruthy();
    expect(client.deleteSchedule).not.toHaveBeenCalled();
    fireEvent.click(within(pane).getByRole('button', { name: 'Keep it' }));
    expect(within(pane).queryByText(/will not go out/)).toBeNull();
    expect(client.deleteSchedule).not.toHaveBeenCalled();
  });

  it('opens a schedule in the form with what it holds, and saves the change', async () => {
    const client = fakeClient(data());
    await shown(client);
    fireEvent.click(screen.getByRole('button', { name: /^Repeat/ }));
    const pane = await screen.findByRole('dialog', { name: 'Repeating schedules' });
    fireEvent.click(await within(pane).findByRole('button', { name: 'Edit Morning' }));
    expect(within(pane).getByRole('heading', { name: 'Edit schedule' })).toBeTruthy();
    const name = within(pane).getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    expect(name.value).toBe('Morning');
    const form = name.closest('.sm-new-schedule') as HTMLElement;
    expect(within(form).getAllByRole('button', { pressed: true }).map((button) => button.getAttribute('aria-label'))).toEqual(expect.arrayContaining(['Monday', 'Wednesday']));
    fireEvent.change(name, { target: { value: 'Early' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Friday' }));
    fireEvent.click(within(pane).getByRole('button', { name: 'Save schedule' }));
    await act(async () => undefined);
    expect(client.editSchedule).toHaveBeenCalledWith('q', { name: 'Early', days: [1, 3, 5], times: ['09:00'], repeat: false, accountIds: ['ig', 'pin'] });
    expect(client.createSchedule).not.toHaveBeenCalled();
    expect(within(pane).getByRole('heading', { name: 'New schedule' })).toBeTruthy();
  });

  it('shows no pen and no bin when the host cannot change or delete', async () => {
    const { editSchedule: _edit, deleteSchedule: _delete, ...rest } = fakeClient(data());
    await shown(rest);
    fireEvent.click(screen.getByRole('button', { name: /^Repeat/ }));
    const pane = await screen.findByRole('dialog', { name: 'Repeating schedules' });
    await within(pane).findByText('Morning');
    expect(within(pane).queryByRole('button', { name: 'Edit Morning' })).toBeNull();
    expect(within(pane).queryByRole('button', { name: 'Delete Morning' })).toBeNull();
  });
});

describe('errors', () => {
  function Breaks({ fail }: { fail: () => boolean }): ReactElement {
    if (fail()) throw new Error('This part cannot be drawn');
    return <p>The part is fine</p>;
  }
  function Guarded({ fail }: { fail: () => boolean }): ReactElement {
    const { store, strings } = useManager();
    return (
      <Boundary where="page:test" kind="page" store={store} strings={strings}>
        <Breaks fail={fail} />
      </Boundary>
    );
  }

  it('keeps a part that cannot be drawn from taking the rest down, tells the host, and tries again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onError = vi.fn();
    let broken = true;
    render(
      <SocialProvider client={fakeClient() as never} now={now} onError={onError} storageKey={null}>
        <p>Beside it</p>
        <Guarded fail={() => broken} />
      </SocialProvider>,
    );
    const alert = await screen.findByRole('alert');
    expect(screen.getByText('Beside it')).toBeTruthy();
    expect(within(alert).getByText('This page could not be shown')).toBeTruthy();
    const reference = /Number for support: (SM-[0-9A-Z]{6})/.exec(alert.textContent ?? '')?.[1];
    expect(reference).toBeTruthy();
    const told = onError.mock.calls.find(([, context]) => context.where === 'page:test');
    expect(told?.[0]).toBeInstanceOf(Error);
    expect(told?.[1]).toEqual({ where: 'page:test', reference });
    broken = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('The part is fine')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when the connection is cut, and takes the line away when it is back', async () => {
    await shown(fakeClient());
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(screen.getByText('You are offline. Planned posts still go out on time.')).toBeTruthy();
    act(() => void window.dispatchEvent(new Event('online')));
    expect(screen.queryByText(/You are offline/)).toBeNull();
    expect(screen.getByText('You are back online')).toBeTruthy();
  });
});

describe('inside another site', () => {
  it('leaves no listener on the window or the document after it is taken away', async () => {
    const added: string[] = [];
    const removed: string[] = [];
    for (const place of [window, document]) {
      const add = place.addEventListener.bind(place);
      const remove = place.removeEventListener.bind(place);
      vi.spyOn(place, 'addEventListener').mockImplementation((type: string, ...rest: unknown[]) => (added.push(type), (add as (...all: unknown[]) => void)(type, ...rest)));
      vi.spyOn(place, 'removeEventListener').mockImplementation((type: string, ...rest: unknown[]) => (removed.push(type), (remove as (...all: unknown[]) => void)(type, ...rest)));
    }
    const view = await shown(fakeClient({ posts: [post('1', at(1, 10))], activity: [happened('a', 'failed')] }));
    fireEvent.click(screen.getByRole('button', { name: /^Activity/ }));
    await screen.findByRole('dialog', { name: 'Activity' });
    view.unmount();
    const ours = (list: string[]) => list.filter((type) => ['online', 'offline', 'visibilitychange', 'focus', 'resize', 'keydown', 'pointermove', 'pointerup', 'scroll', 'storage', 'pagehide', 'beforeunload'].includes(type)).sort();
    expect(ours(added).length).toBeGreaterThan(1);
    expect(ours(removed)).toEqual(ours(added));
  });
});

describe('a post that did not go out because the network signed the account out', () => {
  const failed = () =>
    fakeClient({
      posts: [post('1', at(-1, 18), { targets: [target('fb', 'failed', { problem: 'Facebook signed you out.' })] })],
      activity: [happened('f', 'failed', { network: 'facebook', accountId: 'fb', accountName: 'Example Page', message: 'Facebook signed you out.' })],
    });
  const stepsOf = (within: HTMLElement) => [...within.querySelectorAll('.sm-steps:not(.is-quiet) > *')].map((element) => element.textContent);

  it('asks to sign in again and then to press Send again, and promises nothing that signing in does not do', async () => {
    await shown(failed(), { defaultView: 'posts' });
    fireEvent.click(await screen.findByRole('button', { name: 'Activity, 1 needs a look' }));
    const log = await screen.findByRole('dialog', { name: 'Activity' });
    const entry = (await within(log).findByText('Did not go out on Facebook Page')).closest('li') as HTMLElement;
    expect(within(entry).getByText('Facebook signed you out. Sign in again, then press Send again.')).toBeTruthy();
    expect(stepsOf(entry)).toEqual(['Sign in again']);
    fireEvent.keyDown(log, { key: 'Escape' });
    fireEvent.click(await screen.findByRole('button', { name: 'Post 1' }));
    const pane = await screen.findByRole('dialog', { name: 'Post' });
    expect(within(pane).getByText(/Facebook signed you out\. Sign in again, then press Send again\./)).toBeTruthy();
    expect(stepsOf(pane)).toEqual(['Sign in again']);
    expect(document.body.textContent).not.toMatch(/goes out|and send|and post/i);
  });

  it('does not say to press Send again where the host has no way to send again', async () => {
    const { retryTarget: _retry, ...rest } = failed();
    await shown(rest, { defaultView: 'posts' });
    fireEvent.click(await screen.findByRole('button', { name: 'Post 1' }));
    const pane = await screen.findByRole('dialog', { name: 'Post' });
    expect(stepsOf(pane)).toEqual(['Sign in again']);
    expect(pane.textContent).not.toMatch(/Send again/);
  });

  it('is still a post that did not go out after signing in, now with Send again, and nothing is sent until that is pressed', async () => {
    const client = failed();
    const signedIn = vi.fn(async () => {
      client.overview.mockImplementation(async () => ({ networks: [{ id: 'facebook', open: true }], accounts: ACCOUNTS.map((entry) => ({ ...entry, ready: true, problem: null })) }));
    });
    await shown(client, { defaultView: 'posts', navigate: signedIn });
    fireEvent.click(await screen.findByRole('button', { name: 'Post 1' }));
    const pane = await screen.findByRole('dialog', { name: 'Post' });
    fireEvent.click(within(pane).getByRole('button', { name: 'Sign in again' }));
    await waitFor(() => expect(stepsOf(pane)).toEqual(['Send again']));
    expect(signedIn).toHaveBeenCalledTimes(1);
    expect(within(pane).getAllByText('Did not go out').length).toBeGreaterThan(0);
    expect(pane.textContent).not.toMatch(/Sign in/);
    expect(client.retryTarget).not.toHaveBeenCalled();
    fireEvent.click(within(pane).getByRole('button', { name: 'Send again' }));
    await waitFor(() => expect(client.retryTarget).toHaveBeenCalledWith('1', 'fb'));
  });
});
