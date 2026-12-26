import { type ClipboardEvent, type ReactElement, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { SocialNetwork, SocialPost } from '../client/types';
import { canConnect, counterFor, NETWORK_ORDER, type PostKind, rulesFor } from '../logic/networks';
import { type ComposerOutcome, ComposerStore } from '../state/composer';
import { isWaiting } from '../state/resource';
import type { ComposeRequest } from './compose-request';
import { ComposerFiles } from './ComposerFiles';
import { ComposerRepeat, ComposerSettings } from './ComposerSettings';
import { useManager, useManagerState } from './context';
import type { IconName } from './icons';
import { AccountAvatar, Button, cx, Icon, Skeleton, WaitNote } from './kit';
import { LazyPreview } from './lazy-parts';
import { NetworkLogo } from './NetworkLogo';
import { Pane } from './Pane';

export interface ComposerProps {
  /** What the post starts with. Read once, when the composer opens. */
  request?: ComposeRequest;
  onClose: () => void;
  /** Called after the post was sent, planned or put with the drafts. The composer closes itself after it. */
  onDone?: (outcome: ComposerOutcome, posts: SocialPost[]) => void;
}

const KINDS: readonly { kind: PostKind; icon: IconName; word: 'kindPhoto' | 'kindVideo' | 'kindDocument' | 'kindText' }[] = [
  { kind: 'photo', icon: 'photo', word: 'kindPhoto' },
  { kind: 'video', icon: 'video', word: 'kindVideo' },
  { kind: 'document', icon: 'doc', word: 'kindDocument' },
  { kind: 'text', icon: 'text', word: 'kindText' },
];

/** When the host names no network, the known ones still show how a post looks. None of them can be connected. */
const KNOWN: readonly SocialNetwork[] = NETWORK_ORDER.map((id) => ({ id, open: false }));

/**
 * Writing a post: the accounts it goes to, the words, the files, what each
 * network asks, how it repeats and when it goes out, with a preview for each
 * network beside it. What is typed is kept in the browser until it is sent.
 * A network with no account yet is offered as a tile: it shows the post as
 * that network draws it, and is connected from here without leaving the form.
 */
export function Composer({ request, onClose, onDone }: ComposerProps): ReactElement {
  const { store, strings, can, pdf, storageKey, connectFirst, ownLogin, layout } = useManager();
  // On a phone the preview lies below the form. It puts a button here that brings it into sight.
  const [peek, setPeek] = useState<HTMLElement | null>(null);
  const overview = useManagerState((state) => state.overview);
  const latest = useRef({ onClose, onDone });
  latest.current = { onClose, onDone };
  const [composer] = useState(
    () =>
      new ComposerStore(store, {
        ...request,
        ...(storageKey === undefined ? {} : { storageKey }),
        ...(pdf ? { pdf } : {}),
        onDone: (outcome, posts) => {
          latest.current.onDone?.(outcome, posts);
          latest.current.onClose();
        },
      }),
  );
  const state = useSyncExternalStore(composer.subscribe, composer.getState, composer.getState);
  const postsSettled = useManagerState((all) => all.posts.loaded || all.posts.state === 'failed' || all.posts.state === 'offline');
  const library = useManagerState((all) => all.library.data);
  const libraryState = useManagerState((all) => all.library.state);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  const [pressed, setPressed] = useState<'plan' | 'now' | 'draft' | null>(null);
  const reasons = useRef<HTMLUListElement>(null);
  // Set once the person has left for a login: the accounts are read again each time they come back to this tab.
  const away = useRef(false);
  const linking = useRef<{ network: string; known: readonly string[] } | null>(null);

  // Development mode mounts everything twice. The composer is let go only if it is not taken up again at once.
  const mounts = useRef(0);
  useEffect(() => {
    mounts.current += 1;
    return () => {
      mounts.current -= 1;
      queueMicrotask(() => (mounts.current === 0 ? composer.dispose() : undefined));
    };
  }, [composer]);
  useEffect(() => {
    if (overview.loaded && postsSettled) composer.accountsLoaded();
  }, [overview.loaded, postsSettled, composer]);
  // What stops a post is said in the form only, so it is brought into sight when a try finds it.
  // A browser may answer the scroll with a promise, which must not be handed back as the cleanup of the effect.
  useEffect(() => {
    reasons.current?.scrollIntoView({ block: 'nearest' });
  }, [state.problems]);
  useEffect(() => {
    if (can.library && libraryState === 'idle') store.load('library');
  }, [can.library, libraryState, store]);
  useEffect(() => {
    if (caret.current === null || !textarea.current) return;
    textarea.current.focus();
    textarea.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  const { draft } = state;
  const editing = draft.postId !== null;
  const repeats = !editing && draft.preset !== 'once';
  const waiting = isWaiting(overview);
  const { accounts, networks: named } = overview.data;
  const chosen = useMemo(() => draft.accountIds.flatMap((id) => accounts.filter((account) => account.id === id)), [draft.accountIds, accounts]);
  const tiles = useMemo(() => {
    const free = named.filter((network) => !accounts.some((account) => account.network === network.id));
    return free.length > 0 || accounts.length > 0 ? free : KNOWN;
  }, [named, accounts]);
  // A tile is looked at, never posted to. With no account chosen the first one that takes this kind of post shows, so the preview is never empty.
  const tile = tiles.find((network) => `~${network.id}` === state.see) ?? (chosen.length === 0 ? (tiles.find((network) => rulesFor(network.id).kinds.includes(draft.kind)) ?? tiles[0]) : undefined);
  const tileName = tile ? rulesFor(tile.id).name : '';
  const networks = chosen.length > 0 ? chosen.map((account) => account.network) : tile ? [tile.id] : [];
  const counter = counterFor(networks, draft.text);
  const seen = tile ? undefined : (chosen.find((account) => account.id === state.see) ?? chosen[0]);
  useEffect(() => {
    const back = () => (away.current && document.visibilityState === 'visible' ? store.load('overview', true) : undefined);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [store]);
  // The account that was connected in the other tab is chosen, with everything written here kept.
  useEffect(() => {
    const asked = linking.current;
    const fresh = asked ? accounts.find((account) => account.network === asked.network && !asked.known.includes(account.id)) : undefined;
    if (!fresh) return;
    linking.current = null;
    if (!composer.getState().draft.accountIds.includes(fresh.id)) composer.toggleAccount(fresh.id);
  }, [accounts, composer]);
  // The form and its film stay: a host with a login of its own opens it, and otherwise the login goes to a new tab.
  // A browser stops a tab that is not opened in the press itself.
  const connect = (network: string) => {
    const tab = ownLogin ? undefined : window.open('', '_blank');
    if (tab === null) return store.say(strings.tabBlocked, { tone: 'bad' });
    away.current = !ownLogin;
    linking.current = { network, known: accounts.map((account) => account.id) };
    void store.connect(network, tab);
  };
  const titleFor = chosen.find((account) => rulesFor(account.network).title !== 'unused');
  const titleNeeded = state.problems.some((problem) => problem.code === 'title_needed') && draft.title.trim() === '';
  const linkFor = chosen.some((account) => account.network === 'pinterest');
  const room = Math.max(1, ...chosen.map((account) => rulesFor(account.network).pictures));
  const kinds = can.files ? KINDS : KINDS.filter((entry) => entry.kind === 'text');
  const problems = composer.problemWords();
  const send = (mode: 'plan' | 'now') => {
    setPressed(mode);
    void composer.send(mode).finally(() => setPressed(null));
  };
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...event.clipboardData.files];
    if (files.length === 0 || !can.files) return;
    event.preventDefault();
    void composer.addFiles(files);
  };

  return (
    <Pane label={editing ? strings.editPost : strings.newPost} kind="composer" modal onClose={onClose}>
      <header>
        <h2>{editing ? strings.editPost : strings.newPost}</h2>
        <span className="sm-spacer" />
        {layout === 'phone' ? <span className="sm-peek" ref={setPeek} /> : null}
        {can.drafts && draft.draftId ? (
          <Button
            quiet
            iconOnly
            icon="bin"
            aria-label={strings.deleteDraft}
            onClick={() => {
              const id = draft.draftId;
              composer.discard();
              onClose();
              if (id) void store.deleteDraft(id);
            }}
          />
        ) : null}
        {can.drafts && !editing ? (
          <Button
            quiet
            busy={pressed === 'draft'}
            disabled={state.sending && pressed !== 'draft'}
            onClick={() => {
              setPressed('draft');
              void composer.saveAsDraft().finally(() => setPressed(null));
            }}
          >
            {strings.saveDraft}
          </Button>
        ) : null}
        <Button quiet iconOnly icon="x" aria-label={strings.close} onClick={onClose} />
      </header>
      <div className="sm-pane-two">
        <div>
          <div className="sm-group">
            <div className="sm-pick" role="group" aria-label={strings.postTo} aria-busy={waiting || undefined}>
              {waiting
                ? [0, 1, 2].map((index) => <Skeleton key={index} className="sm-pick-skel" />)
                : accounts.map((account) => {
                    const label = strings.accountOn(account.name, rulesFor(account.network).name);
                    return (
                      <button key={account.id} type="button" aria-pressed={draft.accountIds.includes(account.id)} aria-label={account.ready ? label : `${label}. ${strings.signInAgain}`} title={label} onClick={() => composer.toggleAccount(account.id)}>
                        <AccountAvatar account={account} />
                      </button>
                    );
                  })}
              {waiting
                ? null
                : tiles.map((network) => (
                    <button key={network.id} type="button" className="is-tile" aria-pressed={network === tile} aria-label={`${strings.previewOn(rulesFor(network.id).name)}. ${strings.notConnected}`} title={rulesFor(network.id).name} onClick={() => composer.setSee(`~${network.id}`)}>
                      <NetworkLogo network={network.id} size="g" />
                    </button>
                  ))}
            </div>
            {tile && !waiting ? (
              <div className="sm-link">
                <span className="sm-small">
                  <b>{tileName}</b> · {strings.notConnected}
                </span>
                {connectFirst ? (
                  <Button onClick={() => ((away.current = true), connectFirst.onPress())}>{connectFirst.label}</Button>
                ) : overview.state === 'failed' || overview.state === 'offline' ? (
                  <WaitNote state={overview.state} strings={strings} onRetry={() => store.load('overview')} />
                ) : can.connect && canConnect(tile) ? (
                  <Button onClick={() => connect(tile.id)}>{strings.connectTo(tileName)}</Button>
                ) : (
                  <span className="sm-small">{strings.notOpenYet}</span>
                )}
              </div>
            ) : null}
          </div>
          <div className="sm-group sm-editor">
            <div className="sm-kinds" role="group" aria-label={strings.columnPost}>
              {kinds.map((entry) => (
                <button key={entry.kind} type="button" aria-pressed={draft.kind === entry.kind} onClick={() => composer.setKind(entry.kind)}>
                  <Icon name={entry.icon} />
                  {strings[entry.word]}
                </button>
              ))}
            </div>
            {titleFor ? (
              <input
                className={cx('sm-editor-line', titleNeeded && 'is-needed')}
                type="text"
                value={draft.title}
                placeholder={strings.titleOn(rulesFor(titleFor.network).name)}
                aria-label={strings.titleOn(rulesFor(titleFor.network).name)}
                aria-invalid={titleNeeded || undefined}
                onChange={(event) => composer.change({ title: event.target.value })}
              />
            ) : null}
            <textarea ref={textarea} data-sm-autofocus="" value={draft.text} aria-label={strings.words} placeholder={strings.writeSomething} onChange={(event) => composer.change({ text: event.target.value })} onPaste={onPaste} />
            <ComposerFiles draft={draft} composer={composer} strings={strings} room={room} library={library} />
            {linkFor ? <input className="sm-editor-line is-link" type="url" inputMode="url" value={draft.link} placeholder={`${strings.link}: https://`} aria-label={strings.link} onChange={(event) => composer.change({ link: event.target.value })} /> : null}
            <div className="sm-editor-foot">
              <Button
                quiet
                iconOnly
                icon="tag"
                aria-label={strings.addTag}
                onClick={() => {
                  caret.current = composer.insertAt(textarea.current?.selectionStart ?? draft.text.length, '#');
                }}
              />
              <span className="sm-spacer" />
              <span className={cx('sm-num', 'sm-small', counter.left < 0 && 'is-over')} aria-live="off">
                {counter.left < 0 ? strings.over(-counter.left) : strings.left(counter.left)}
              </span>
              <svg className={cx('sm-ring', counter.left < 0 && 'is-over')} viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="8" />
                <circle cx="10" cy="10" r="8" pathLength={100} strokeDasharray={`${Math.min(100, ((counter.limit - counter.left) / counter.limit) * 100)} 100`} />
              </svg>
            </div>
          </div>
          {state.restored && !editing ? <p className="sm-small sm-kept">{strings.keptForLater}</p> : null}
          {!can.files ? <p className="sm-small sm-kept">{strings.noFiles}</p> : null}
          <ComposerSettings state={state} composer={composer} strings={strings} accounts={chosen} />
          {editing || !can.makeSchedules || draft.scheduleId ? null : <ComposerRepeat state={state} composer={composer} strings={strings} accounts={chosen} />}
          {problems.length > 0 ? (
            <ul className="sm-problems" role="alert" ref={reasons}>
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="sm-pane-view">
          {chosen.length > 1 || (tile && chosen.length > 0) ? (
            <div className="sm-sees" role="group" aria-label={strings.accounts}>
              {chosen.map((account) => (
                <button key={account.id} type="button" aria-pressed={account === seen} aria-label={strings.previewOn(rulesFor(account.network).name)} onClick={() => composer.setSee(account.id)}>
                  <NetworkLogo network={account.network} size="m" />
                </button>
              ))}
            </div>
          ) : null}
          {tile ? (
            <LazyPreview network={tile.id} name={strings.yourName} text={draft.text} title={draft.title} kind={draft.kind} files={draft.files} placeholder={strings.yourWords} strings={strings} peek={peek} />
          ) : seen ? (
            <LazyPreview network={seen.network} name={seen.name} handle={seen.handle} picture={seen.picture} text={draft.text} title={draft.title} kind={draft.kind} files={draft.files} placeholder={strings.yourWords} strings={strings} peek={peek} />
          ) : (
            <p className="sm-small sm-empty-view">{strings.chooseAccount}</p>
          )}
        </div>
      </div>
      <footer>
        {/* A repeat has no first day: it starts at its next time, which is said beside the repeat. So only its time is asked, and only when it has one time. */}
        {!repeats ? (
          <input className="sm-field" type="datetime-local" value={draft.when} aria-label={strings.dayAndTime} onChange={(event) => composer.setWhen(event.target.value)} />
        ) : draft.times.length === 1 ? (
          <input className="sm-field" type="time" value={draft.times[0] ?? ''} aria-label={strings.timeOfDay} onChange={(event) => composer.setTime(event.target.value)} />
        ) : null}
        <span className="sm-spacer sm-wide" />
        {chosen.length === 0 && !waiting ? <span className="sm-small sm-needs">{accounts.length === 0 ? strings.connectToPost : strings.chooseToPost}</span> : null}
        {editing || repeats ? null : (
          <Button busy={pressed === 'now'} disabled={chosen.length === 0 || (state.sending && pressed !== 'now')} onClick={() => send('now')}>
            {strings.postNow}
          </Button>
        )}
        <Button primary busy={pressed === 'plan'} disabled={chosen.length === 0 || (state.sending && pressed !== 'plan')} onClick={() => send('plan')}>
          {editing ? strings.save : strings.addToPlan}
        </Button>
      </footer>
    </Pane>
  );
}

export default Composer;
