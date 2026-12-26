import { type CSSProperties, type ReactElement, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { SocialClient } from '../client/types';
import type { PdfLoader } from '../files/measure';
import { AT_START, type ErrorContext, ManagerStore } from '../state/store';
import { mergeStrings, type StringOverrides } from '../strings';
import { Boundary } from './Boundary';
import { type ConnectFirst, type Layout, ManagerProvider, useManager, useManagerState } from './context';
import { cx } from './kit';
import { ToastArea } from './Toast';

export type Theme = 'auto' | 'light' | 'dark';

export interface SocialProviderProps {
  /** The one object through which the screens reach the host's server. Keep it the same object between renders. */
  client: SocialClient;
  /** "auto" follows the device. */
  theme?: Theme;
  /** Words to use in place of the English ones, all or a few. */
  strings?: StringOverrides;
  /** For dates and numbers, for example "en-GB". Defaults to the browser's. */
  locale?: string;
  /** The time zone new schedules are made in. Defaults to the device's. */
  timeZone?: string;
  /** Where a network sends the person back to after its login. */
  returnTo?: string;
  /**
   * Opens a network's login page. Defaults to leaving for it in the same tab.
   * A host that signs in without leaving the page answers a promise that ends
   * when that is done; the accounts are then read again. Without it, a login
   * started from the composer opens in a new tab, so the post being written
   * stays.
   */
  navigate?: (url: string) => void | Promise<void>;
  /** Gives the composer page counts and a first-page picture for PDF files: `() => import('pdfjs-dist')`. */
  pdf?: PdfLoader;
  /**
   * The key under which unfinished posts are kept in this browser. They are
   * kept per browser, not per person: a host with sign-in must pass a key that
   * holds the person's own id (never an email address), or the next person who
   * signs in on a shared computer sees them. Null keeps nothing. Left out, one
   * key serves everybody, which is right only without sign-in.
   */
  storageKey?: string | null;
  /**
   * A step the person must take before an account can be connected, such as
   * signing in to the host. While it is given, the composer shows a button
   * with its label in place of Connect. Leave it out once connecting works.
   */
  connectFirst?: ConnectFirst;
  /** Fixes the layout. Left out, the screen measures the box it is put in. */
  layout?: Layout;
  /**
   * Hears every error the screens meet, so the host can log it: a call that
   * failed, a part that could not be drawn. `where` names the place and
   * `reference` is the number the person was shown, when there is one.
   */
  onError?: (error: unknown, context: ErrorContext) => void;
  /** The clock, for tests and demos. */
  now?: () => Date;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function OfflineLine(): ReactElement | null {
  const { strings } = useManager();
  const online = useManagerState((state) => state.online);
  return (
    <div role="status" aria-live="polite">
      {online ? null : <div className="sm-net">{strings.youAreOffline}</div>}
    </div>
  );
}

/** The layout for a box: its own width decides, never the width of the browser window. */
export function layoutFor(width: number, height: number, coarse: boolean): Layout {
  if (width <= 680 || (coarse && height <= 520)) return 'phone';
  return width <= 1000 ? 'narrow' : 'wide';
}

/**
 * Holds the data and the look for the screens inside it. `<SocialManager>`
 * uses it; a host that places single parts, such as only the week board,
 * wraps them in it.
 */
export function SocialProvider(props: SocialProviderProps): ReactElement {
  const { client, theme = 'auto', strings: overrides, locale, timeZone, returnTo, navigate, pdf, storageKey, connectFirst, layout: fixedLayout, now, onError, className, style, children } = props;
  const strings = useMemo(() => mergeStrings(overrides), [overrides]);
  const options = useRef({ returnTo, navigate, onError });
  options.current = { returnTo, navigate, onError };
  const store = useMemo(
    () =>
      new ManagerStore(client, {
        strings,
        locale,
        timeZone,
        now,
        get returnTo() {
          return options.current.returnTo;
        },
        navigate: (url) => (options.current.navigate ? options.current.navigate(url) : window.location.assign(url)),
        get onError() {
          return options.current.onError;
        },
      }),
    // A new store only for a new client, clock or zone: words and locale are updated in place.
    [client, timeZone, now],
  );
  store.strings = strings;
  store.locale = locale;
  useEffect(() => store.start(), [store]);
  // When the host's own step is done, the host may know the person now: everything is read again, behind what is on screen.
  const stepped = useRef(false);
  useEffect(() => {
    if (stepped.current && !connectFirst) for (const key of AT_START) store.load(key, true);
    stepped.current = !!connectFirst;
  }, [connectFirst, store]);

  const root = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<Layout>('wide');
  useBrowserLayoutEffect(() => {
    const element = root.current;
    if (!element || fixedLayout) return;
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const measure = () => setMeasured(layoutFor(element.clientWidth, element.clientHeight, coarse));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [fixedLayout]);
  const layout = fixedLayout ?? measured;
  const isOnline = () => store.getState().online;
  const online = useSyncExternalStore(store.subscribe, isOnline, isOnline);

  const ownLogin = !!navigate;
  const value = useMemo(() => ({ store, strings, can: store.can, layout, locale, pdf, storageKey, connectFirst, ownLogin }), [store, strings, layout, locale, pdf, storageKey, connectFirst, ownLogin]);
  return (
    <div ref={root} className={cx('sm-root', !online && 'is-offline', className)} data-sm-theme={theme === 'auto' ? undefined : theme} data-sm-layout={layout} style={style}>
      <ManagerProvider value={value}>
        <Boundary where="root" kind="page" store={store} strings={strings}>
          {children}
        </Boundary>
        <OfflineLine />
        <ToastArea />
      </ManagerProvider>
    </div>
  );
}
