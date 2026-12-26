import { describe, expect, it } from 'vitest';
import { fileProblem, MAX_BYTES, mediaKindOf, mimeOf, roomFor, sizeWords } from '../../src/logic/files';
import { compactNumber, dayWord, durationWords, initialsOf, safePicture, safeUrl } from '../../src/logic/format';
import { layOut, layOutFolded } from '../../src/logic/lanes';
import { counterFor, lengthFor, NETWORK_ORDER, NETWORKS, postWordFor, rulesFor } from '../../src/logic/networks';
import { defaultStrings } from '../../src/strings';

describe('network rules and counters', () => {
  it('knows nine networks and gives an unknown one cautious defaults', () => {
    expect(NETWORK_ORDER).toHaveLength(9);
    expect(NETWORK_ORDER.every((id) => NETWORKS[id].id === id)).toBe(true);
    expect(rulesFor('mastodon')).toMatchObject({ name: 'mastodon', textMax: 3000, repeats: true });
  });

  it('counts a link as 23 and wide characters as 2 on X, and plain characters elsewhere', () => {
    const text = 'Look: https://example.com/a/very/long/address/that/goes/on';
    expect(lengthFor('weighted', text)).toBe(6 + 23);
    expect(lengthFor('characters', text)).toBe(text.length);
    expect(lengthFor('weighted', '日本')).toBe(4);
    expect(lengthFor('weighted', 'ok 👍')).toBe(5);
    expect(lengthFor('characters', '👍')).toBe(1);
  });

  it('counts down against the tightest of the chosen networks', () => {
    const text = 'x'.repeat(300);
    expect(counterFor(['instagram', 'x', 'linkedin'], text)).toMatchObject({ limit: 280, left: -20, network: 'x' });
    expect(counterFor(['instagram', 'threads'], text)).toMatchObject({ limit: 500, left: 200, network: 'threads' });
    expect(counterFor([], 'abc')).toMatchObject({ limit: 2200, left: 2197, network: null });
  });

  it('names a post the way each network does', () => {
    expect(postWordFor('youtube', 'video', 40)).toBe('short');
    expect(postWordFor('youtube', 'video', 600)).toBe('video');
    expect(postWordFor('instagram', 'video')).toBe('reel');
    expect(postWordFor('pinterest', 'photo')).toBe('pin');
    expect(postWordFor('threads', 'text')).toBe('thread');
    expect(postWordFor('linkedin', 'document')).toBe('document');
    expect(postWordFor('facebook', 'photo')).toBe('post');
  });

  it('lets only X refuse a repeat', () => {
    expect(NETWORK_ORDER.filter((id) => !NETWORKS[id].repeats)).toEqual(['x']);
  });
});

describe('lanes for posts close in time', () => {
  const lanes = (minutes: number[]) => layOut(minutes, (minute) => minute).map((laid) => `${laid.item}:${laid.lane}/${laid.of}`);

  it('gives a lone post the whole width', () => {
    expect(lanes([540, 900])).toEqual(['540:0/1', '900:0/1']);
  });

  it('puts posts closer than two hours side by side, and splits the group evenly', () => {
    expect(lanes([540, 600])).toEqual(['540:0/2', '600:1/2']);
    expect(lanes([540, 600, 630])).toEqual(['540:0/3', '600:1/3', '630:2/3']);
  });

  it('reuses a lane once the post in it is two hours back, inside one chain', () => {
    expect(lanes([540, 600, 660])).toEqual(['540:0/2', '600:1/2', '660:0/2']);
  });

  it('keeps the order it was given for posts at the same minute, and returns one entry per post', () => {
    const laid = layOut(['b', 'a'], () => 600);
    expect(laid.map((entry) => `${entry.item}${entry.lane}`)).toEqual(['b0', 'a1']);
    expect(layOut([], () => 0)).toEqual([]);
  });
});

