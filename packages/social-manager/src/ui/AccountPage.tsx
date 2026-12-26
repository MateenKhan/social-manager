import { type ReactElement, type ReactNode, useEffect, useMemo, useState } from 'react';
import type { NetworkPost } from '../client/types';
import { compactNumber, dayWord, durationWords, safeUrl } from '../logic/format';
import { type PostKind, postWordFor, rulesFor } from '../logic/networks';
import { coverOf, headlineOf, smallPicture, waitingFor } from '../logic/posts';
import type { ComposeRequest } from './compose-request';
import { useBarEnd, useManager, useManagerState } from './context';
import { AccountAvatar, Button, cx, Icon, Picture, Skeleton, WaitNote } from './kit';
import { NetworkLogo } from './NetworkLogo';
import { useConnect } from './use-connect';

export interface AccountPageProps {
  accountId: string;
  /** Left out, there is no back button. */
  onBack?: () => void;
  onCompose?: (request: ComposeRequest) => void;
}

const WALL_CLASS = { squares: 'sm-tiles is-squares', tall: 'sm-tiles is-tall', films: 'sm-tiles is-films', pins: 'sm-pins', feed: 'sm-feed' } as const;
const SKELETONS = { squares: 9, tall: 8, films: 6, pins: 8, feed: 6 } as const;

/** A link to the post on its network when it has an https address, plain content when it has not. */
function PostLink({ post, label, className, children }: { post: NetworkPost; label: string; className?: string; children: ReactNode }): ReactElement {
  const url = safeUrl(post.url);
  return url ? (
    <a className={className} href={url} target="_blank" rel="noopener noreferrer">
      <span className="sm-sr">{label} </span>
      {children}
    </a>
  ) : (
    <div className={className}>{children}</div>
  );
}

/**
 * One account as its network shows it: a grid of squares for Instagram, tall
 * tiles for TikTok, films for YouTube, Pins for Pinterest, a feed for the
 * rest. A host without the page ability gets the posts sent from here.
 */
