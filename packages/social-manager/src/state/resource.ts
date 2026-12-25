import { ClientError } from '../client/types';

/**
 * How far a piece of data has come. `slow` is still loading, past the point
 * where a person starts to wonder. `failed` and `offline` both offer a retry;
 * an offline one also retries by itself when the connection returns.
 */
export type LoadState = 'idle' | 'loading' | 'slow' | 'ready' | 'failed' | 'offline';

export interface Resource<T> {
  state: LoadState;
  data: T;
  /** True once data has arrived at least once, so a reload can keep showing it. */
  loaded: boolean;
}

export const SLOW_AFTER_MS = 4000;
export const GIVE_UP_AFTER_MS = 10_000;

export const idle = <T>(data: T): Resource<T> => ({ state: 'idle', data, loaded: false });

export const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

export const isWaiting = (resource: Pick<Resource<unknown>, 'state' | 'loaded'>): boolean => !resource.loaded && (resource.state === 'idle' || resource.state === 'loading' || resource.state === 'slow');

/** Rejects after `ms`, so that nothing on screen waits longer than that. */
export function withDeadline<T>(work: Promise<T>, ms = GIVE_UP_AFTER_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ClientError('timeout', 'The server took too long to answer.')), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

export function failureOf(error: unknown): 'failed' | 'offline' {
  if (error instanceof ClientError && error.kind === 'offline') return 'offline';
  return isOffline() ? 'offline' : 'failed';
}

/** How long to wait before the second and the third try of a read. */
export const RETRY_WAITS_MS: readonly number[] = [600, 1800];

const isAbort = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError';

/** A refusal or a limit will be the same next time, and without a connection there is nothing to ask. */
function worthAnotherTry(error: unknown): boolean {
  if (isAbort(error) || isOffline()) return false;
  return !(error instanceof ClientError) || error.kind === 'failed';
}

/**
 * Asks again, twice at most, when a read fails for a reason that may pass.
 * Only reads go through here: asking twice changes nothing on the server.
 * A write is never repeated by this package on its own.
 */
export async function readWithRetries<T>(run: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run(signal);
    } catch (error) {
      const wait = RETRY_WAITS_MS[attempt];
      if (wait === undefined || signal.aborted || !worthAnotherTry(error)) throw error;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, wait);
        signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
      });
      if (signal.aborted) throw error;
    }
  }
}

export type LoadResult<T> = { data: T } | { failure: 'failed' | 'offline'; error: unknown };

/**
 * Runs one load. `onState` hears "loading" at once, "slow" after four
 * seconds, and the load is given up after ten, tries included. The returned
 * function stops it, for example when the screen goes away.
 */
export function runLoad<T>(
  run: (signal: AbortSignal) => Promise<T>,
  onState: (state: 'loading' | 'slow') => void,
  onDone: (result: LoadResult<T>) => void,
): () => void {
  const control = new AbortController();
  let over = false;
  onState('loading');
  const slow = setTimeout(() => !over && onState('slow'), SLOW_AFTER_MS);
  const finish = (result: LoadResult<T>) => {
    if (over) return;
    over = true;
    clearTimeout(slow);
    onDone(result);
  };
  if (isOffline()) {
    finish({ failure: 'offline', error: new ClientError('offline', 'There is no connection.') });
    return () => undefined;
  }
  withDeadline(readWithRetries(run, control.signal)).then(
    (data) => finish({ data }),
    (error: unknown) => {
      control.abort();
      finish({ failure: failureOf(error), error });
    },
  );
  return () => {
    over = true;
    clearTimeout(slow);
    control.abort();
  };
}
