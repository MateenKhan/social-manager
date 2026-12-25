import { memo, type ReactElement, useDeferredValue, useMemo, useState } from 'react';
import type { Schedule, SocialPost } from '../client/types';
import { boardEntries } from '../logic/board';
import { compactNumber, dayWord } from '../logic/format';
import { rulesFor } from '../logic/networks';
import { countPosts, coverOf, headlineOf, listPosts, networksOf, type PostFilter, smallPicture, stateOf } from '../logic/posts';
import { clockTime, DAY, minutesOfDay } from '../logic/time';
import { isWaiting } from '../state/resource';
import type { Strings } from '../strings';
import type { ComposeRequest } from './compose-request';
import { useBarEnd, useManager, useManagerState } from './context';
import { useGrowingList } from './growing-list';
import { Button, Icon, Picture, Segmented, Skeleton, WaitNote } from './kit';
import { NetworkLogos } from './NetworkLogo';
import { PostStateLabel } from './PostState';

export interface PostsTableProps {
  onOpenPost: (post: SocialPost) => void;
  onCompose?: (request: ComposeRequest) => void;
}

interface RowProps {
  post: SocialPost;
  schedules: readonly Schedule[];
  strings: Strings;
  locale: string | undefined;
  now: Date;
  /** When a post that waits in a schedule will go out. */
  comes: Date | undefined;
  onOpen: (post: SocialPost) => void;
}

const Row = memo(function Row({ post, schedules, strings, locale, now, comes, onOpen }: RowProps): ReactElement {
  const cover = coverOf(post);
  const at = post.publishAt ? new Date(post.publishAt) : (comes ?? new Date(post.createdAt));
  const results = post.results;
  const figure = (value: number | null | undefined) => (typeof value === 'number' ? compactNumber(value, locale) : '');
  return (
    <tr className="is-link" onClick={() => onOpen(post)}>
      <td>
        <div className="sm-cell">
          {cover ? (
            <Picture src={smallPicture(cover)} />
          ) : (
            <span className="sm-cell-text">
              <Icon name="text" />
            </span>
          )}
          <strong>
            <button type="button" onClick={(event) => (event.stopPropagation(), onOpen(post))}>
              {headlineOf(post) || strings.textPost}
            </button>
          </strong>
        </div>
      </td>
      <td>
        <NetworkLogos networks={networksOf(post)} />
      </td>
      <td className="sm-num is-nowrap">{post.publishAt || comes || post.targets.some((target) => target.status === 'posted') ? strings.dayThenTime(dayWord(at, now, strings, locale), clockTime(minutesOfDay(at))) : ''}</td>
      <td className="is-extra">
        <PostStateLabel state={stateOf(post, schedules)} strings={strings} />
      </td>
      <td className="is-right sm-num is-extra">{figure(results?.likes)}</td>
      <td className="is-right sm-num is-extra">{figure(results?.comments)}</td>
      <td className="is-right sm-num is-extra">{figure(results?.views)}</td>
    </tr>
  );
});

const SKELETON_ROWS = [62, 48, 70, 40, 56, 66];

