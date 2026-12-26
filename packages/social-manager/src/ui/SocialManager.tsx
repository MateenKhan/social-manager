import { type MouseEvent, type ReactElement, useCallback, useEffect, useRef, useState } from 'react';
import type { SocialAccount, SocialPost } from '../client/types';
import { draftOfPost } from '../logic/draft';
import { rulesFor } from '../logic/networks';
import { waitingFor } from '../logic/posts';
import { isWaiting } from '../state/resource';
import { AccountPage } from './AccountPage';
import { AccountsView } from './AccountsView';
import { Activity, ActivityBell } from './Activity';
import { Boundary } from './Boundary';
import type { ComposeRequest } from './compose-request';
import { BarEndProvider, useManager, useManagerState } from './context';
import type { IconName } from './icons';
import { Avatar, cx, Icon, Skeleton } from './kit';
import { LazyComposer } from './lazy-parts';
import { NetworkLogo } from './NetworkLogo';
import { PostPane } from './PostPane';
import { PostsTable } from './PostsTable';
import { Schedules } from './Schedules';
import { SocialProvider, type SocialProviderProps } from './SocialProvider';
import { WeekBoard } from './WeekBoard';

/** Which screen shows. An account's own page is "account:" followed by its id. */
export type ManagerView = 'plan' | 'posts' | 'accounts' | `account:${string}`;

export interface ManagerBrand {
  name: string;
  /** A second line under the name, for example the name of the host's product. */
  note?: string;
  picture?: string | null;
}

export interface SocialManagerProps extends Omit<SocialProviderProps, 'children'> {
  /** The screen to show. With `onViewChange` the host keeps it, for example in its router; without, the manager keeps it itself. */
  view?: ManagerView;
  defaultView?: ManagerView;
  onViewChange?: (view: ManagerView) => void;
  /** Whose accounts these are, shown at the top of the side rail. */
  brand?: ManagerBrand;
}

type OpenPane = { type: 'post'; id: string } | { type: 'schedules' } | { type: 'activity' } | { type: 'composer'; request: ComposeRequest; key: number } | null;

const SECTIONS: readonly { view: 'plan' | 'posts' | 'accounts'; icon: IconName }[] = [
  { view: 'plan', icon: 'cal' },
  { view: 'posts', icon: 'list' },
  { view: 'accounts', icon: 'people' },
];
const TYPING = 'input:not([type=checkbox], [type=radio], [type=button], [type=file]), textarea, [contenteditable=true]';

