import { createContext, type ReactElement, type ReactNode, useContext, useSyncExternalStore } from 'react';
import type { PdfLoader } from '../files/measure';
import type { Abilities } from '../state/abilities';
import type { ManagerState, ManagerStore } from '../state/store';
import type { Strings } from '../strings';

export type Layout = 'wide' | 'narrow' | 'phone';

export interface ManagerContextValue {
  store: ManagerStore;
  strings: Strings;
  can: Abilities;
  layout: Layout;
  locale: string | undefined;
  pdf: PdfLoader | undefined;
  storageKey: string | null | undefined;
}

const ManagerContext = createContext<ManagerContextValue | null>(null);
const BarEndContext = createContext<ReactNode>(null);

/** What the manager puts at the end of every page's top bar: the bell. A page used by itself gets nothing. */
export const BarEndProvider = BarEndContext.Provider;
export const useBarEnd = (): ReactNode => useContext(BarEndContext);

export function ManagerProvider({ value, children }: { value: ManagerContextValue; children: ReactNode }): ReactElement {
  return <ManagerContext.Provider value={value}>{children}</ManagerContext.Provider>;
}

export function useManager(): ManagerContextValue {
  const value = useContext(ManagerContext);
  if (!value) throw new Error('This part of @jugaaadi/social-manager must be inside <SocialManager> or <SocialProvider>.');
  return value;
}

/** Reads one part of the manager's state and draws again only when that part changes. */
export function useManagerState<T>(select: (state: ManagerState) => T): T {
  const { store } = useManager();
  return useSyncExternalStore(
    store.subscribe,
    () => select(store.getState()),
    () => select(store.getState()),
  );
}