describe('lanes with no more than two side by side', () => {
  const told = (minutes: number[], keep: (minute: number) => boolean = () => false) => {
    const { laid, folded } = layOutFolded(minutes, (minute) => minute, keep);
    return { cards: laid.map((entry) => `${entry.item}:${entry.lane}/${entry.of}${entry.tight ? '+' : ''}`), folded: folded.map((mark) => `${mark.minute}:${mark.items.join(',')}`) };
  };

  it('leaves one or two posts as they were', () => {
    expect(told([540, 900])).toEqual({ cards: ['540:0/1', '900:0/1'], folded: [] });
    expect(told([540, 600])).toEqual({ cards: ['540:0/2', '600:1/2'], folded: [] });
    expect(told([540, 600, 660])).toEqual({ cards: ['540:0/2', '600:1/2', '660:0/2'], folded: [] });
  });

  it('shows two of six posts within two hours and folds the other four into one mark, at the time of the first of them', () => {
    expect(told([540, 550, 560, 570, 580, 590])).toEqual({ cards: ['540:0/2+', '550:1/2+'], folded: ['560:560,570,580,590'] });
  });

  it('makes a new mark for posts folded two hours on in a long run, and gives a freed lane to a post again', () => {
    expect(told([540, 570, 600, 630, 660, 690, 720, 750])).toEqual({ cards: ['540:0/2+', '570:1/2+', '660:0/2+', '690:1/2+'], folded: ['600:600,630', '720:720,750'] });
  });

  it('does not let a crowd in the morning narrow the posts of the afternoon', () => {
    expect(told([540, 541, 542, 900])).toEqual({ cards: ['540:0/2+', '541:1/2+', '900:0/1'], folded: ['542:542'] });
  });

  it('never folds the post that is being moved, whatever its time', () => {
    expect(told([540, 550, 560, 570, 580, 590], (minute) => minute === 590)).toEqual({ cards: ['540:1/2+', '590:0/2+'], folded: ['550:550,560,570,580'] });
  });

  it('loses no post and shows none twice', () => {
    const minutes = Array.from({ length: 40 }, (_, index) => 480 + ((index * 37) % 600));
    const { laid, folded } = layOutFolded(minutes, (minute) => minute);
    expect([...laid.map((entry) => entry.item), ...folded.flatMap((mark) => mark.items)].sort((a, b) => a - b)).toEqual([...minutes].sort((a, b) => a - b));
    expect(Math.max(...laid.map((entry) => entry.lane))).toBe(1);
  });
});

describe('files, numbers and addresses', () => {
  it('tells the kind of a file from its type, or from its name when the type is empty', () => {
    expect(mediaKindOf(mimeOf('a.JPG', ''))).toBe('image');
    expect(mediaKindOf(mimeOf('film.mov', ''))).toBe('video');
    expect(mediaKindOf(mimeOf('plan.pdf', 'application/pdf'))).toBe('document');
    expect(mediaKindOf(mimeOf('notes.txt', 'text/plain'))).toBeNull();
  });

  it('says why a file cannot be used', () => {
    expect(fileProblem('a.jpg', 'image/jpeg', 1000)).toBeNull();
    expect(fileProblem('a.webm', 'video/webm', 1000)).toBe('webm');
    expect(fileProblem('a.exe', 'application/x-msdownload', 1000)).toBe('unknown_type');
    expect(fileProblem('a.jpg', 'image/jpeg', 0)).toBe('empty');
    expect(fileProblem('a.jpg', 'image/jpeg', MAX_BYTES.image + 1)).toBe('too_big');
  });

  it('holds many pictures, one video, one document and no file for text', () => {
    expect([roomFor('photo', 10), roomFor('photo', 0), roomFor('video', 10), roomFor('document', 10), roomFor('text', 10)]).toEqual([10, 1, 1, 1, 0]);
    expect(sizeWords(18_000)).toBe('18 KB');
    expect(sizeWords(2_500_000)).toBe('2.4 MB');
  });

  it('shortens big numbers and names near days', () => {
    expect([compactNumber(9999, 'en-GB'), compactNumber(12500), compactNumber(14000), compactNumber(1_200_000)]).toEqual(['9,999', '12.5k', '14k', '1.2m']);
    const now = new Date(2026, 5, 10, 23, 50);
    expect(dayWord(new Date(2026, 5, 11, 0, 5), now, defaultStrings)).toBe('Tomorrow');
    expect(dayWord(new Date(2026, 5, 10, 0, 5), now, defaultStrings)).toBe('Today');
    expect(dayWord(new Date(2026, 5, 9, 12, 0), now, defaultStrings)).toBe('Yesterday');
    expect(dayWord(new Date(2026, 5, 17, 12, 0), now, defaultStrings, 'en-GB')).toBe('Wed 17 Jun');
    expect([durationWords(42), durationWords(125), durationWords(3725)]).toEqual(['0:42', '2:05', '1:02:05']);
  });

  it('lets only https addresses through, and pictures made in the browser', () => {
    expect(safeUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeUrl('http://example.com/a')).toBeNull();
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,<script>1</script>')).toBeNull();
    expect(safeUrl('//example.com/a')).toBeNull();
    expect(safePicture('blob:https://example.com/1')).toBe('blob:https://example.com/1');
    expect(safePicture('data:image/svg+xml,<svg onload=1>')).toBeNull();
    expect(safePicture('m/door.webp')).toBe(new URL('m/door.webp', location.href).href);
    expect(safePicture('http://other.example/door.webp')).toBeNull();
    expect(safePicture('javascript:alert(1)')).toBeNull();
    expect([initialsOf('Example Studio'), initialsOf('example'), initialsOf('')]).toEqual(['ES', 'E', '']);
  });
});
