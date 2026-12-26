import type { KnownNetwork, NetworkId } from '../client/types';

export type PostKind = 'photo' | 'video' | 'document' | 'text';
export type TitleUse = 'needed' | 'used' | 'unused';
/** How a network counts the length of a text. */
export type Counting = 'characters' | 'weighted';

export interface NetworkRules {
  id: NetworkId;
  name: string;
  /** The longest text the network takes. */
  textMax: number;
  counting: Counting;
  title: TitleUse;
  titleMax: number;
  /** The kinds of post the network takes. */
  kinds: readonly PostKind[];
  /** The most pictures in one post. */
  pictures: number;
  /** False where the network forbids the same post twice, so a repeat goes out there once. */
  repeats: boolean;
  /** Which choices the composer asks for. */
  asks: readonly ('privacy' | 'madeForKids' | 'board' | 'audience' | 'interactions' | 'disclosure')[];
  /** How the page of an account is laid out. */
  wall: 'squares' | 'tall' | 'films' | 'pins' | 'feed';
}

const ALL_KINDS: readonly PostKind[] = ['photo', 'video', 'text'];

export const NETWORKS: Readonly<Record<KnownNetwork, NetworkRules>> = {
  youtube: { id: 'youtube', name: 'YouTube', textMax: 5000, counting: 'characters', title: 'needed', titleMax: 100, kinds: ['video'], pictures: 0, repeats: true, asks: ['privacy', 'madeForKids'], wall: 'films' },
  instagram: { id: 'instagram', name: 'Instagram', textMax: 2200, counting: 'characters', title: 'unused', titleMax: 0, kinds: ['photo', 'video'], pictures: 10, repeats: true, asks: [], wall: 'squares' },
  facebook: { id: 'facebook', name: 'Facebook Page', textMax: 63206, counting: 'characters', title: 'unused', titleMax: 0, kinds: ALL_KINDS, pictures: 10, repeats: true, asks: [], wall: 'feed' },
  tiktok: { id: 'tiktok', name: 'TikTok', textMax: 2200, counting: 'characters', title: 'unused', titleMax: 0, kinds: ['photo', 'video'], pictures: 35, repeats: true, asks: ['audience', 'interactions', 'disclosure'], wall: 'tall' },
  threads: { id: 'threads', name: 'Threads', textMax: 500, counting: 'characters', title: 'unused', titleMax: 0, kinds: ALL_KINDS, pictures: 20, repeats: true, asks: [], wall: 'feed' },
  x: { id: 'x', name: 'X', textMax: 280, counting: 'weighted', title: 'unused', titleMax: 0, kinds: ALL_KINDS, pictures: 4, repeats: false, asks: [], wall: 'feed' },
  linkedin: { id: 'linkedin', name: 'LinkedIn', textMax: 3000, counting: 'characters', title: 'used', titleMax: 150, kinds: ['photo', 'video', 'document', 'text'], pictures: 20, repeats: true, asks: [], wall: 'feed' },
  linkedin_page: { id: 'linkedin_page', name: 'LinkedIn Page', textMax: 3000, counting: 'characters', title: 'used', titleMax: 150, kinds: ['photo', 'video', 'document', 'text'], pictures: 20, repeats: true, asks: [], wall: 'feed' },
  pinterest: { id: 'pinterest', name: 'Pinterest', textMax: 800, counting: 'characters', title: 'used', titleMax: 100, kinds: ['photo', 'video'], pictures: 1, repeats: true, asks: ['board'], wall: 'pins' },
};

export const NETWORK_ORDER: readonly KnownNetwork[] = ['youtube', 'instagram', 'facebook', 'tiktok', 'threads', 'x', 'linkedin', 'linkedin_page', 'pinterest'];

/** True when an account of this network can be connected now: the host offers it and has finished setting it up. */
export const canConnect = (network: { open: boolean; ready?: boolean }): boolean => network.open && network.ready !== false;

export const isKnownNetwork = (id: string): id is KnownNetwork => Object.prototype.hasOwnProperty.call(NETWORKS, id);

/** The rules of a network. An id the package does not know gets cautious defaults and its id as the name. */
export function rulesFor(id: NetworkId): NetworkRules {
  if (isKnownNetwork(id)) return NETWORKS[id];
  return { id, name: id, textMax: 3000, counting: 'characters', title: 'unused', titleMax: 0, kinds: ALL_KINDS, pictures: 10, repeats: true, asks: [], wall: 'feed' };
}

const URL_PATTERN = /https?:\/\/[^\s]+/g;
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;

/**
 * The length of a text as a network counts it. Most count what a person
 * sees as one character. X counts every link as 23 and wide characters and
 * emoji as 2.
 */
export function lengthFor(counting: Counting, text: string): number {
  const normal = text.normalize('NFC');
  if (counting === 'characters') return [...normal].length;
  let total = 0;
  const rest = normal.replace(URL_PATTERN, () => {
    total += 23;
    return '';
  });
  for (const character of rest) total += WIDE.test(character) ? 2 : 1;
  return total;
}

export interface Counter {
  /** The tightest limit among the chosen networks. */
  limit: number;
  used: number;
  left: number;
  /** The network that sets the limit. */
  network: NetworkId | null;
}

/** What is left before the first of the chosen networks cuts the text. */
export function counterFor(networks: readonly NetworkId[], text: string): Counter {
  let tightest: Counter | null = null;
  for (const id of networks) {
    const rules = rulesFor(id);
    const used = lengthFor(rules.counting, text);
    const left = rules.textMax - used;
    if (!tightest || left < tightest.left) tightest = { limit: rules.textMax, used, left, network: id };
  }
  return tightest ?? { limit: 2200, used: lengthFor('characters', text), left: 2200 - lengthFor('characters', text), network: null };
}

/** The kind of post each network makes of a draft, in the network's own word. */
export type PostWord = 'post' | 'reel' | 'short' | 'video' | 'pin' | 'thread' | 'document';

export function postWordFor(network: NetworkId, kind: PostKind, seconds: number | null = null): PostWord {
  if (network === 'pinterest') return 'pin';
  if (network === 'threads') return 'thread';
  if (kind === 'document') return 'document';
  if (kind !== 'video') return 'post';
  if (network === 'youtube') return seconds !== null && seconds > 180 ? 'video' : 'short';
  if (network === 'instagram' || network === 'facebook') return 'reel';
  return 'video';
}
