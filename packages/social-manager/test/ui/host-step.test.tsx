import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SocialAccount } from '../../src/client/types';
import { AccountPage } from '../../src/ui/AccountPage';
import { ProblemSteps } from '../../src/ui/ProblemSteps';
import { SocialManager } from '../../src/ui/SocialManager';
import { SocialProvider } from '../../src/ui/SocialProvider';
import { account, fakeClient } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);
const now = () => NOW;
const SIGNED_OUT = account('ig', 'instagram', 'Example Studio', { ready: false, problem: 'Signed out' });

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function step() {
  return { label: 'Sign in to connect', onPress: vi.fn() };
}

async function manager(accounts: SocialAccount[], more: object = {}) {
  const client = fakeClient({ accounts });
  const view = render(<SocialManager client={client as never} now={now} locale="en-GB" layout="wide" storageKey={null} defaultView="accounts" {...more} />);
  await act(async () => undefined);
  await screen.findByRole('heading', { name: 'Accounts', level: 1 });
  await act(async () => undefined);
  return { client, view };
}

describe('a step of the host before an account can be connected', () => {
  it('stands once above the networks still to connect, in place of a Connect on each of them', async () => {
    const first = step();
    const { client } = await manager([], { connectFirst: first });
    const list = screen.getByRole('heading', { name: 'Not connected' }).closest('.sm-pad') as HTMLElement;
    // Every network keeps its tile and its name.
    expect(within(list).getAllByRole('listitem').length).toBe(9);
    expect(within(list).getByRole('heading', { name: 'Pinterest' })).toBeTruthy();
    expect(within(list).queryByRole('button', { name: /^Connect / })).toBeNull();
    const buttons = within(list).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Sign in to connect']);
    expect((buttons[0] as HTMLElement).parentElement).toBe(screen.getByRole('heading', { name: 'Not connected' }).parentElement);
    fireEvent.click(buttons[0] as HTMLElement);
    expect(first.onPress).toHaveBeenCalledTimes(1);
    expect(client.connect).not.toHaveBeenCalled();
  });

  it('is not there without the step: each open network has its own Connect, which asks the host for the login', async () => {
    const { client } = await manager([]);
    const list = screen.getByRole('heading', { name: 'Not connected' }).closest('.sm-pad') as HTMLElement;
    expect(within(list).queryByRole('button', { name: 'Sign in to connect' })).toBeNull();
    // The fake host keeps Threads closed.
    expect(within(list).getAllByRole('button', { name: /^Connect / }).length).toBe(8);
    fireEvent.click(within(list).getByRole('button', { name: 'Connect Pinterest' }));
    await act(async () => undefined);
    expect(client.connect).toHaveBeenCalledWith('pinterest', expect.any(String));
  });

  it('is taken by "Sign in again" in the list of accounts too', async () => {
    const first = step();
    const { client } = await manager([SIGNED_OUT], { connectFirst: first });
    fireEvent.click(within(screen.getByRole('table')).getByRole('button', { name: 'Sign in again' }));
    expect(first.onPress).toHaveBeenCalledTimes(1);
    expect(client.connect).not.toHaveBeenCalled();
  });

  it('is taken on the page of an account and under a post that failed for a signed-out account', async () => {
    const first = step();
    const client = fakeClient({ accounts: [SIGNED_OUT] });
    render(
      <SocialProvider client={client as never} now={now} locale="en-GB" layout="wide" storageKey={null} connectFirst={first}>
        <AccountPage accountId="ig" />
        <ProblemSteps kind="failed" network="instagram" accountId="ig" postId="1" />
      </SocialProvider>,
    );
    await act(async () => undefined);
    const again = await screen.findAllByRole('button', { name: 'Sign in again' });
    expect(again.length).toBe(2);
    for (const button of again) fireEvent.click(button);
    expect(first.onPress).toHaveBeenCalledTimes(2);
    expect(client.connect).not.toHaveBeenCalled();
  });

  it('asks the host for the login in those places when there is no step', async () => {
    const client = fakeClient({ accounts: [SIGNED_OUT] });
    render(
      <SocialProvider client={client as never} now={now} locale="en-GB" layout="wide" storageKey={null}>
        <AccountPage accountId="ig" />
        <ProblemSteps kind="failed" network="instagram" accountId="ig" postId="1" />
      </SocialProvider>,
    );
    await act(async () => undefined);
    for (const button of await screen.findAllByRole('button', { name: 'Sign in again' })) fireEvent.click(button);
    await act(async () => undefined);
    expect(client.connect).toHaveBeenCalledTimes(2);
  });

  it('has everything read again once the step is done, and not before', async () => {
    const first = step();
    const { client, view } = await manager([], { connectFirst: first });
    const reads = () => [client.overview, client.listPosts, client.listDrafts, client.listSchedules].map((read) => read.mock.calls.length);
    const before = reads();
    view.rerender(<SocialManager client={client as never} now={now} locale="en-GB" layout="wide" storageKey={null} defaultView="accounts" connectFirst={{ ...first }} />);
    await act(async () => undefined);
    expect(reads()).toEqual(before);
    view.rerender(<SocialManager client={client as never} now={now} locale="en-GB" layout="wide" storageKey={null} defaultView="accounts" />);
    await act(async () => undefined);
    expect(reads()).toEqual(before.map((count) => count + 1));
    // Without a step before, nothing is read twice.
    view.rerender(<SocialManager client={client as never} now={now} locale="en-GB" layout="wide" storageKey={null} defaultView="accounts" brand={{ name: 'Example' }} />);
    await act(async () => undefined);
    expect(reads()).toEqual(before.map((count) => count + 1));
  });
});

describe('a new schedule before any account is connected', () => {
  async function form(accounts: SocialAccount[]) {
    const client = fakeClient({ accounts });
    render(<SocialManager client={client as never} now={now} locale="en-GB" layout="wide" storageKey={null} />);
    await act(async () => undefined);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Repeat/ }))[0] as HTMLElement);
    const pane = await screen.findByRole('dialog', { name: 'Repeating schedules' });
    await act(async () => undefined);
    return { client, pane, add: within(pane).getByRole('button', { name: 'Add schedule' }) as HTMLButtonElement };
  }

  it('can be filled in, and its button waits and says in one line what is missing', async () => {
    const { client, pane, add } = await form([]);
    expect(add.disabled).toBe(true);
    expect(within(add.closest('footer') as HTMLElement).getByText('Connect an account to post.')).toBeTruthy();
    expect(within(pane).queryByText('Shows on your plan at once')).toBeNull();
    // The days and the times are there and can be set.
    const monday = within(pane).getByRole('button', { name: 'Monday' });
    expect(monday.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(monday);
    expect(within(pane).getByRole('button', { name: 'Monday' }).getAttribute('aria-pressed')).toBe('false');
    const time = pane.querySelector('input[type="time"]') as HTMLInputElement;
    fireEvent.change(time, { target: { value: '17:30' } });
    expect((pane.querySelector('input[type="time"]') as HTMLInputElement).value).toBe('17:30');
    fireEvent.click(add);
    await act(async () => undefined);
    expect(client.createSchedule).not.toHaveBeenCalled();
  });

  it('can be added as before once an account is there', async () => {
    const { client, pane, add } = await form([account('ig', 'instagram')]);
    expect(add.disabled).toBe(false);
    expect(within(pane).getByText('Shows on your plan at once')).toBeTruthy();
    expect(within(pane).queryByText('Connect an account to post.')).toBeNull();
    fireEvent.click(add);
    await act(async () => undefined);
    expect(client.createSchedule).toHaveBeenCalledTimes(1);
  });
});