function Shell({ view, setView, brand }: { view: ManagerView; setView: (view: ManagerView) => void; brand: ManagerBrand | undefined }): ReactElement {
  const { store, strings, can, layout } = useManager();
  const overview = useManagerState((state) => state.overview);
  const posts = useManagerState((state) => state.posts.data);
  const [pane, setPane] = useState<OpenPane>(null);
  const [tabsOff, setTabsOff] = useState(false);
  const [typing, setTyping] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const composerKey = useRef(0);
  const accounts = overview.data.accounts;
  const section = view.startsWith('account:') ? 'accounts' : view;
  const accountId = view.startsWith('account:') ? view.slice(8) : null;
  const live = posts.filter((post) => post.targets.some((target) => target.status !== 'cancelled'));

  const go = useCallback(
    (next: ManagerView) => {
      setPane(null);
      setTabsOff(false);
      setView(next);
    },
    [setView],
  );
  const close = useCallback(() => setPane(null), []);
  const compose = useCallback((request: ComposeRequest) => {
    composerKey.current += 1;
    setPane({ type: 'composer', request, key: composerKey.current });
  }, []);
  const openPost = useCallback((post: SocialPost) => setPane({ type: 'post', id: post.id }), []);
  const openAccount = useCallback((account: SocialAccount) => go(`account:${account.id}`), [go]);
  const editPost = useCallback((post: SocialPost) => compose({ start: draftOfPost(post, store.now()) }), [compose, store]);

  // On a phone the tabs leave while the page is scrolled down or something is typed, and come back at the end of the page.
  useEffect(() => {
    const element = stage.current;
    if (!element || layout !== 'phone') return;
    let was = 0;
    const onScroll = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.classList.contains('sm-body')) return;
      const y = Math.max(0, target.scrollTop);
      const end = y + target.clientHeight > target.scrollHeight - 60;
      if (Math.abs(y - was) < 8 && !end) return;
      // A scroll the manager made itself, to show a post, takes no tabs away.
      if (!target.hasAttribute('data-sm-led')) setTabsOff(y > was && y > 60 && !end);
      was = y;
    };
    const onFocus = (event: FocusEvent) => setTyping(event.target instanceof HTMLElement && event.target.matches(TYPING));
    const onBlur = () => setTyping(false);
    element.addEventListener('scroll', onScroll, { capture: true, passive: true });
    element.addEventListener('focusin', onFocus);
    element.addEventListener('focusout', onBlur);
    return () => {
      element.removeEventListener('scroll', onScroll, { capture: true });
      element.removeEventListener('focusin', onFocus);
      element.removeEventListener('focusout', onBlur);
    };
  }, [layout]);

  // A press on an empty part of the page beside an open panel closes the panel.
  const onStageClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!pane || pane.type === 'composer' || !(target instanceof Element)) return;
    if (target.closest('.sm-pane, button, a, input, select, textarea, label, .sm-toast')) return;
    setPane(null);
  };

  const nameOf = (account: SocialAccount) => (accounts.filter((other) => other.network === account.network).length > 1 ? account.name : rulesFor(account.network).name);
  const counts = { plan: null, posts: live.length, accounts: accounts.length } as const;
  const words = { plan: strings.plan, posts: strings.posts, accounts: strings.accounts } as const;
  const selected = pane?.type === 'post' ? pane.id : null;
  const bell = <ActivityBell open={pane?.type === 'activity'} onOpen={() => setPane((now) => (now?.type === 'activity' ? null : { type: 'activity' }))} />;
  const guard = { store, strings } as const;
  // The rail shows only icons when it is narrow, so there the names have to be given.
  const folded = layout === 'narrow';

  return (
    <div className="sm-app">
      {layout === 'phone' ? null : (
      <nav className="sm-rail" aria-label={strings.social}>
        {brand ? (
          <div className="sm-who">
            <Avatar name={brand.name} picture={brand.picture} />
            <div>
              <b>{brand.name}</b>
              {brand.note ? <span className="sm-small">{brand.note}</span> : null}
            </div>
          </div>
        ) : null}
        {SECTIONS.map((entry) => (
          <button key={entry.view} type="button" aria-current={section === entry.view && !accountId ? 'page' : undefined} aria-label={folded ? `${words[entry.view]} ${counts[entry.view] ?? ''}`.trim() : undefined} title={words[entry.view]} onClick={() => go(entry.view)}>
            <Icon name={entry.icon} />
            <span className="sm-rail-text">{words[entry.view]}</span>{' '}
            <span className="sm-rail-count sm-num">{counts[entry.view] ?? ''}</span>
          </button>
        ))}
        <h2>{strings.accounts}</h2>
        {isWaiting(overview)
          ? [0, 1, 2].map((index) => <Skeleton key={index} style={{ height: 28, margin: '4px 8px' }} />)
          : accounts.map((account) => {
              const waiting = waitingFor(posts, account.id);
              return (
                <button key={account.id} type="button" className="sm-rail-account" aria-current={accountId === account.id ? 'page' : undefined} aria-label={!account.ready ? `${nameOf(account)}. ${strings.signInAgain}` : folded ? `${nameOf(account)} ${waiting || ''}`.trim() : undefined} title={nameOf(account)} onClick={() => openAccount(account)}>
                  <NetworkLogo network={account.network} />
                  <span className="sm-rail-text">{nameOf(account)}</span>{' '}
                  {account.ready ? <span className="sm-rail-count sm-num sm-small">{waiting || ''}</span> : <i className="sm-dot" />}
                </button>
              );
            })}
      </nav>
      )}
      <div className="sm-stage" ref={stage} onClick={onStageClick}>
        <BarEndProvider value={bell}>
          <Boundary key={view} where={`page:${section}`} kind="page" {...guard}>
            {accountId ? (
              <AccountPage key={accountId} accountId={accountId} onBack={() => go('accounts')} onCompose={compose} />
            ) : section === 'posts' ? (
              <PostsTable onOpenPost={openPost} onCompose={compose} />
            ) : section === 'accounts' ? (
              <AccountsView onOpenAccount={openAccount} onCompose={compose} />
            ) : (
              <WeekBoard selectedPostId={selected} onOpenPost={openPost} onCompose={compose} onOpenSchedules={() => setPane((now) => (now?.type === 'schedules' ? null : { type: 'schedules' }))} />
            )}
          </Boundary>
        </BarEndProvider>
        {pane ? (
          <Boundary key={pane.type === 'post' ? pane.id : pane.type === 'composer' ? pane.key : pane.type} where={`panel:${pane.type}`} kind="panel" onClose={close} {...guard}>
            {pane.type === 'post' ? <PostPane postId={pane.id} onClose={close} onEdit={can.edit ? editPost : undefined} /> : null}
            {pane.type === 'schedules' ? <Schedules onClose={close} /> : null}
            {pane.type === 'activity' ? <Activity onClose={close} onOpenPost={(id) => setPane({ type: 'post', id })} /> : null}
            {pane.type === 'composer' ? <LazyComposer request={pane.request} onClose={close} /> : null}
          </Boundary>
        ) : null}
        {/* One navigation in the page at a time: the tabs on a phone, the rail everywhere else. */}
        {layout === 'phone' ? (
          <nav className={cx('sm-tabs', (tabsOff || typing) && 'is-off')} aria-label={strings.socialOnPhone}>
          <button type="button" aria-current={section === 'plan' ? 'page' : undefined} onClick={() => go('plan')}>
            <Icon name="cal" />
            {strings.plan}
          </button>
          <button type="button" aria-current={section === 'posts' ? 'page' : undefined} onClick={() => go('posts')}>
            <Icon name="list" />
            {strings.posts}
          </button>
          <button type="button" className="sm-tabs-new" aria-label={strings.newPost} onClick={() => compose({})}>
            <Icon name="plus" />
          </button>
          <button type="button" aria-current={section === 'accounts' ? 'page' : undefined} onClick={() => go('accounts')}>
            <Icon name="people" />
            {strings.accounts}
          </button>
          {can.schedules ? (
            <button type="button" aria-expanded={pane?.type === 'schedules'} onClick={() => setPane({ type: 'schedules' })}>
              <Icon name="repeat" />
              {strings.repeat}
            </button>
          ) : (
            <span />
          )}
        </nav>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The whole social manager: the plan of the week, the posts, the accounts
 * and each account's page, with the composer and the schedules as panels.
 * It needs a `client` that reaches the host's server, and the stylesheet
 * `@jugaaadi/social-manager/styles.css`.
 */
export function SocialManager({ view, defaultView = 'plan', onViewChange, brand, ...provider }: SocialManagerProps): ReactElement {
  const [own, setOwn] = useState<ManagerView>(defaultView);
  const shown = view ?? own;
  const setView = useCallback(
    (next: ManagerView) => {
      setOwn(next);
      onViewChange?.(next);
    },
    [onViewChange],
  );
  return (
    <SocialProvider {...provider}>
      <Shell view={shown} setView={setView} brand={brand} />
    </SocialProvider>
  );
}
