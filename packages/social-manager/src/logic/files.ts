import type { MediaKind } from '../client/types';
import type { PostKind } from './networks';

export const MB = 1024 * 1024;

/** The largest file of each kind the composer takes before asking the host. A host's server may allow less. */
export const MAX_BYTES: Readonly<Record<MediaKind, number>> = { image: 30 * MB, video: 1024 * MB, document: 100 * MB };

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_TYPES = ['video/mp4', 'video/quicktime'];
const DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
];
const BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  pdf: 'application/pdf',
  doc: DOCUMENT_TYPES[1] ?? '',
  docx: DOCUMENT_TYPES[2] ?? '',
  ppt: DOCUMENT_TYPES[3] ?? '',
  pptx: DOCUMENT_TYPES[4] ?? '',
};

/** What the file field of each kind of post offers. */
export const ACCEPT: Readonly<Record<Exclude<PostKind, 'text'>, string>> = {
  photo: IMAGE_TYPES.join(','),
  video: VIDEO_TYPES.join(','),
  document: `${DOCUMENT_TYPES.join(',')},.pdf,.doc,.docx,.ppt,.pptx`,
};

/** Browsers leave the type empty for some files, so the ending of the name decides then. */
export function mimeOf(name: string, type: string): string {
  if (type) return type.toLowerCase();
  const ending = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  return BY_EXTENSION[ending] ?? '';
}

export function mediaKindOf(mime: string): MediaKind | null {
  if (IMAGE_TYPES.includes(mime)) return 'image';
  if (VIDEO_TYPES.includes(mime)) return 'video';
  if (DOCUMENT_TYPES.includes(mime)) return 'document';
  return null;
}

export const postKindOf = (kind: MediaKind): Exclude<PostKind, 'text'> => (kind === 'image' ? 'photo' : kind);
export const mediaKindFor = (kind: Exclude<PostKind, 'text'>): MediaKind => (kind === 'photo' ? 'image' : kind);

export type FileProblem = 'unknown_type' | 'too_big' | 'empty' | 'webm';

/** Why a chosen file cannot be used, or null when it can. */
export function fileProblem(name: string, type: string, size: number): FileProblem | null {
  const mime = mimeOf(name, type);
  if (mime === 'video/webm') return 'webm';
  const kind = mediaKindOf(mime);
  if (!kind) return 'unknown_type';
  if (size <= 0) return 'empty';
  return size > MAX_BYTES[kind] ? 'too_big' : null;
}

/**
 * How many files a post of one kind holds: many pictures, one video or one
 * document. Adding a video to a photo post replaces the pictures.
 */
export function roomFor(kind: PostKind, most: number): number {
  if (kind === 'text') return 0;
  return kind === 'photo' ? Math.max(1, most) : 1;
}

export function sizeWords(bytes: number): string {
  if (bytes >= MB) return `${(bytes / MB).toFixed(bytes >= 10 * MB ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
