import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openComposer } from '../../src/ui/open-composer';
import { SocialManager } from '../../src/ui/SocialManager';
import { localZone } from '../../src/logic/time';
import { account, fakeClient, schedule } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);
const now = () => NOW;
// LinkedIn takes words alone, so a post can be written without a file.
const client = (more = {}) => fakeClient({ accounts: [account('li', 'linkedin', 'Sample Person')], ...more });

async function composer(use: object, storageKey: string | null = null) {
  const view = render(<SocialManager client={use as never} now={now} locale="en-GB" layout="wide" storageKey={storageKey} navigate={vi.fn()} />);
  await act(async () => undefined);
  fireEvent.click(screen.getAllByRole('button', { name: 'New post' })[0] as HTMLElement);
  // The composer is fetched when it is first opened.
  const words = (await screen.findByPlaceholderText('Write something')) as HTMLTextAreaElement;
  await act(async () => undefined);
  return { view, pane: words.closest('[role="dialog"]') as HTMLElement, words };
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe('the composer inside the manager', () => {
  it('sends a post once, however often the button is pressed', async () => {
    const use = client();
    let finish: () => void = () => undefined;
    const sent: unknown[] = [];
    use.createPost.mockImplementation(async (input: { requestId: string }) => {
      sent.push(input.requestId);
      await new Promise<void>((resolve) => (finish = resolve));
      return { post: { id: 'p1', text: 'Hello', title: null, link: null, files: [], targets: [], publishAt: null, scheduleId: null, createdAt: NOW.toISOString(), results: null }, repeated: false };
    });
    const { pane, words } = await composer(use);
    fireEvent.change(words, { target: { value: 'Hello' } });
    const send = within(pane).getByRole('button', { name: 'Post now' });
    fireEvent.click(send);
    fireEvent.click(send);
    fireEvent.click(send);
    await act(async () => undefined);
    expect(sent).toHaveLength(1);
    await act(async () => finish());
    expect(use.createPost).toHaveBeenCalledTimes(1);
  });

  it('keeps what was typed through a reload, and forgets it once it is sent', async () => {
    const first = await composer(client(), 'kept');
    fireEvent.change(first.words, { target: { value: 'Typed before the reload' } });
    first.view.unmount();
    const use = client();
    const second = await composer(use, 'kept');
    expect(second.words.value).toBe('Typed before the reload');
    fireEvent.click(within(second.pane).getByRole('button', { name: 'Post now' }));
    await act(async () => undefined);
    expect(use.createPost).toHaveBeenCalledTimes(1);
    second.view.unmount();
    const third = await composer(client(), 'kept');
    expect(third.words.value).toBe('');
  });

  it('says what stops a post once, in red in the form, brings that into sight, and does not say it again at the bottom', async () => {
    const brought = vi.fn();
    const faults = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // A browser of today answers a scroll with a promise, which must never be taken for the cleanup of an effect.
    Element.prototype.scrollIntoView = function (this: Element) {
      brought(this.className);
      return Promise.resolve() as never;
    };
    const { pane } = await composer(client());
    fireEvent.click(within(pane).getByRole('button', { name: 'Add to plan' }));
    await act(async () => undefined);
    const reason = within(pane).getByRole('alert');
    expect(reason.textContent).toBe('Write a few words first.');
    expect(screen.getAllByText('Write a few words first.')).toHaveLength(1);
    expect(document.querySelector('.sm-live')?.textContent).toBe('');
    expect(brought).toHaveBeenCalledWith('sm-problems');
    fireEvent.change(within(pane).getByPlaceholderText('Write something'), { target: { value: 'Hello' } });
    fireEvent.click(within(pane).getByRole('button', { name: 'Add to plan' }));
    await act(async () => undefined);
    expect(screen.queryByText('This panel could not be shown')).toBeNull();
    expect(screen.getByText(/^Planned for /)).toBeTruthy();
    expect(faults.mock.calls.map((call) => String(call[0]))).toEqual([]);
  });

  it('does not keep an empty draft, and says why', async () => {
    const use = client();
    const { pane } = await composer(use);
    fireEvent.click(within(pane).getByRole('button', { name: 'Save draft' }));
    await act(async () => undefined);
    expect(use.saveDraft).not.toHaveBeenCalled();
    expect(screen.getByText('Write something or add a file first. An empty draft is not kept.')).toBeTruthy();
  });

  it('deletes a saved draft from where it is edited, with a way back', async () => {
    const draft = { id: 'd1', text: 'A draft to drop', title: '', link: '', files: [], accountIds: ['li'], updatedAt: NOW.toISOString() };
    const use = client({ drafts: [draft] });
    render(<SocialManager client={use as never} now={now} locale="en-GB" layout="wide" storageKey={null} navigate={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /A draft to drop/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete draft' }));
    expect(screen.queryByRole('dialog', { name: 'New post' })).toBeNull();
    expect(screen.queryByRole('button', { name: /A draft to drop/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: /A draft to drop/ })).toBeTruthy();
    expect(use.removeDraft).not.toHaveBeenCalled();
  });

  it('asks only for a time while a repeat is chosen, and says when the first one goes out', async () => {
    const { pane, words } = await composer(client());
    fireEvent.change(words, { target: { value: 'Hello' } });
    fireEvent.change(within(pane).getByLabelText('Day and time'), { target: { value: '2026-07-10T10:00' } });
    fireEvent.click(within(pane).getByRole('button', { name: 'Every day' }));
    // The 10th of July would be ignored by a repeat, so it is not shown as if it counted.
    expect(within(pane).queryByLabelText('Day and time')).toBeNull();
    const time = within(pane).getByLabelText('Time') as HTMLInputElement;
    expect(time.value).toBe('10:00');
    expect(within(pane).getByText('First one: Tomorrow, 10:00')).toBeTruthy();
    expect(within(pane).queryByRole('button', { name: 'Post now' })).toBeNull();
    fireEvent.change(time, { target: { value: '13:30' } });
    expect(within(pane).getByText('First one: Today, 13:30')).toBeTruthy();
    fireEvent.click(within(pane).getByRole('button', { name: 'Twice a day' }));
    expect(within(pane).queryByLabelText('Time')).toBeNull();
    expect(within(pane).getByText('First one: Today, 18:00')).toBeTruthy();
    fireEvent.click(within(pane).getByRole('button', { name: 'Once' }));
    expect((within(pane).getByLabelText('Day and time') as HTMLInputElement).value).toBe('2026-07-10T13:30');
    expect(within(pane).getByRole('button', { name: 'Post now' })).toBeTruthy();
  });

  it('sends a later free time of a schedule as the time of the post, and only the first one as a place in the schedule', async () => {
    // Thursdays and Fridays at ten; now is Wednesday noon. Both boxes are on the board.
    const line = schedule('s1', { name: 'Mornings', days: [4, 5], times: ['10:00'], timeZone: localZone(), accountIds: ['li'] });
    const sendFrom = async (box: number) => {
      const use = client({ schedules: [line] });
      const view = render(<SocialManager client={use as never} now={now} locale="en-GB" layout="wide" storageKey={null} navigate={vi.fn()} />);
      const boxes = await screen.findAllByRole('button', { name: '10:00 Mornings, free: add a post' });
      expect(boxes).toHaveLength(2);
      fireEvent.click(boxes[box] as HTMLElement);
      const words = await screen.findByPlaceholderText('Write something');
      fireEvent.change(words, { target: { value: 'Hello' } });
      fireEvent.click(within(words.closest('[role="dialog"]') as HTMLElement).getByRole('button', { name: 'Add to plan' }));
      await act(async () => undefined);
      view.unmount();
      return use.createPost.mock.calls[0]?.[0] as { publishAt?: string; scheduleId?: string };
    };
    const first = await sendFrom(0);
    expect(first.scheduleId).toBe('s1');
    expect(first).not.toHaveProperty('publishAt');
    const later = await sendFrom(1);
    expect(later.publishAt).toBe(new Date(2026, 5, 12, 10, 0).toISOString());
    expect(later).not.toHaveProperty('scheduleId');
  });
});

describe('the composer opened by itself', () => {
  it('carries the class and the style the host gives it, so the host can set its colours there, and goes away when closed', async () => {
    const onClose = vi.fn();
    let opened: { close: () => void } = { close: () => undefined };
    await act(async () => {
      opened = openComposer({ client: client() as never, now, locale: 'en-GB', layout: 'wide', storageKey: null, className: 'host-look', style: { colorScheme: 'dark' }, theme: 'dark', onClose });
    });
    await screen.findByPlaceholderText('Write something');
    const root = document.querySelector('.sm-root') as HTMLElement;
    expect([...root.classList]).toEqual(expect.arrayContaining(['sm-root', 'is-overlay', 'host-look']));
    expect(root.style.colorScheme).toBe('dark');
    expect(root.dataset.smTheme).toBe('dark');
    act(() => opened.close());
    expect(document.querySelector('.sm-root')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves what it said on screen when it closes after sending, and goes away with it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onClose = vi.fn();
    const use = client();
    await act(async () => {
      openComposer({ client: use as never, now, locale: 'en-GB', layout: 'wide', storageKey: null, onClose });
    });
    const words = await screen.findByPlaceholderText('Write something');
    await act(async () => undefined);
    fireEvent.change(words, { target: { value: 'Hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post now' }));
    await act(async () => undefined);
    expect(use.createPost).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Sending to 1 account')).toBeTruthy();
    expect(document.querySelector('.sm-root')?.classList.contains('is-said')).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(document.querySelector('.sm-root')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('goes away at once when the person closes it with nothing said', async () => {
    const onClose = vi.fn();
    await act(async () => {
      openComposer({ client: client() as never, now, locale: 'en-GB', layout: 'wide', storageKey: null, onClose });
    });
    await screen.findByPlaceholderText('Write something');
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await act(async () => undefined);
    expect(document.querySelector('.sm-root')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('unmounts after the commit when it closes by itself, with a message and with nothing said, and tells the host once', async () => {
    const complaints = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const closedBy = async (leave: (words: HTMLElement) => void) => {
      const onClose = vi.fn();
      let opened: { close: () => void } = { close: () => undefined };
      await act(async () => {
        opened = openComposer({ client: client() as never, now, locale: 'en-GB', layout: 'wide', storageKey: null, onClose });
      });
      const words = await screen.findByPlaceholderText('Write something');
      await act(async () => undefined);
      leave(words);
      await act(async () => undefined);
      return { onClose, opened };
    };
    const quiet = await closedBy((words) => fireEvent.keyDown(words, { key: 'Escape' }));
    expect(document.querySelector('.sm-root')).toBeNull();
    expect(quiet.onClose).toHaveBeenCalledTimes(1);
    act(() => quiet.opened.close());
    expect(quiet.onClose).toHaveBeenCalledTimes(1);

    vi.useFakeTimers({ shouldAdvanceTime: true });
    const said = await closedBy((words) => {
      fireEvent.change(words, { target: { value: 'Hello' } });
      fireEvent.click(screen.getByRole('button', { name: 'Post now' }));
    });
    expect(screen.getByText('Sending to 1 account')).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(document.querySelector('.sm-root')).toBeNull();
    expect(said.onClose).toHaveBeenCalledTimes(1);

    const outside = await closedBy((words) => {
      fireEvent.change(words, { target: { value: 'Hello again' } });
      fireEvent.click(screen.getByRole('button', { name: 'Post now' }));
    });
    expect(screen.getByText('Sending to 1 account')).toBeTruthy();
    act(() => outside.opened.close());
    expect(document.querySelector('.sm-root')).toBeNull();
    expect(outside.onClose).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(outside.onClose).toHaveBeenCalledTimes(1);
    expect(complaints.mock.calls.map((call) => String(call[0]))).toEqual([]);
  });

  it('says which file is not kept when it is closed before the file arrived, and stays for that message', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const use = client();
    use.uploadFile.mockRejectedValue(new Error('down'));
    const onClose = vi.fn();
    await act(async () => {
      openComposer({ client: use as never, now, locale: 'en-GB', layout: 'wide', storageKey: null, onClose, files: [new File(['abc'], 'film.mp4', { type: 'video/mp4' })] });
    });
    const words = await screen.findByPlaceholderText('Write something');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    expect(use.uploadFile).toHaveBeenCalled();
    fireEvent.keyDown(words, { key: 'Escape' });
    await act(async () => undefined);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('film.mp4 had not finished uploading, so it is not kept.')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(document.querySelector('.sm-root')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
