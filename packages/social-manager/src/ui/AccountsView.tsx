import { type CSSProperties, type ReactElement, useMemo } from 'react';
import type { NetworkId, SocialAccount } from '../client/types';
import { compactNumber } from '../logic/format';
import { canConnect, type NetworkRules, rulesFor } from '../logic/networks';
import { waitingFor } from '../logic/posts';
import { isWaiting } from '../state/resource';
import type { Strings } from '../strings';
import type { ComposeRequest } from './compose-request';
import { useBarEnd, useManager, useManagerState } from './context';
import { AccountAvatar, Button, Icon, Skeleton, WaitNote } from './kit';
import { NetworkLogo, tileColor } from './NetworkLogo';
import { useConnect } from './use-connect';

export interface AccountsViewProps {
  /** Left out, the rows are not links. */
  onOpenAccount?: (account: SocialAccount) => void;
  onCompose?: (request: ComposeRequest) => void;
}

/** What a network takes, in words: "Text, photos and video". */
export function takesWords(rules: NetworkRules, strings: Strings): string {
  if (rules.kinds.length === 1 && rules.kinds[0] === 'video') return strings.videosOnlyNote;
  const parts = (['text', 'photo', 'video', 'document'] as const).filter((kind) => rules.kinds.includes(kind)).map((kind) => strings.takes[kind]);
  const last = parts.pop() ?? '';
  const words = parts.length > 0 ? strings.and(parts.join(strings.listJoin), last) : last;
  return words.slice(0, 1).toUpperCase() + words.slice(1);
}

