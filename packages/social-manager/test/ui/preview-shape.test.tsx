/// <reference types="vite/client" />
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NetworkId } from '../../src/client/types';
import { NETWORK_ORDER } from '../../src/logic/networks';
import composerSheet from '../../src/styles/composer.css?raw';
import phoneSheet from '../../src/styles/phone.css?raw';
import { Icon } from '../../src/ui/kit';
import { NetworkPreview, type PreviewFile } from '../../src/ui/NetworkPreview';
import { SocialManager } from '../../src/ui/SocialManager';
import { account, fakeClient } from '../fake';

const STILL = 'https://cdn.example/still.jpg';
const FILM = 'https://cdn.example/film.mp4';
const video = (width: number | null, height: number | null, more: Partial<PreviewFile> = {}): PreviewFile => ({ kind: 'video', preview: STILL, source: FILM, width, height, ...more });
const photo = (width: number | null, height: number | null, preview = 'https://cdn.example/photo.jpg'): PreviewFile => ({ kind: 'image', preview, width, height });

const VIDEOS = { wide: video(1920, 1080), tall: video(1080, 1920), square: video(1080, 1080) };
type Cut = keyof typeof VIDEOS;

const RULES = (sheet: string) => [...sheet.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((rule) => ({ selector: (rule[1] ?? '').trim(), body: rule[2] ?? '' }));

/** The test browser writes a shape as a number over 1, rounded to five places. */
const ratioOf = (shape: string): number => {
  const [over = '', under = '1'] = shape.split('/');
  return Math.round((Number(over) / Number(under)) * 1000) / 1000;
};
const r = (value: number): number => Math.round(value * 1000) / 1000;

function facts(container: HTMLElement) {
  const box = container.querySelector('.sm-media') as HTMLElement;
  return {
    box,
    ratio: ratioOf(box.style.aspectRatio),
    // The whole file shows, with bands where its shape is not the box's. Otherwise the box is filled and the rest is cut off.
    whole: box.classList.contains('is-whole'),
    // The tall screen of a Short, a reel or a TikTok.
    tallScreen: container.querySelector('.sm-reel') !== null,
  };
}

function shown(network: NetworkId, files: PreviewFile[], kind: 'video' | 'photo' = 'video') {
  const view = render(<NetworkPreview network={network} name="Example Studio" handle="@example" text="The words" title="The title" kind={kind} files={files} />);
  return { view, ...facts(view.container) };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What each network does with a video of each shape: the box it is drawn in, and whether that is the tall screen. */
function expected(network: NetworkId, cut: Cut): { ratio: number; tallScreen: boolean } {
  const own = { wide: 16 / 9, tall: 9 / 16, square: 1 }[cut];
  if (network === 'youtube') return cut === 'wide' ? { ratio: 16 / 9, tallScreen: false } : { ratio: 9 / 16, tallScreen: true };
  if (network === 'instagram' || network === 'tiktok') return { ratio: 9 / 16, tallScreen: true };
  if (network === 'pinterest') return { ratio: own, tallScreen: false };
  // Facebook, Threads, X and LinkedIn: the video's own shape, and a box no taller than 4:5 for a very tall one.
  return { ratio: Math.max(0.8, own), tallScreen: false };
}

describe('the shape of a video in the preview', () => {
  it('is tried on every network', () => {
    expect([...NETWORK_ORDER].sort()).toEqual(['facebook', 'instagram', 'linkedin', 'linkedin_page', 'pinterest', 'threads', 'tiktok', 'x', 'youtube']);
  });

  const cases = NETWORK_ORDER.flatMap((network) => (['wide', 'tall', 'square'] as const).map((cut) => [network, cut] as const));
  it.each(cases)('on %s a %s video shows whole, in the box that network gives it', (network, cut) => {
    const { ratio, whole, tallScreen, view } = shown(network, [VIDEOS[cut]]);
    const want = expected(network, cut);
    expect(ratio).toBeCloseTo(want.ratio, 2);
    expect(tallScreen).toBe(want.tallScreen);
    expect(whole).toBe(true);
    expect(within(view.container).getByRole('button', { name: 'Play' })).toBeTruthy();
  });

  it('never cuts a video where it shows whole: the still and the video are fitted inside the box, on a dark ground', () => {
    const rules = RULES(composerSheet);
    const fit = rules.filter((rule) => /object-fit/.test(rule.body) && /\.sm-media/.test(rule.selector));
    const whole = fit.find((rule) => rule.selector.includes('.sm-media.is-whole .sm-pic') && rule.selector.includes('.sm-media.is-whole video'));
    expect(whole?.body).toMatch(/object-fit:\s*contain/);
    expect(rules.find((rule) => rule.selector === '.sm-media.is-whole')?.body).toMatch(/background:\s*#000/);
    // The rule that fills the box comes first in the sheet, so the one that fits wins.
    expect(fit.findIndex((rule) => /cover/.test(rule.body))).toBeLessThan(fit.indexOf(whole as (typeof fit)[number]));
  });

  it('draws a wide video on YouTube as an ordinary video, with its title and the name under the player, and a tall one as a Short', () => {
    const wide = shown('youtube', [VIDEOS.wide]);
    const under = wide.view.container.querySelector('.sm-mock-who.is-under') as HTMLElement;
    expect(under.previousElementSibling).toBe(wide.box);
    expect(within(under).getByText('The title')).toBeTruthy();
    expect(within(under).getByText('Example Studio')).toBeTruthy();
    expect(wide.view.container.querySelector('.sm-reel')).toBeNull();
    cleanup();
    const tall = shown('youtube', [VIDEOS.tall]);
    expect(tall.view.container.querySelector('.sm-mock-who.is-under')).toBeNull();
    expect(within(tall.view.container.querySelector('.sm-reel') as HTMLElement).getByText('The title')).toBeTruthy();
  });

  it('keeps the tall screen on Instagram and TikTok for a wide video, with the words over it', () => {
    for (const network of ['instagram', 'tiktok'] as const) {
      const { view, box } = shown(network, [VIDEOS.wide]);
      const words = view.container.querySelector('.sm-reel') as HTMLElement;
      expect(words.parentElement).toBe(box.parentElement);
      expect(within(words).getByText('The words')).toBeTruthy();
      cleanup();
    }
  });
});

describe('the shape of a photo in the preview', () => {
  it('keeps one photo in its own shape where the network does, and limits a very tall one without cutting it', () => {
    for (const network of ['facebook', 'threads', 'x', 'linkedin', 'linkedin_page'] as const) {
      const wide = shown(network, [photo(3000, 1000)], 'photo');
      expect([wide.ratio, wide.whole]).toEqual([3, true]);
      cleanup();
      const tall = shown(network, [photo(1000, 3000)], 'photo');
      expect([tall.ratio, tall.whole]).toEqual([0.8, true]);
      cleanup();
    }
    const pin = shown('pinterest', [photo(1000, 1500)], 'photo');
    expect(pin.ratio).toBeCloseTo(2 / 3, 2);
    expect(pin.whole).toBe(true);
    cleanup();
    expect(shown('pinterest', [photo(1000, 3000)], 'photo').ratio).toBe(0.5);
  });

  it('cuts a photo on Instagram only where Instagram does: wider than 1.91 to 1, or taller than 4 to 5', () => {
    expect(shown('instagram', [photo(1200, 1000)], 'photo').ratio).toBeCloseTo(1.2, 2);
    cleanup();
    const wide = shown('instagram', [photo(3000, 1000)], 'photo');
    expect([wide.ratio, wide.whole]).toEqual([1.91, false]);
    cleanup();
    const tall = shown('instagram', [photo(1000, 3000)], 'photo');
    expect([tall.ratio, tall.whole]).toEqual([0.8, false]);
  });

  it('keeps the shared frame for several photos', () => {
    const { ratio, whole } = shown('facebook', [photo(3000, 1000), photo(1000, 3000, 'https://cdn.example/second.jpg')], 'photo');
    expect(ratio).toBeCloseTo(4 / 3, 2);
    expect(whole).toBe(false);
  });
});

describe('a file whose size was not given', () => {
  const sized = (element: Element, width: number, height: number, names: [string, string]) => {
    Object.defineProperty(element, names[0], { value: width, configurable: true });
    Object.defineProperty(element, names[1], { value: height, configurable: true });
  };

  it('takes the shape of its still once that has loaded, and a wide video on YouTube then becomes an ordinary video', () => {
    const { view, ratio, tallScreen } = shown('youtube', [video(null, null)]);
    expect([ratio, tallScreen]).toEqual([r(9 / 16), true]);
    const still = view.container.querySelector('img') as HTMLImageElement;
    sized(still, 1280, 720, ['naturalWidth', 'naturalHeight']);
    fireEvent.load(still);
    const after = facts(view.container);
    expect(after.ratio).toBeCloseTo(16 / 9, 2);
    expect(after.tallScreen).toBe(false);
    expect(view.container.querySelector('.sm-mock-who.is-under')).not.toBeNull();
  });

  it('takes the shape of the video itself when there is no still', () => {
    const { view, ratio, whole } = shown('facebook', [video(null, null, { preview: null })]);
    expect([ratio, whole]).toEqual([r(4 / 3), false]);
    const frame = view.container.querySelector('video') as HTMLVideoElement;
    sized(frame, 1080, 1080, ['videoWidth', 'videoHeight']);
    fireEvent.loadedMetadata(frame);
    expect([facts(view.container).ratio, facts(view.container).whole]).toEqual([1, true]);
  });

  it('prefers the size that was given, and does not carry a size it read to another file', () => {
    const { view } = shown('facebook', [video(1080, 1080)]);
    const still = view.container.querySelector('img') as HTMLImageElement;
    sized(still, 1920, 1080, ['naturalWidth', 'naturalHeight']);
    fireEvent.load(still);
    expect(facts(view.container).ratio).toBe(1);
    cleanup();

    const next = shown('facebook', [photo(null, null)], 'photo');
    const first = next.view.container.querySelector('img') as HTMLImageElement;
    sized(first, 1000, 2000, ['naturalWidth', 'naturalHeight']);
    fireEvent.load(first);
    expect(facts(next.view.container).ratio).toBe(0.8);
    next.view.rerender(<NetworkPreview network="facebook" name="Example Studio" text="The words" kind="photo" files={[photo(null, null, 'https://cdn.example/other.jpg')]} />);
    expect([facts(next.view.container).ratio, facts(next.view.container).whole]).toEqual([r(4 / 3), false]);
  });
});

const NOW = new Date(2026, 5, 10, 12, 0);
const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 390, width: 390, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });

async function composer(layout: 'phone' | 'wide', accounts = [] as ReturnType<typeof account>[]) {
  render(<SocialManager client={fakeClient({ accounts }) as never} now={() => NOW} locale="en-GB" layout={layout} storageKey={null} />);
  await act(async () => undefined);
  fireEvent.click(screen.getAllByRole('button', { name: 'New post' })[0] as HTMLElement);
  const words = await screen.findByPlaceholderText('Write something');
  await act(async () => undefined);
  const pane = words.closest('[role="dialog"]') as HTMLElement;
  const view = pane.querySelector('.sm-pane-view') as HTMLElement;
  const box = view.parentElement as HTMLElement;
  // jsdom lays nothing out, so the sizes are given: a form of 800 px in a box of 600, and the preview below it.
  box.style.overflowY = 'auto';
  Object.defineProperty(box, 'scrollHeight', { value: 1300 });
  Object.defineProperty(box, 'clientHeight', { value: 600 });
  box.getBoundingClientRect = () => rect(100, 700);
  box.scrollTo = vi.fn() as never;
  const place = (scrolled: number) => {
    box.scrollTop = scrolled;
    (box.firstElementChild as HTMLElement).getBoundingClientRect = () => rect(100 - scrolled, 900 - scrolled);
    view.getBoundingClientRect = () => rect(900 - scrolled, 1400 - scrolled);
  };
  place(0);
  await waitFor(() => expect(view.querySelector('.sm-mock, .sm-empty-view')).not.toBeNull());
  return { pane, header: pane.querySelector('header') as HTMLElement, view, box, place };
}

describe('finding the preview on a phone', () => {
  beforeEach(() => window.localStorage.clear());

  it('has an eye button of 44 px in the header, beside Save draft, named as the preview is', async () => {
    const { header, view } = await composer('phone');
    // A new post is a photo, and Instagram is the first network that takes one. With no photo yet the preview says what Instagram needs.
    const eye = within(header).getByRole('button', { name: 'Preview on Instagram' });
    expect(within(view).getByText('Instagram needs a picture or video.')).toBeTruthy();
    expect(eye.querySelector('svg')?.innerHTML).toBe(render(<Icon name="eye" />).container.querySelector('svg')?.innerHTML);
    const buttons = within(header).getAllByRole('button');
    expect(buttons.indexOf(eye) + 1).toBe(buttons.indexOf(within(header).getByRole('button', { name: 'Save draft' })));
    const sizes = RULES(phoneSheet).filter((rule) => eye.matches(rule.selector));
    expect(sizes.some((rule) => /(?:^|[;\s])height:\s*44px/.test(rule.body))).toBe(true);
    expect(sizes.some((rule) => /(?:^|[;\s])width:\s*44px/.test(rule.body))).toBe(true);
    // The place that holds it takes no room, so nothing in the header moves when it is empty.
    expect(RULES(composerSheet).find((rule) => (eye.parentElement as HTMLElement).matches(rule.selector))?.body).toMatch(/display:\s*contents/);
  });

  it('is not there on a wide screen, where the preview is beside the form', async () => {
    const { header } = await composer('wide');
    expect(within(header).queryByRole('button', { name: /^Preview on / })).toBeNull();
    expect(within(header).getByRole('button', { name: 'Save draft' })).toBeTruthy();
  });

  it('brings the preview into sight, and the top of the form back when pressed again', async () => {
    const { header, box, place } = await composer('phone');
    const eye = within(header).getByRole('button', { name: 'Preview on Instagram' });
    fireEvent.click(eye);
    // The preview is 500 px high and the box 600: it is scrolled until its end is at the end of the box.
    expect(box.scrollTo).toHaveBeenLastCalledWith({ top: 700, behavior: 'smooth' });
    place(700);
    fireEvent.click(eye);
    expect(box.scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'smooth' });
    place(0);
    fireEvent.click(eye);
    expect(box.scrollTo).toHaveBeenLastCalledWith({ top: 700, behavior: 'smooth' });
    expect(box.scrollTo).toHaveBeenCalledTimes(3);
  });

  it('moves at once for a person who asked for less motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: /reduce/.test(query), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { header, box } = await composer('phone');
    fireEvent.click(within(header).getByRole('button', { name: 'Preview on Instagram' }));
    expect(box.scrollTo).toHaveBeenLastCalledWith({ top: 700, behavior: 'auto' });
  });

  it('works the same with an account chosen, and follows the network that is looked at', async () => {
    const { pane, header, box } = await composer('phone', [account('ig', 'instagram')]);
    const row = within(pane).getByRole('group', { name: 'Post to' });
    // The only account is chosen from the start.
    expect(within(row).getByRole('button', { name: 'Example Studio on Instagram' }).getAttribute('aria-pressed')).toBe('true');
    const eye = await within(header).findByRole('button', { name: 'Preview on Instagram' });
    fireEvent.click(eye);
    expect(box.scrollTo).toHaveBeenLastCalledWith({ top: 700, behavior: 'smooth' });
    fireEvent.click(within(row).getByRole('button', { name: 'Preview on TikTok. Not connected' }));
    expect(within(header).getAllByRole('button', { name: /^Preview on / }).map((button) => button.getAttribute('aria-label'))).toEqual(['Preview on TikTok']);
  });
});