export function AccountPage({ accountId, onBack, onCompose }: AccountPageProps): ReactElement {
  const { store, strings, can, locale } = useManager();
  const connect = useConnect();
  const barEnd = useBarEnd();
  const overview = useManagerState((state) => state.overview);
  const page = useManagerState((state) => state.pages[accountId]);
  const posts = useManagerState((state) => state.posts.data);
  const [asking, setAsking] = useState(false);
  const account = overview.data.accounts.find((entry) => entry.id === accountId);
  const network = account?.network ?? '';
  const rules = rulesFor(network);
  const now = useMemo(() => store.now(), [store, page]);
  useEffect(() => {
    if (can.pages) store.loadPage(accountId);
  }, [accountId, can.pages, store]);

  const loading = can.pages ? !page?.loaded && (!page || page.state === 'idle' || page.state === 'loading' || page.state === 'slow') : !overview.loaded;
  const profile = page?.data?.profile;
  const own: NetworkPost[] = useMemo(
    () =>
      posts
        .filter((post) => post.targets.some((target) => target.accountId === accountId && target.status === 'posted'))
        .sort((a, b) => (b.publishAt ?? b.createdAt).localeCompare(a.publishAt ?? a.createdAt))
        .map((post) => ({
          id: post.id,
          kind: 'post',
          text: headlineOf(post),
          picture: ((file) => (file ? smallPicture(file) : null))(coverOf(post)),
          url: post.targets.find((target) => target.accountId === accountId)?.url ?? null,
          at: post.publishAt,
          likes: post.results?.likes ?? null,
          comments: post.results?.comments ?? null,
          views: post.results?.views ?? null,
        })),
    [posts, accountId],
  );
  // Some networks give no list of posts. The page then holds what was sent from here.
  const fromHere = !can.pages || (page?.loaded === true && page.data !== null && page.data.posts.length === 0 && page.data.next === null);
  const list = fromHere ? own : (page?.data?.posts ?? []);
  const wall = fromHere ? 'feed' : rules.wall;
  // TikTok and YouTube are places for films, so a new post there starts as one.
  const startKind: PostKind = network === 'tiktok' || !rules.kinds.includes('photo') ? (rules.kinds.includes('video') ? 'video' : (rules.kinds[0] ?? 'photo')) : 'photo';
  const profileUrl = safeUrl(profile?.url) ?? safeUrl(account?.url);
  const waiting = waitingFor(posts, accountId);
  const figure = (value: number | null | undefined) => (typeof value === 'number' ? compactNumber(value, locale) : null);
  const numbers = (
    [
      [figure(profile?.followers ?? account?.followers), strings.unitsOf[network]?.followers ?? strings.unitFollowers],
      [figure(profile?.following), strings.unitFollowing],
      [figure(profile?.views), strings.unitViews],
      [figure(profile?.likes), strings.unitLikes],
      [figure(profile?.posts), strings.unitsOf[network]?.posts ?? strings.unitPosts],
    ] as const
  ).filter(([value]) => value !== null);
  const when = (post: NetworkPost) => (post.at ? dayWord(new Date(post.at), now, strings, locale) : '');
  const label = (post: NetworkPost) => `${strings.openPost}: ${post.text?.split('\n')[0] ?? when(post)}`;

  const engagement = (post: NetworkPost, withViews: boolean) => (
    <>
      {withViews && figure(post.views) ? (
        <span>
          <Icon name="play" />
          {figure(post.views)}
        </span>
      ) : null}
      {!withViews && figure(post.likes) ? (
        <span>
          <Icon name="heart" />
          {figure(post.likes)}
        </span>
      ) : null}
      {!withViews && figure(post.comments) ? (
        <span>
          <Icon name="talk" />
          {figure(post.comments)}
        </span>
      ) : null}
    </>
  );

  const item = (post: NetworkPost): ReactElement => {
    if (wall === 'squares' || wall === 'tall') {
      return (
        <li key={post.id}>
          <PostLink post={post} label={label(post)} className="sm-tile">
            {post.picture ? <Picture src={post.picture} /> : <div className="sm-tile-words">{post.text}</div>}
            <span className="sm-tile-label sm-num">{engagement(post, wall === 'tall')}</span>
          </PostLink>
        </li>
      );
    }
    if (wall === 'films') {
      return (
        <li key={post.id}>
          <PostLink post={post} label={label(post)} className="sm-film">
            <Picture src={post.picture} />
            {typeof post.seconds === 'number' ? <span className="sm-duration sm-num">{durationWords(post.seconds)}</span> : null}
          </PostLink>
          <h3>{post.text?.split('\n')[0]}</h3>
          <span className="sm-small sm-num">{[figure(post.views) ? strings.viewsCount(figure(post.views) ?? '') : '', when(post)].filter(Boolean).join(strings.listJoin)}</span>
        </li>
      );
    }
    if (wall === 'pins') {
      return (
        <li key={post.id}>
          <PostLink post={post} label={label(post)}>
            <Picture src={post.picture} />
          </PostLink>
          <h3>{post.text?.split('\n')[0]}</h3>
        </li>
      );
    }
    return (
      <li key={post.id}>
        <PostLink post={post} label={`${strings.openPost}:`}>
          <div className="sm-feed-words">
            <p>{post.text}</p>
            <span className="sm-small">{when(post)}</span>
          </div>
          {post.picture ? <Picture src={post.picture} /> : null}
          {figure(post.likes) || figure(post.comments) ? <div className="sm-engage sm-num">{engagement(post, false)}</div> : null}
        </PostLink>
      </li>
    );
  };

  return (
    <section className="sm-main" aria-label={rules.name}>
      <header className="sm-bar">
        {onBack ? <Button quiet iconOnly icon="back" aria-label={strings.accounts} onClick={onBack} /> : null}
        <h1>{rules.name}</h1>
        <span className="sm-spacer" />
        {onCompose && account?.ready ? (
          <Button primary icon="plus" onClick={() => onCompose({ start: { accountIds: [accountId], kind: startKind } })}>
            {strings.newFor[postWordFor(network, startKind)]}
          </Button>
        ) : null}
        {barEnd}
      </header>
      <div className="sm-body">
        <div className="sm-head" aria-busy={loading || undefined}>
          {account ? <AccountAvatar account={profile?.picture ? { ...account, picture: profile.picture } : account} big /> : <Skeleton style={{ width: 64, height: 64, borderRadius: '50%' }} />}
          <div className="sm-head-text">
            {account ? (
              <>
                <h2 className="sm-head-name">{profile?.name || account.name}</h2>
                <span className="sm-small">{profile?.handle || account.handle}</span>
                {profile?.bio ? <p>{profile.bio}</p> : loading ? <Skeleton line style={{ width: 'min(320px, 80%)' }} /> : null}
              </>
            ) : (
              <>
                <Skeleton line style={{ width: 180, height: 18 }} />
                <Skeleton line style={{ width: 120 }} />
              </>
            )}
          </div>
          <div className="sm-nums sm-num">
            {loading && numbers.length === 0 ? (
              <Skeleton style={{ width: 150, height: 40 }} />
            ) : (
              numbers.map(([value, unit]) => (
                <div key={unit}>
                  <b>{value}</b>
                  <span className="sm-small">{unit}</span>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="sm-wall">
          {profileUrl || (can.disconnect && account) ? (
            <div className="sm-steps is-top">
              {profileUrl ? (
                <a className="sm-btn" href={profileUrl} target="_blank" rel="noopener noreferrer">
                  <Icon name="open" />
                  {strings.openOn(rules.name.split(' ')[0] ?? rules.name)}
                </a>
              ) : null}
              {can.disconnect && account && !asking ? (
                <Button icon="off" onClick={() => setAsking(true)}>
                  {strings.disconnect}
                </Button>
              ) : null}
            </div>
          ) : null}
          {asking && account ? (
            <div className="sm-note" role="group" aria-label={strings.disconnect}>
              <Icon name="off" />
              <div>
                <h3>{strings.disconnectQuestion(rules.name)}</h3>
                <span className="sm-small">{strings.disconnectLoses(waiting)}</span>
                <div className="sm-steps">
                  <Button data-sm-keep="" onClick={() => setAsking(false)}>
                    {strings.keepIt}
                  </Button>
                  <Button
                    onClick={() => {
                      setAsking(false);
                      void store.disconnect(accountId).then((done) => (done ? onBack?.() : undefined));
                    }}
                  >
                    {strings.disconnectYes}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
          {account && !account.ready ? (
            <div className="sm-note is-center">
              <Icon name="again" />
              <div>
                <h3>{account.problem || strings.signedOut(rules.name)}</h3>
                <span className="sm-small">{strings.waitingForAccount(waiting)}</span>
              </div>
              {can.connect ? <Button onClick={() => connect(network)}>{strings.signInAgain}</Button> : null}
            </div>
          ) : null}
          {page?.data?.note || !can.pages ? (
            <div className="sm-note">
              <NetworkLogo network={network} size="m" />
              <div>
                <h3>{page?.data?.note ?? strings.sentFromHere}</h3>
              </div>
            </div>
          ) : null}
          {can.pages && page ? <WaitNote state={page.loaded ? 'ready' : page.state} strings={strings} onRetry={() => store.loadPage(accountId)} /> : null}
          <ul className={WALL_CLASS[wall]} aria-busy={loading || undefined}>
            {loading
              ? Array.from({ length: SKELETONS[wall] }, (_, index) => (
                  <li key={index} className={cx(wall === 'feed' && 'is-skel')}>
                    <Skeleton className="sm-wall-skel" />
                  </li>
                ))
              : list.map(item)}
          </ul>
          {!loading && list.length === 0 && (page?.loaded || !can.pages) ? <p className="sm-small">{strings.nothingPosted}</p> : null}
          {can.pages && page?.data?.next ? (
            <div className="sm-more">
              <Button busy={page.more === 'loading' || page.more === 'slow'} onClick={() => store.loadMoreOfPage(accountId)}>
                {page.more === 'failed' || page.more === 'offline' ? strings.retry : strings.showMore}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