/** The connected accounts, how many people follow each, and the networks still to connect. */
export function AccountsView({ onOpenAccount, onCompose }: AccountsViewProps): ReactElement {
  const { store, strings, can, locale, layout, connectFirst } = useManager();
  const connect = useConnect();
  const barEnd = useBarEnd();
  const overview = useManagerState((state) => state.overview);
  const posts = useManagerState((state) => state.posts.data);
  const { accounts, networks } = overview.data;
  const waiting = isWaiting(overview);
  const followed = useMemo(() => accounts.filter((account) => typeof account.followers === 'number' && account.followers > 0).sort((a, b) => (b.followers ?? 0) - (a.followers ?? 0)), [accounts]);
  const sum = followed.reduce((total, account) => total + (account.followers ?? 0), 0);
  const followedNetworks = new Set(followed.map((account) => account.network)).size;
  const missing = networks.filter((network) => !accounts.some((account) => account.network === network.id));
  const nameOf = (network: NetworkId) => rulesFor(network).name;

  return (
    <section className="sm-main" aria-label={strings.accounts}>
      <header className="sm-bar">
        <h1>{strings.accounts}</h1>
        <span className="sm-spacer" />
        {onCompose ? (
          <Button className="sm-wide" primary icon="plus" onClick={() => onCompose({})}>
            {strings.newPost}
          </Button>
        ) : null}
        {barEnd}
      </header>
      <div className="sm-body">
        <WaitNote state={overview.loaded ? 'ready' : overview.state} strings={strings} onRetry={() => store.load('overview')} />
        {waiting || followed.length > 0 ? (
          <div className="sm-pad is-top">
            <div className="sm-reach-figure">
              {waiting ? (
                <Skeleton style={{ width: 220, height: 28 }} />
              ) : (
                <>
                  <b className="sm-num">{sum.toLocaleString(locale)}</b>
                  <span className="sm-small">{strings.followYou(followedNetworks)}</span>
                </>
              )}
            </div>
            <div className="sm-stack">
              {waiting ? (
                <Skeleton style={{ flex: 1, height: 30, borderRadius: 4 }} />
              ) : (
                followed.map((account) => {
                  const label = `${nameOf(account.network)}: ${compactNumber(account.followers ?? 0, locale)}`;
                  const style = { flex: account.followers ?? 1, '--sm-tile': tileColor(account.network, true) } as CSSProperties;
                  // On a phone the parts of the bar are too narrow for a finger; the list below opens each account.
                  return onOpenAccount && layout !== 'phone' ? (
                    <button key={account.id} type="button" aria-label={label} title={label} style={style} onClick={() => onOpenAccount(account)}>
                      <NetworkLogo network={account.network} />
                    </button>
                  ) : (
                    <span key={account.id} role="img" aria-label={label} title={label} style={style}>
                      <NetworkLogo network={account.network} />
                    </span>
                  );
                })
              )}
            </div>
            <div className="sm-key">
              {waiting
                ? null
                : followed.map((account) => (
                    <span key={account.id} className="sm-small">
                      <b className="sm-num">{compactNumber(account.followers ?? 0, locale)}</b> {nameOf(account.network)}
                    </span>
                  ))}
            </div>
          </div>
        ) : null}
        {!waiting && overview.loaded && accounts.length === 0 ? <p className="sm-pad is-top sm-small">{strings.noAccounts}</p> : null}
        {waiting || accounts.length > 0 ? (
          <table className="sm-table is-accounts" aria-busy={waiting || undefined}>
            <thead>
              <tr>
                <th scope="col">{strings.account}</th>
                <th scope="col">{strings.network}</th>
                <th scope="col" className="is-right">
                  {strings.followers}
                </th>
                <th scope="col" className="is-right">
                  {strings.waitingColumn}
                </th>
                <th scope="col">{strings.columnState}</th>
              </tr>
            </thead>
            <tbody>
              {waiting
                ? [0, 1, 2, 3].map((index) => (
                    <tr key={index}>
                      <td>
                        <div className="sm-cell">
                          <Skeleton style={{ width: 30, height: 30, borderRadius: '50%' }} />
                          <Skeleton line style={{ width: 130 }} />
                        </div>
                      </td>
                      <td className="is-extra">
                        <Skeleton line style={{ width: 70 }} />
                      </td>
                      <td className="is-extra" />
                      <td className="is-extra" />
                      <td>
                        <Skeleton line style={{ width: 84 }} />
                      </td>
                    </tr>
                  ))
                : accounts.map((account) => (
                    <tr key={account.id} className={onOpenAccount ? 'is-link' : undefined} onClick={onOpenAccount ? () => onOpenAccount(account) : undefined}>
                      <td>
                        <div className="sm-cell">
                          <AccountAvatar account={account} />
                          <div>
                            <strong>
                              {onOpenAccount ? (
                                <button type="button" onClick={(event) => (event.stopPropagation(), onOpenAccount(account))}>
                                  {account.name}
                                </button>
                              ) : (
                                account.name
                              )}
                            </strong>
                            {account.handle ? <span className="sm-small">{account.handle}</span> : null}
                          </div>
                        </div>
                      </td>
                      <td className="is-extra">{nameOf(account.network)}</td>
                      <td className="is-right sm-num is-extra">{typeof account.followers === 'number' && account.followers > 0 ? compactNumber(account.followers, locale) : ''}</td>
                      <td className="is-right sm-num is-extra">{waitingFor(posts, account.id)}</td>
                      <td>
                        {account.ready ? (
                          <span className="sm-state is-ok">
                            <Icon name="check" />
                            {strings.connected}
                          </span>
                        ) : can.connect ? (
                          <Button icon="again" onClick={(event) => (event.stopPropagation(), connect(account.network))}>
                            {strings.signInAgain}
                          </Button>
                        ) : (
                          <span className="sm-state is-bad">
                            <Icon name="again" />
                            {strings.signInAgain}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        ) : null}
        {!waiting && missing.length > 0 ? (
          <div className="sm-pad">
            <div className="sm-conn-head">
              <h2 className="sm-section-title">{strings.notConnected}</h2>
              {/* The host's own step comes once, above the networks, in place of a Connect on each of them. */}
              {connectFirst && can.connect ? <Button onClick={connectFirst.onPress}>{connectFirst.label}</Button> : null}
            </div>
            <ul className="sm-conn">
              {missing.map((network) => (
                <li key={network.id}>
                  <NetworkLogo network={network.id} size="g" />
                  <div>
                    <h3>{nameOf(network.id)}</h3>
                    <span className="sm-small">{canConnect(network) ? takesWords(rulesFor(network.id), strings) : strings.notOpenYet}</span>
                  </div>
                  {can.connect && !connectFirst && canConnect(network) ? (
                    <Button aria-label={`${strings.connect} ${nameOf(network.id)}`} onClick={() => connect(network.id)}>
                      {strings.connect}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