/** Every post in one list: what is waiting first, soonest at the top, then what went out. It can be searched and narrowed. */
export function PostsTable({ onOpenPost, onCompose }: PostsTableProps): ReactElement {
  const { store, strings, locale } = useManager();
  const barEnd = useBarEnd();
  const posts = useManagerState((state) => state.posts);
  const older = useManagerState((state) => state.older);
  const schedules = useManagerState((state) => state.schedules.data);
  const accounts = useManagerState((state) => state.overview.data.accounts);
  const [filter, setFilter] = useState<PostFilter>('all');
  const [query, setQuery] = useState('');
  const [accountId, setAccountId] = useState('');
  const search = useDeferredValue(query);
  const now = useMemo(() => store.now(), [store, posts.data]);
  const counts = useMemo(() => countPosts(posts.data, schedules), [posts.data, schedules]);
  // Posts that wait in a schedule have no time of their own: theirs is the schedule's next free one.
  const comes = useMemo(() => {
    const times = new Map<string, Date>();
    for (const entry of boardEntries(posts.data, schedules, now, new Date(now.getTime() + 90 * DAY), now)) if (entry.fromSchedule && !entry.ghost) times.set(entry.post.id, entry.at);
    return times;
  }, [posts.data, schedules, now]);
  const rows = useMemo(() => listPosts(posts.data, schedules, { filter, accountId, query: search }, comes), [posts.data, schedules, filter, accountId, search, comes]);
  const { shown, marker } = useGrowingList(rows.length, `${filter}|${accountId}|${search}`);
  const waiting = isWaiting(posts);

  return (
    <section className="sm-main" aria-label={strings.posts}>
      <header className="sm-bar">
        <h1>{strings.posts}</h1>
        <span className="sm-spacer" />
        <label className="sm-search">
          <Icon name="find" />
          <input type="search" value={query} placeholder={strings.searchPosts} aria-label={strings.searchPosts} onChange={(event) => setQuery(event.target.value)} />
        </label>
        {onCompose ? (
          <Button className="sm-wide" primary icon="plus" onClick={() => onCompose({})}>
            {strings.newPost}
          </Button>
        ) : null}
        {barEnd}
      </header>
      <div className="sm-body">
        <div className="sm-tools">
          <Segmented
            label={strings.columnState}
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: strings.filterAll, count: counts.all },
              { value: 'waiting', label: strings.stateWaiting, count: counts.waiting },
              { value: 'posted', label: strings.statePosted, count: counts.posted },
              { value: 'failed', label: strings.filterProblems, count: counts.failed },
            ]}
          />
          <select className="sm-field" value={accountId} aria-label={strings.account} onChange={(event) => setAccountId(event.target.value)}>
            <option value="">{strings.allAccounts}</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {accounts.filter((other) => other.network === account.network).length > 1 ? `${rulesFor(account.network).name}: ${account.name}` : rulesFor(account.network).name}
              </option>
            ))}
          </select>
        </div>
        <WaitNote state={posts.loaded ? 'ready' : posts.state} strings={strings} onRetry={() => store.load('posts')} />
        <table className="sm-table" aria-busy={waiting || undefined}>
          <thead>
            <tr>
              <th scope="col">{strings.columnPost}</th>
              <th scope="col">{strings.accounts}</th>
              <th scope="col">{strings.columnWhen}</th>
              <th scope="col">{strings.columnState}</th>
              <th scope="col" className="is-right">
                {strings.columnLikes}
              </th>
              <th scope="col" className="is-right">
                {strings.columnComments}
              </th>
              <th scope="col" className="is-right">
                {strings.columnViews}
              </th>
            </tr>
          </thead>
          <tbody>
            {waiting
              ? SKELETON_ROWS.map((width, index) => (
                  <tr key={index}>
                    <td>
                      <div className="sm-cell">
                        <Skeleton className="sm-cell-text" />
                        <Skeleton line style={{ width: `${width}%`, maxWidth: 320 }} />
                      </div>
                    </td>
                    <td>
                      <Skeleton line style={{ width: 62 }} />
                    </td>
                    <td>
                      <Skeleton line style={{ width: 96 }} />
                    </td>
                    <td className="is-extra">
                      <Skeleton line style={{ width: 70 }} />
                    </td>
                    <td className="is-extra" />
                    <td className="is-extra" />
                    <td className="is-extra" />
                  </tr>
                ))
              : rows.slice(0, shown).map((post) => <Row key={post.id} post={post} schedules={schedules} strings={strings} locale={locale} now={now} comes={comes.get(post.id)} onOpen={onOpenPost} />)}
          </tbody>
        </table>
        <div ref={marker} />
        {!waiting && posts.loaded && rows.length === 0 ? <p className="sm-pad sm-small">{posts.data.length === 0 ? strings.noPosts : strings.noMatch}</p> : null}
        {older.next && shown >= rows.length ? (
          <div className="sm-more">
            <Button busy={older.state === 'loading' || older.state === 'slow'} onClick={() => store.loadOlder()}>
              {older.state === 'failed' || older.state === 'offline' ? strings.retry : strings.showOlder}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
