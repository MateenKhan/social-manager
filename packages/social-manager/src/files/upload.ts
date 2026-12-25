import { ClientError, type UploadControl } from '../client/types';

/**
 * Sends the bytes of a file straight to where the host said, with PUT. The
 * address must be https, or on the page's own site.
 */
export function putBytes(url: string, bytes: Blob, mime: string, control: UploadControl): Promise<void> {
  return new Promise((resolve, reject) => {
    let target: URL;
    try {
      target = new URL(url, window.location.href);
    } catch {
      reject(new ClientError('failed', 'The upload address is not valid.'));
      return;
    }
    if (target.protocol !== 'https:' && target.origin !== window.location.origin) {
      reject(new ClientError('failed', 'The upload address is not an https address.'));
      return;
    }
    if (control.signal.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'));
      return;
    }
    const request = new XMLHttpRequest();
    const stop = () => request.abort();
    const end = (finish: () => void) => {
      control.signal.removeEventListener('abort', stop);
      finish();
    };
    request.open('PUT', target.href);
    if (mime) request.setRequestHeader('Content-Type', mime);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) control.onProgress(event.loaded / event.total);
    };
    request.onload = () =>
      end(() => (request.status >= 200 && request.status < 300 ? resolve() : reject(new ClientError('failed', 'The file store refused the file.', { status: request.status }))));
    request.onerror = () => end(() => reject(new ClientError(navigator.onLine === false ? 'offline' : 'failed', 'The file could not be sent.')));
    request.onabort = () => end(() => reject(new DOMException('Upload cancelled', 'AbortError')));
    control.signal.addEventListener('abort', stop, { once: true });
    request.send(bytes);
  });
}

export const isAbort = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError';
