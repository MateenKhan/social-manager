import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IconName } from '../../src/ui/icons';
import { Icon } from '../../src/ui/kit';
import { NetworkPreview } from '../../src/ui/NetworkPreview';
import { SocialManager } from '../../src/ui/SocialManager';
import { fakeClient, picture, post, target } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);
const at = (days: number, hour: number) => new Date(2026, 5, 10 + days, hour).toISOString();

Element.prototype.scrollIntoView = () => undefined;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** What an icon is drawn with, to tell one from another. */
function drawing(name: IconName): string {
  const view = render(<Icon name={name} />);
  const shapes = view.container.querySelector('svg')?.innerHTML ?? '';
  view.unmount();
  return shapes;
}

const film = picture('film-1', { kind: 'video', mime: 'video/mp4', name: 'film.mp4', preview: null, source: 'https://cdn.example/film-1.mp4', seconds: 12 });
const paper = picture('paper-1', { kind: 'document', mime: 'application/pdf', name: 'prices.pdf', preview: null, pages: 3 });
const POSTS = [
  post('1', at(0, 14), { text: 'The film', files: [film], targets: [target('yt')] }),
  post('2', at(0, 15), { text: 'The price list', files: [paper], targets: [target('li')] }),
  post('3', at(0, 16), { text: 'Only words', files: [], targets: [target('li')] }),
];

async function manager(view: 'plan' | 'posts') {
  render(<SocialManager client={fakeClient({ posts: POSTS }) as never} now={() => NOW} locale="en-GB" layout="wide" storageKey={null} navigate={vi.fn()} view={view} />);
  await screen.findByRole('navigation');
  await act(async () => undefined);
}

const iconsIn = (element: Element | null | undefined) => [...(element?.querySelectorAll('svg') ?? [])].map((icon) => icon.innerHTML);

describe('a post whose file has no picture to show', () => {
  it('gets the icon of its film or document in the list of posts, and the T only for plain words', async () => {
    await manager('posts');
    const tile = async (name: string) => (await screen.findByRole('button', { name })).closest('tr')?.querySelector('.sm-cell-text');
    expect(iconsIn(await tile('The film'))).toEqual([drawing('video')]);
    expect(iconsIn(await tile('The price list'))).toEqual([drawing('doc')]);
    expect(iconsIn(await tile('Only words'))).toEqual([drawing('text')]);
  });

  it('gets that icon before its words on the board, and plain words get none', async () => {
    await manager('plan');
    const label = async (name: RegExp) => (await screen.findByRole('button', { name })).querySelector('.sm-post-label');
    expect(iconsIn(await label(/The film/))).toEqual([drawing('video')]);
    expect(iconsIn(await label(/The price list/))).toEqual([drawing('doc')]);
    expect(iconsIn(await label(/Only words/))).toEqual([]);
  });
});

describe('a film that came without a still', () => {
  const shown = (file: typeof film) => render(<NetworkPreview network="youtube" name="Example Studio" text="The film" kind="video" files={[file]} />);

  it('draws its first frame from the film itself, and can still be played', () => {
    const view = shown(film);
    const frame = view.container.querySelector('video');
    expect(frame?.getAttribute('src')).toBe('https://cdn.example/film-1.mp4#t=0.1');
    expect(frame?.getAttribute('preload')).toBe('metadata');
    expect(frame?.autoplay).toBe(false);
    expect(within(view.container).getByRole('button', { name: 'Play' })).toBeTruthy();
  });

  it('shows a film mark, and nothing to press, when the film is no longer kept', () => {
    const view = shown(film);
    fireEvent.error(view.container.querySelector('video') as HTMLVideoElement);
    expect(view.container.querySelector('video')).toBeNull();
    expect(iconsIn(view.container.querySelector('.sm-film-blank'))).toEqual([drawing('video')]);
    expect(within(view.container).queryByRole('button', { name: 'Play' })).toBeNull();
  });

  it('shows the film mark at once when there is no film to load either', () => {
    const view = shown({ ...film, source: null });
    expect(view.container.querySelector('video')).toBeNull();
    expect(iconsIn(view.container.querySelector('.sm-film-blank'))).toEqual([drawing('video')]);
  });
});
