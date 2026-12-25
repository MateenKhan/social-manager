import type { MediaKind } from '../client/types';

export interface Measured {
  width: number | null;
  height: number | null;
  seconds: number | null;
  pages: number | null;
  /** An address made in the browser that shows the file, or null. The caller frees it with URL.revokeObjectURL. */
  preview: string | null;
  /** For a video, an address that plays it from memory. */
  source: string | null;
}

/**
 * The part of pdf.js the composer uses. A host that wants page counts and a
 * first-page picture for PDF files passes `() => import('pdfjs-dist')` and
 * sets the worker address itself, as pdf.js asks.
 */
export interface PdfLibrary {
  getDocument(source: { data: ArrayBuffer }): { promise: Promise<PdfDocument>; destroy?: () => unknown };
}
interface PdfDocument {
  numPages: number;
  getPage(page: number): Promise<PdfPage>;
  destroy?: () => unknown;
}
interface PdfPage {
  getViewport(options: { scale: number }): { width: number; height: number };
  render(options: { canvasContext: CanvasRenderingContext2D; viewport: unknown; canvas?: HTMLCanvasElement }): { promise: Promise<unknown> };
}
export type PdfLoader = () => Promise<PdfLibrary>;

const NOTHING: Measured = { width: null, height: null, seconds: null, pages: null, preview: null, source: null };
const WAIT_MS = 10_000;

const within = <T>(work: Promise<T>, fallback: T): Promise<T> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), WAIT_MS);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });

function measureImage(file: Blob): Promise<Measured> {
  const preview = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ ...NOTHING, width: image.naturalWidth, height: image.naturalHeight, preview });
    image.onerror = () => resolve({ ...NOTHING, preview });
    image.src = preview;
  });
}

function canvasPicture(canvas: HTMLCanvasElement): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null), 'image/jpeg', 0.8);
    } catch {
      resolve(null);
    }
  });
}

function measureVideo(file: Blob): Promise<Measured> {
  const source = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const sizes = () => ({ width: video.videoWidth || null, height: video.videoHeight || null, seconds: Number.isFinite(video.duration) ? Math.round(video.duration * 10) / 10 : null });
    video.onerror = () => resolve({ ...NOTHING, source });
    // The still is taken a little way in, as the first frame of many films is black.
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(0.5, (video.duration || 1) / 4);
    };
    video.onseeked = () => {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 720 / Math.max(1, video.videoWidth));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) return resolve({ ...NOTHING, ...sizes(), source });
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      void canvasPicture(canvas).then((preview) => resolve({ ...NOTHING, ...sizes(), preview, source }));
    };
    video.src = source;
  });
}

async function measurePdf(file: Blob, load: PdfLoader): Promise<Measured> {
  const library = await load();
  const task = library.getDocument({ data: await file.arrayBuffer() });
  const pdf = await task.promise;
  try {
    const page = await pdf.getPage(1);
    const first = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2, 720 / Math.max(1, first.width)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) return { ...NOTHING, pages: pdf.numPages };
    await page.render({ canvasContext: context, viewport, canvas }).promise;
    return { ...NOTHING, pages: pdf.numPages, width: canvas.width, height: canvas.height, preview: await canvasPicture(canvas) };
  } finally {
    void pdf.destroy?.();
  }
}

/** Reads what can be known about a chosen file without sending it anywhere. Never rejects, never waits past ten seconds. */
export function measureFile(file: Blob, kind: MediaKind, mime: string, pdf?: PdfLoader): Promise<Measured> {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return Promise.resolve(NOTHING);
  try {
    if (kind === 'image') return within(measureImage(file), NOTHING);
    if (kind === 'video') return within(measureVideo(file), NOTHING);
    if (mime === 'application/pdf' && pdf) return within(measurePdf(file, pdf), NOTHING);
  } catch {
    // A browser that cannot show the file still uploads it.
  }
  return Promise.resolve(NOTHING);
}

export function freeAddress(address: string | null): void {
  if (address?.startsWith('blob:')) URL.revokeObjectURL(address);
}
