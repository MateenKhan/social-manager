/// <reference types="vite/client" />
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import base from '../../src/styles/base.css?raw';
import { Avatar, Icon, Picture } from '../../src/ui/kit';
import { SocialManager } from '../../src/ui/SocialManager';
import { fakeClient, picture, post, target } from '../fake';

const NOW = new Date(2026, 5, 10, 12, 0);
const at = (days: number, hour: number) => new Date(2026, 5, 10 + days, hour).toISOString();

Element.prototype.scrollIntoView = () => undefined;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function photoIcon(): string {
  const view = render(<Icon name="photo" />);
  const shapes = view.container.querySelector('svg')?.innerHTML ?? '';
  view.unmount();
  return shapes;
}

const fail = (image: Element | null) => act(async () => void fireEvent.error(image as Element));

describe('a picture whose file is gone', () => {
  it('draws no picture element, only a calm box with the photo icon, and keeps its name, class and style', async () => {
    const told = vi.fn();
    const view = render(<Picture src="https://cdn.example/gone.jpg" alt="The kitchen" className="mine" style={{ height: 40 }} onError={told} />);
    expect(view.container.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example/gone.jpg');
    await fail(view.container.querySelector('img'));
    expect(told).toHaveBeenCalledTimes(1);
    expect(view.container.querySelector('img')).toBeNull();
    const box = view.container.querySelector('.sm-pic') as HTMLElement;
    expect(box.className.split(' ').sort()).toEqual(['is-missing', 'mine', 'sm-pic']);
    expect(box.style.height).toBe('40px');
    expect(screen.getByRole('img', { name: 'The kitchen' })).toBe(box);
    expect([...box.querySelectorAll('svg')].map((icon) => icon.innerHTML)).toEqual([photoIcon()]);
  });

  it('draws the same box where there is no address at all', () => {
    const view = render(<Picture src={null} />);
    const box = view.container.querySelector('.sm-pic.is-missing') as HTMLElement;
    expect(view.container.querySelector('img')).toBeNull();
    expect(box.getAttribute('role')).toBeNull();
    expect(box.querySelectorAll('svg')).toHaveLength(1);
  });

  it('tries a new address again after a failure', async () => {
    const view = render(<Picture src="https://cdn.example/gone.jpg" />);
    await fail(view.container.querySelector('img'));
    expect(view.container.querySelector('img')).toBeNull();
    view.rerender(<Picture src="https://cdn.example/new.jpg" />);
    expect(view.container.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example/new.jpg');
    expect(view.container.querySelector('.is-missing')).toBeNull();
    expect(view.container.querySelector('svg')).toBeNull();
  });

  it('is coloured by the sheet: the hold colour, the icon soft and in the middle, with no shimmer', () => {
    const rule = /\.sm-pic\.is-missing\s*\{([^}]*)\}/.exec(base)?.[1] ?? '';
    expect(rule).toMatch(/background:\s*var\(--sm-hold\)/);
    expect(rule).toMatch(/color:\s*var\(--sm-soft\)/);
    expect(rule).toMatch(/place-items:\s*center/);
    expect(rule).toMatch(/animation:\s*none/);
  });

  for (const layout of ['wide', 'phone'] as const) {
    it(`shows the box in the list of posts and on the plan, the size of the picture, on a ${layout} screen`, async () => {
      const posts = [post('1', at(0, 15), { text: 'The kitchen', files: [picture('p1')], targets: [target('li')] })];
      for (const view of ['posts', 'plan'] as const) {
        const drawn = render(<SocialManager client={fakeClient({ posts }) as never} now={() => NOW} locale="en-GB" layout={layout} storageKey={null} navigate={vi.fn()} view={view} />);
        await screen.findAllByRole('navigation');
        await act(async () => undefined);
        await act(async () => undefined);
        const sized = view === 'posts' ? '.sm-cell > .sm-pic' : layout === 'phone' ? '.sm-daycard .sm-pic' : '.sm-post .sm-pic';
        const image = drawn.container.querySelector(`img${sized.replace(/.*\s/, '')}`);
        expect(image?.matches(sized)).toBe(true);
        await fail(image);
        const box = drawn.container.querySelector(sized) as HTMLElement;
        expect(box.tagName).toBe('SPAN');
        expect(box.classList.contains('is-missing')).toBe(true);
        expect(box.querySelectorAll('svg')).toHaveLength(1);
        expect(drawn.container.querySelector(`img${sized.replace(/.*\s/, '')}`)).toBeNull();
        // The words of the post stay beside or over the box.
        expect(drawn.container.textContent).toContain('The kitchen');
        drawn.unmount();
      }
    });
  }
});

describe('the face of an account whose picture is gone', () => {
  it('keeps its initials, not a photo icon, and tries a new picture again', async () => {
    const view = render(<Avatar name="Example Studio" picture="https://cdn.example/face.jpg" network="linkedin" />);
    const face = view.container.querySelector('.sm-avatar-face') as HTMLElement;
    expect(face.textContent).toBe('');
    await fail(face.querySelector('img'));
    expect(face.querySelector('img')).toBeNull();
    expect(face.querySelector('svg')).toBeNull();
    expect(face.querySelector('.sm-pic')).toBeNull();
    expect(face.textContent).toBe('ES');
    view.rerender(<Avatar name="Example Studio" picture="https://cdn.example/face-2.jpg" network="linkedin" />);
    expect(face.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example/face-2.jpg');
    expect(face.textContent).toBe('');
  });
});
