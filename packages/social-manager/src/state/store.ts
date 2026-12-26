import {
  type AccountPage,
  type ActivityEntry,
  ClientError,
  type Draft,
  type DraftInput,
  type MediaFile,
  type NetworkId,
  type Notices,
  type Schedule,
  type ScheduleEdit,
  type ScheduleInput,
  type SocialClient,
  type SocialOverview,
  type SocialPost,
} from '../client/types';
import { differsFrom, draftOfSaved, newRequestId, problemsOf, sendPlan } from '../logic/draft';
import { dayWord, safeUrl } from '../logic/format';
import { clockTime, fieldValue, localZone, minutesOfDay } from '../logic/time';
import { defaultStrings, type Strings } from '../strings';
import { type Abilities, abilitiesOf } from './abilities';
import { rulesFor } from '../logic/networks';
import { onItsWay } from '../logic/posts';
import { needsLook } from '../logic/activity';
import { failureOf, idle, isOffline, type LoadState, type Resource, runLoad, withDeadline } from './resource';

export interface Toast {
  id: number;
  text: string;
  tone: 'plain' | 'bad';
  undo: (() => void) | null;
}

export interface PageState extends Resource<AccountPage | null> {
  more: LoadState;
}

export interface ManagerState {
  overview: Resource<SocialOverview>;
  posts: Resource<SocialPost[]>;
  older: { next: string | null; state: LoadState };
  drafts: Resource<Draft[]>;
  schedules: Resource<Schedule[]>;
  /** The files the host already holds. Read when the composer first opens. */
  library: Resource<MediaFile[]>;
  /** What still needs the person, read at the start for the number on the bell. Empty for a host without `listActivity`. */
  attention: Resource<ActivityEntry[]>;
  /** Everything that happened to the posts, read when Activity is opened. */
  activity: Resource<ActivityEntry[]>;
  activityMore: { next: string | null; state: LoadState };
  notices: Resource<Notices | null>;
  /** False while the browser says there is no connection. */
  online: boolean;
  pages: Readonly<Record<string, PageState>>;
  toast: Toast | null;
  /** The post the person has just planned, sent, saved or moved, for a view to bring into sight. A new object each time. */
  placed: { postId: string } | null;
}

export interface StoreOptions {
  strings?: Strings;
  now?: () => Date;
  timeZone?: string;
  locale?: string;
  /** Where a network sends the person back to after its login. Defaults to the page they are on. */
  returnTo?: string;
  /**
   * Opens the network's login page. Defaults to leaving for it in the same
   * tab. A host that signs in without leaving, for example in a small window,
   * answers a promise that ends when the window closes; the accounts are then
   * read again.
   */
  navigate?: (url: string) => void | Promise<void>;
  /** How long an Undo is offered, and so how long a delete waits before it is sent. Default 7 seconds. */
  undoMs?: number;
  /**
   * Hears every error the screens meet: a failed call, a part that could not
   * be drawn. `where` names the place, `reference` is the number shown to
   * the person, when there is one. Without it, errors that are not answers
   * of the host's own server are written to the console.
   */
  onError?: (error: unknown, context: ErrorContext) => void;
}

export interface ErrorContext {
  where: string;
  reference: string | null;
}

const UNDO_MS = 7000;
const REFRESH_MS = 20_000;

type ListKey = 'overview' | 'posts' | 'drafts' | 'schedules' | 'library' | 'attention' | 'activity' | 'notices';
export const AT_START = ['overview', 'posts', 'drafts', 'schedules', 'attention'] as const;

export class ManagerStore {
  readonly client: SocialClient;
  readonly can: Abilities;
  strings: Strings;
  locale: string | undefined;
  readonly now: () => Date;
  readonly timeZone: string;
  private readonly options: StoreOptions;
  private state: ManagerState;
  private readonly listeners = new Set<() => void>();
  private readonly loads = new Map<string, () => void>();
  private readonly waitingDeletes = new Map<string, { timer: ReturnType<typeof setTimeout>; commit: () => void }>();
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private moving = false;
  private toastId = 0;

  private get undoMs(): number {
    return this.options.undoMs ?? UNDO_MS;
  }

  constructor(client: SocialClient, options: StoreOptions = {}) {
    this.client = client;
    this.can = abilitiesOf(client);
    this.options = options;
    this.strings = options.strings ?? defaultStrings;
    this.locale = options.locale;
    this.now = options.now ?? (() => new Date());
    this.timeZone = options.timeZone ?? localZone();
    this.state = {
      overview: idle<SocialOverview>({ networks: [], accounts: [] }),
      posts: idle<SocialPost[]>([]),
      older: { next: null, state: 'idle' },
      drafts: idle<Draft[]>([]),
      schedules: idle<Schedule[]>([]),
      library: idle<MediaFile[]>([]),
      attention: idle<ActivityEntry[]>([]),
      activity: idle<ActivityEntry[]>([]),
      activityMore: { next: null, state: 'idle' },
      notices: idle<Notices | null>(null),
      online: !isOffline(),
      pages: {},
      toast: null,
      placed: null,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): ManagerState => this.state;

  private patch(change: Partial<ManagerState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  /** Loads everything and keeps it fresh. The returned function stops all of it. */
  start(): () => void {
    for (const key of AT_START) this.load(key);
    const refresh = setInterval(() => {
      const now = this.now();
      if (!this.state.posts.data.some((post) => onItsWay(post, now))) return;
      this.moving = true;
      this.load('posts', true);
      // What a try ends in is an Activity entry too, and the bell counts it. A network may also have signed an account out.
      this.reloadActivity();
      this.load('overview', true);
    }, REFRESH_MS);
    // Back online: what failed is read again in view, the rest quietly behind what is on screen.
    const back = () => {
      const was = this.state.online;
      this.patch({ online: true });
      for (const key of AT_START) this.load(key, this.state[key].loaded);
      if (!was) this.say(this.strings.backOnline);
    };
    const gone = () => this.patch({ online: false });
    const leaving = () => this.sendWaitingDeletes();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', back);
      window.addEventListener('offline', gone);
      window.addEventListener('pagehide', leaving);
    }
    return () => {
      clearInterval(refresh);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', back);
        window.removeEventListener('offline', gone);
        window.removeEventListener('pagehide', leaving);
      }
      for (const stop of this.loads.values()) stop();
      this.loads.clear();
      this.sendWaitingDeletes();
      if (this.toastTimer) clearTimeout(this.toastTimer);
    };
  }

  /** `quiet` reloads behind what is on screen and says nothing if it fails. */
  load(key: ListKey, quiet = false): void {
    const client = this.client;
    if (key === 'drafts' && !this.can.drafts) return this.patch({ drafts: { state: 'ready', data: [], loaded: true } });
    if (key === 'schedules' && !this.can.schedules) return this.patch({ schedules: { state: 'ready', data: [], loaded: true } });
    if ((key === 'activity' || key === 'attention') && !this.can.activity) return this.patch({ [key]: { state: 'ready', data: [], loaded: true } });
    if (key === 'notices' && !this.can.notices) return;
    const runs = {
      overview: (signal: AbortSignal) => client.overview(signal).then((data) => ({ overview: { state: 'ready' as const, data, loaded: true } })),
      posts: (signal: AbortSignal) =>
        client.listPosts(undefined, signal).then((list) => ({
          posts: { state: 'ready' as const, data: this.withoutWaitingDeletes(list.posts), loaded: true },
          older: { next: list.next, state: 'idle' as const },
        })),
      drafts: (signal: AbortSignal) => (client.listDrafts?.(signal) ?? Promise.resolve([])).then((data) => ({ drafts: { state: 'ready' as const, data: data.filter((draft) => !this.waitingDeletes.has(`draft:${draft.id}`)), loaded: true } })),
      schedules: (signal: AbortSignal) => (client.listSchedules?.(signal) ?? Promise.resolve([])).then((data) => ({ schedules: { state: 'ready' as const, data, loaded: true } })),
      library: (signal: AbortSignal) => (client.listFiles?.(signal) ?? Promise.resolve([])).then((data) => ({ library: { state: 'ready' as const, data, loaded: true } })),
      attention: (signal: AbortSignal) => (client.listActivity?.({ needsLook: true }, signal) ?? Promise.resolve({ entries: [], next: null })).then((list) => ({ attention: { state: 'ready' as const, data: list.entries.filter(needsLook), loaded: true } })),
      activity: (signal: AbortSignal) =>
        (client.listActivity?.(undefined, signal) ?? Promise.resolve({ entries: [], next: null })).then((list) => ({
          activity: { state: 'ready' as const, data: list.entries, loaded: true },
          activityMore: { next: list.next, state: 'idle' as const },
        })),
      notices: (signal: AbortSignal) => (client.notices?.(signal) ?? Promise.resolve(null)).then((data) => ({ notices: { state: 'ready' as const, data, loaded: true } })),
    };
    const silent = () => quiet && this.state[key].loaded;
    this.loads.get(key)?.();
    this.loads.set(
      key,
      runLoad<Partial<ManagerState>>(
        runs[key],
        (state) => {
          if (!silent()) this.patch({ [key]: { ...this.state[key], state } });
        },
        (result) => {
          this.loads.delete(key);
          if ('data' in result) {
            this.patch(result.data);
            if (key === 'posts') this.settle();
            return;
          }
          this.report(result.error, `load:${key}`);
          if (!silent()) this.patch({ [key]: { ...this.state[key], state: result.failure } });
        },
      ),
    );
  }

  /**
   * The reads of one round go out side by side. In the round that finds the
   * last post ended, the accounts and Activity may have been answered a moment
   * before it did, so they are read once more.
   */
  private settle(): void {
    if (!this.moving || this.state.posts.data.some((post) => onItsWay(post, this.now()))) return;
    this.moving = false;
    this.reloadActivity();
    this.load('overview', true);
  }

  loadOlder(): void {
    const { next, state } = this.state.older;
    if (!next || state === 'loading' || state === 'slow') return;
    runLoad(
      (signal) => this.client.listPosts({ before: next }, signal),
      (now) => this.patch({ older: { next, state: now } }),
      (result) => {
        if (!('data' in result)) return this.report(result.error, 'load:older'), this.patch({ older: { next, state: result.failure } });
        const known = new Set(this.state.posts.data.map((post) => post.id));
        const fresh = result.data.posts.filter((post) => !known.has(post.id));
        this.patch({ posts: { ...this.state.posts, data: [...this.state.posts.data, ...fresh] }, older: { next: result.data.next, state: 'idle' } });
      },
    );
  }

  loadPage(accountId: string): void {
    if (!this.client.accountPage) return;
    const key = `page:${accountId}`;
    const current = this.state.pages[accountId] ?? { ...idle<AccountPage | null>(null), more: 'idle' as const };
    const set = (page: PageState) => this.patch({ pages: { ...this.state.pages, [accountId]: page } });
    this.loads.get(key)?.();
    this.loads.set(
      key,
      runLoad(
        (signal) => this.client.accountPage?.(accountId, undefined, signal) ?? Promise.reject(new Error('no page')),
        (state) => set({ ...current, state }),
        (result) => {
          this.loads.delete(key);
          if (!('data' in result)) this.report(result.error, 'load:page');
          set('data' in result ? { state: 'ready', data: result.data, loaded: true, more: 'idle' } : { ...current, state: result.failure });
        },
      ),
    );
  }

  loadMoreOfPage(accountId: string): void {
    const page = this.state.pages[accountId];
    const after = page?.data?.next;
    if (!page?.data || !after || page.more === 'loading' || page.more === 'slow') return;
    const set = (change: Partial<PageState>) => this.patch({ pages: { ...this.state.pages, [accountId]: { ...(this.state.pages[accountId] ?? page), ...change } } });
    runLoad(
      (signal) => this.client.accountPage?.(accountId, after, signal) ?? Promise.reject(new Error('no page')),
      (state) => set({ more: state }),
      (result) => {
        const held = this.state.pages[accountId]?.data;
        if (!('data' in result)) this.report(result.error, 'load:page');
        if (!('data' in result) || !held) return set({ more: 'data' in result ? 'idle' : result.failure });
        set({ data: { ...held, posts: [...held.posts, ...result.data.posts], next: result.data.next }, more: 'idle' });
      },
    );
  }

  /**
   * Tells the host about an error. Nothing is dropped: an error that is not
   * shown as a state or a sentence on screen still arrives here.
   */
  report(error: unknown, where: string, reference: string | null = null): void {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    const known = error instanceof ClientError ? error.reference : null;
    const { onError } = this.options;
    if (onError) {
      try {
        onError(error, { where, reference: reference ?? known });
      } catch (thrown) {
        console.error('[social-manager] onError threw', thrown);
      }
    } else if (!(error instanceof ClientError)) console.error(`[social-manager] ${where}`, error);
  }

  /**
   * Says a failed action to the person and tells the host. `lists` are the
   * lists the action touched. After a timeout the server may still have done
   * it, and a 409 says things changed in the meantime: either way those lists
   * are read again, so the screen shows what the server holds.
   */
  failed(error: unknown, where: string, lists: readonly ListKey[] = []): void {
    this.say(this.wordsFor(error), { tone: 'bad' });
    this.report(error, where);
    if (!(error instanceof ClientError) || (error.kind !== 'timeout' && error.status !== 409)) return;
    for (const key of lists) this.load(key, true);
    if (lists.includes('posts')) this.reloadActivity();
  }

  loadMoreActivity(): void {
    const { next, state } = this.state.activityMore;
    if (!next || state === 'loading' || state === 'slow' || !this.client.listActivity) return;
    runLoad(
      (signal) => this.client.listActivity?.({ before: next }, signal) ?? Promise.reject(new Error('no activity')),
      (now) => this.patch({ activityMore: { next, state: now } }),
      (result) => {
        if (!('data' in result)) return this.report(result.error, 'load:activity'), this.patch({ activityMore: { next, state: result.failure } });
        const known = new Set(this.state.activity.data.map((entry) => entry.id));
        this.patch({ activity: { ...this.state.activity, data: [...this.state.activity.data, ...result.data.entries.filter((entry) => !known.has(entry.id))] }, activityMore: { next: result.data.next, state: 'idle' } });
      },
    );
  }

  /** The person has opened Activity and seen what is listed. */
  activitySeen(): void {
    const ids = [...new Set([...this.state.activity.data, ...this.state.attention.data].map((entry) => entry.id))];
    if (ids.length > 0) this.client.markActivitySeen?.(ids).catch((error: unknown) => this.report(error, 'activitySeen'));
  }

  /** After something was settled: the number on the bell, and the list if it has been opened. */
  private reloadActivity(): void {
    this.load('attention', true);
    if (this.state.activity.loaded) this.load('activity', true);
  }

  /**
   * Sends a post again on one account. Only ever called from a button the
   * person pressed: nothing in this package sends a post a second time by itself.
   */
  async retryTarget(postId: string, accountId: string): Promise<boolean> {
    const ok = await this.settleTarget('retryTarget', postId, accountId, { status: 'sending', nextTryAt: null, problem: null }, this.client.retryTarget?.bind(this.client));
    const now = this.state.posts.data.find((post) => post.id === postId)?.targets.find((target) => target.accountId === accountId);
    if (ok && now?.status === 'posted') this.say(this.strings.activityTitle.posted(rulesFor(now.network).name));
    return ok;
  }

  /** The person looked on the network and the post is there. It is not sent again. */
  async confirmTarget(postId: string, accountId: string): Promise<boolean> {
    const ok = await this.settleTarget('confirmTarget', postId, accountId, { status: 'posted', nextTryAt: null, problem: null }, this.client.confirmTarget?.bind(this.client));
    if (ok) this.say(this.strings.notedNotSentAgain);
    return ok;
  }

  private settleTarget(where: string, postId: string, accountId: string, change: Partial<SocialPost['targets'][number]>, call: ((postId: string, accountId: string) => Promise<SocialPost>) | undefined): Promise<boolean> {
    const before = this.state.posts.data.find((post) => post.id === postId);
    if (!call) return Promise.resolve(false);
    return this.attempt(
      where,
      ['posts'],
      () => (before ? this.putPost({ ...before, targets: before.targets.map((target) => (target.accountId === accountId ? { ...target, ...change } : target)) }) : undefined),
      () => (before ? this.putPost(before) : undefined),
      () => call(postId, accountId),
      (post) => {
        this.putPost(post);
        this.reloadActivity();
      },
    );
  }

  saveNotices(notices: Notices): Promise<boolean> {
    const before = this.state.notices;
    const save = this.client.saveNotices?.bind(this.client);
    if (!save) return Promise.resolve(false);
    return this.attempt(
      'saveNotices',
      ['notices'],
      () => this.patch({ notices: { ...before, data: notices } }),
      () => this.patch({ notices: before }),
      () => save(notices),
      (saved) => this.patch({ notices: { ...this.state.notices, data: saved } }),
    );
  }

  say(text: string, detail: { undo?: () => void; tone?: Toast['tone'] } = {}): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastId += 1;
    const id = this.toastId;
    this.patch({ toast: { id, text, tone: detail.tone ?? 'plain', undo: detail.undo ?? null } });
    // An Undo is offered exactly as long as it can still be done.
    this.toastTimer = setTimeout(() => this.state.toast?.id === id && this.patch({ toast: null }), detail.undo ? this.undoMs : 5000);
  }

  clearToast(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.state.toast) this.patch({ toast: null });
  }

  /** A sentence for a failed action. Words from the server are used only when it sent sentences meant for people. */
  wordsFor(error: unknown): string {
    const words = this.strings;
    if (error instanceof ClientError) {
      if (error.kind === 'offline') return words.actionOffline;
      if (error.kind === 'timeout') return words.actionTimeout;
      if (error.kind === 'limit') return words.actionLimit;
      if (error.problems.length > 0) return error.problems.join(' ');
      const known = error.code ? words.refusals[error.code] : undefined;
      if (known) return known;
    }
    return failureOf(error) === 'offline' ? words.actionOffline : words.actionFailed;
  }

  dayAndTime(date: Date): [string, string] {
    return [dayWord(date, this.now(), this.strings, this.locale), clockTime(minutesOfDay(date))];
  }

  /**
   * Shows a change at once, sends it, and puts things back if the server
   * refuses or does not answer in time.
   */
  private async attempt<T>(where: string, lists: readonly ListKey[], apply: () => void, undo: () => void, call: () => Promise<T>, done?: (result: T) => void): Promise<boolean> {
    apply();
    try {
      const result = await withDeadline(call());
      done?.(result);
      return true;
    } catch (error) {
      undo();
      this.failed(error, where, lists);
      return false;
    }
  }

  private setPosts(posts: SocialPost[]): void {
    this.patch({ posts: { ...this.state.posts, data: posts } });
  }

  private withoutWaitingDeletes(posts: SocialPost[]): SocialPost[] {
    return this.waitingDeletes.size === 0 ? posts : posts.filter((post) => !this.waitingDeletes.has(post.id));
  }

  /** Takes a post in. `placed` says the person has just put it where it is, so a view brings it into sight. */
  putPost(post: SocialPost, placed = false): void {
    const posts = this.state.posts.data;
    const data = posts.some((entry) => entry.id === post.id) ? posts.map((entry) => (entry.id === post.id ? post : entry)) : [...posts, post];
    this.patch({ posts: { ...this.state.posts, data }, ...(placed ? { placed: { postId: post.id } } : {}) });
  }

  async retime(postId: string, at: Date, announce = true): Promise<boolean> {
    const before = this.state.posts.data.find((post) => post.id === postId);
    const retime = this.client.retimePost?.bind(this.client);
    if (!before || !retime) return false;
    if (at.getTime() <= this.now().getTime()) {
      this.say(this.strings.timePassed, { tone: 'bad' });
      return false;
    }
    const ok = await this.attempt(
      'retime',
      ['posts'],
      () => this.putPost({ ...before, publishAt: at.toISOString() }, true),
      () => this.putPost(before),
      () => retime(postId, at.toISOString()),
      (post) => this.putPost(post),
    );
    if (ok && announce) {
      const back = before.publishAt ? new Date(before.publishAt) : null;
      this.say(this.strings.movedTo(...this.dayAndTime(at)), back && back.getTime() > this.now().getTime() ? { undo: () => void this.retime(postId, back, false) } : {});
    }
    return ok;
  }

  /** Takes a post off the screen at once. The delete itself is sent when the Undo has gone. */
  removePost(postId: string): void {
    const cancel = this.client.cancelPost?.bind(this.client);
    const post = this.state.posts.data.find((entry) => entry.id === postId);
    if (!post || !cancel) return;
    const restore = () => {
      if (!this.state.posts.data.some((entry) => entry.id === postId)) this.setPosts([...this.state.posts.data, post]);
    };
    const commit = () => {
      this.waitingDeletes.delete(postId);
      withDeadline(cancel(postId)).catch((error: unknown) => {
        restore();
        this.failed(error, 'removePost', ['posts']);
      });
    };
    const timer = setTimeout(commit, this.undoMs);
    this.waitingDeletes.set(postId, { timer, commit });
    this.setPosts(this.state.posts.data.filter((entry) => entry.id !== postId));
    this.say(this.strings.postRemoved, {
      undo: () => {
        // Once the delete has been sent there is nothing left to bring back.
        if (!this.waitingDeletes.delete(postId)) return;
        clearTimeout(timer);
        restore();
      },
    });
  }

  /** Takes a post off the plan now, with no second Undo. Used where the Undo itself asked for it. */
  private cancelNow(postId: string): Promise<boolean> {
    const cancel = this.client.cancelPost?.bind(this.client);
    const post = this.state.posts.data.find((entry) => entry.id === postId);
    if (!post || !cancel) return Promise.resolve(false);
    return this.attempt(
      'removePost',
      ['posts'],
      () => this.setPosts(this.state.posts.data.filter((entry) => entry.id !== postId)),
      () => (this.state.posts.data.some((entry) => entry.id === postId) ? undefined : this.setPosts([...this.state.posts.data, post])),
      () => cancel(postId),
    );
  }

  /** Sends the deletes that were waiting for their Undo to go: all of them when the screen goes away, or one. */
  private sendWaitingDeletes(only?: string): void {
    for (const [key, { timer, commit }] of [...this.waitingDeletes.entries()]) {
      if (only !== undefined && key !== only) continue;
      clearTimeout(timer);
      commit();
    }
  }

  async saveDraft(input: DraftInput): Promise<Draft | null> {
    const save = this.client.saveDraft?.bind(this.client);
    if (!save) return null;
    try {
      const draft = await withDeadline(save(input));
      const rest = this.state.drafts.data.filter((entry) => entry.id !== draft.id);
      this.patch({ drafts: { ...this.state.drafts, data: [draft, ...rest] } });
      return draft;
    } catch (error) {
      this.failed(error, 'saveDraft', ['drafts']);
      return null;
    }
  }

  removeDraft(draftId: string): Promise<boolean> {
    const before = this.state.drafts.data;
    const remove = this.client.removeDraft?.bind(this.client);
    if (!remove) return Promise.resolve(false);
    return this.attempt(
      'removeDraft',
      ['drafts'],
      () => this.patch({ drafts: { ...this.state.drafts, data: before.filter((draft) => draft.id !== draftId) } }),
      () => this.patch({ drafts: { ...this.state.drafts, data: before } }),
      () => remove(draftId),
    );
  }

  /**
   * Takes a draft out of view and deletes it for good only when the Undo has
   * gone. The returned function brings it back; it answers false when the
   * delete has already been sent.
   */
  private holdDraft(draftId: string, draft = this.state.drafts.data.find((entry) => entry.id === draftId)): () => boolean {
    const key = `draft:${draftId}`;
    const remove = this.client.removeDraft?.bind(this.client);
    const show = () => {
      if (!draft) return this.load('drafts', true);
      this.patch({ drafts: { ...this.state.drafts, data: [draft, ...this.state.drafts.data.filter((entry) => entry.id !== draftId)] } });
    };
    const waiting = this.waitingDeletes.get(key);
    if (waiting) clearTimeout(waiting.timer);
    const commit = () => {
      this.waitingDeletes.delete(key);
      if (!remove) return;
      withDeadline(remove(draftId)).catch((error: unknown) => {
        show();
        this.failed(error, 'deleteDraft', ['drafts']);
      });
    };
    const timer = setTimeout(commit, this.undoMs);
    this.waitingDeletes.set(key, { timer, commit });
    this.patch({ drafts: { ...this.state.drafts, data: this.state.drafts.data.filter((entry) => entry.id !== draftId) } });
    return () => {
      if (!this.waitingDeletes.delete(key)) return false;
      clearTimeout(timer);
      show();
      return true;
    };
  }

  /** Deletes a saved draft at once on screen, and for good when Undo has not been pressed. */
  deleteDraft(draftId: string): void {
    if (!this.can.drafts || !this.state.drafts.data.some((entry) => entry.id === draftId)) return;
    const back = this.holdDraft(draftId);
    this.say(this.strings.draftDeleted, { undo: () => void back() });
  }

  /**
   * Says a post is on the plan and offers Undo. A draft it was made from
   * leaves the drafts only once that Undo has gone: until then Undo brings
   * the draft back and takes the post off, so no work is lost either way.
   */
  announcePlanned(post: SocialPost, at: Date, draftId: string | null = null, draft?: Draft): void {
    const words = this.strings.plannedFor(...this.dayAndTime(at));
    if (!this.can.cancel) {
      // Nothing can be undone, so the draft goes at once.
      if (draftId && this.can.drafts) {
        this.holdDraft(draftId, draft);
        this.sendWaitingDeletes(`draft:${draftId}`);
      }
      return this.say(words);
    }
    const back = draftId && this.can.drafts ? this.holdDraft(draftId, draft) : null;
    this.say(words, {
      undo: () => {
        // A post that came from no draft holds the only copy of its words: it gets the Undo of a delete.
        if (!back) return this.removePost(post.id);
        if (back()) void this.cancelNow(post.id);
      },
    });
  }

  /**
   * Puts a saved draft on the plan at a time, as dropping it on a day does.
   * A draft that still misses something a network needs is not sent: the
   * answer is "unfinished" and the caller opens it for editing.
   */
  async planDraft(draft: Draft, at: Date): Promise<'planned' | 'unfinished' | 'failed'> {
    const accounts = this.state.overview.data.accounts;
    const composed = { ...draftOfSaved(draft, this.now()), when: fieldValue(at), requestId: `draft-${draft.id}` };
    if (problemsOf(composed, { accounts, now: this.now(), mode: 'plan' }).length > 0) return 'unfinished';
    const input = sendPlan(composed, accounts, this.timeZone, 'plan', '', this.now()).posts[0];
    if (!input) return 'unfinished';
    const hide = () => this.patch({ drafts: { ...this.state.drafts, data: this.state.drafts.data.filter((entry) => entry.id !== draft.id) } });
    const show = () => this.patch({ drafts: { ...this.state.drafts, data: [draft, ...this.state.drafts.data.filter((entry) => entry.id !== draft.id)] } });
    hide();
    try {
      let answer = await withDeadline(this.client.createPost(input));
      // A host answers a request id it knows with the post it made then. If that
      // post was taken off since, by an Undo, planning the draft again is a new post.
      if (answer.repeated && answer.post.targets.every((target) => target.status === 'cancelled')) answer = await withDeadline(this.client.createPost({ ...input, requestId: `${input.requestId}-${newRequestId()}` }));
      this.putPost(answer.post, true);
      const sameTime = answer.post.publishAt !== null && Date.parse(answer.post.publishAt) === at.getTime();
      if (answer.repeated && (differsFrom(answer.post, input) || !sameTime)) {
        show();
        this.say(this.strings.alreadyMade, { tone: 'bad' });
        return 'failed';
      }
      this.announcePlanned(answer.post, at, draft.id, draft);
      return 'planned';
    } catch (error) {
      show();
      this.failed(error, 'planDraft', ['posts', 'drafts']);
      return 'failed';
    }
  }

  async duplicate(post: SocialPost): Promise<void> {
    const accountIds = post.targets.map((target) => target.accountId);
    const draft = await this.saveDraft({ text: post.text, title: post.title ?? '', link: post.link ?? '', files: post.files, accountIds });
    if (draft) this.say(this.strings.copiedToDrafts);
  }

  private setSchedules(schedules: Schedule[]): void {
    this.patch({ schedules: { ...this.state.schedules, data: schedules } });
  }

  async createSchedule(input: ScheduleInput, announce = true): Promise<Schedule | null> {
    const create = this.client.createSchedule?.bind(this.client);
    if (!create) return null;
    try {
      const schedule = await withDeadline(create(input));
      this.setSchedules([...this.state.schedules.data, schedule]);
      if (announce) this.say(this.strings.scheduleAdded);
      return schedule;
    } catch (error) {
      this.failed(error, 'createSchedule', ['schedules']);
      return null;
    }
  }

  editSchedule(scheduleId: string, edit: ScheduleEdit): Promise<boolean> {
    const before = this.state.schedules.data;
    const change = this.client.editSchedule?.bind(this.client);
    if (!change) return Promise.resolve(false);
    const put = (schedule: Schedule) => this.setSchedules(this.state.schedules.data.map((entry) => (entry.id === schedule.id ? schedule : entry)));
    return this.attempt(
      'editSchedule',
      ['schedules'],
      () => this.setSchedules(before.map((entry) => (entry.id === scheduleId ? { ...entry, ...edit } : entry))),
      () => this.setSchedules(before),
      () => change(scheduleId, edit),
      // Hosts that do not send every field back keep what was on screen.
      (schedule) => put({ ...(this.state.schedules.data.find((entry) => entry.id === scheduleId) ?? schedule), ...edit, id: scheduleId }),
    );
  }

  /** Takes back a schedule nobody has seen, such as one made for a repeat whose post then failed. Nothing is said on screen. */
  dropSchedule(scheduleId: string): void {
    this.setSchedules(this.state.schedules.data.filter((entry) => entry.id !== scheduleId));
    const remove = this.client.deleteSchedule?.bind(this.client);
    if (remove) withDeadline(remove(scheduleId)).catch((error: unknown) => this.report(error, 'dropSchedule'));
  }

  deleteSchedule(scheduleId: string): Promise<boolean> {
    const before = this.state.schedules.data;
    const remove = this.client.deleteSchedule?.bind(this.client);
    if (!remove) return Promise.resolve(false);
    return this.attempt(
      'deleteSchedule',
      ['schedules', 'posts'],
      () => this.setSchedules(before.filter((entry) => entry.id !== scheduleId)),
      () => this.setSchedules(before),
      () => remove(scheduleId),
      ({ cancelled }) => {
        this.say(this.strings.scheduleDeleted(cancelled));
        this.load('posts', true);
      },
    );
  }

  orderSchedule(scheduleId: string, postIds: string[]): Promise<boolean> {
    const order = this.client.orderSchedule?.bind(this.client);
    if (!order) return Promise.resolve(false);
    const before = this.state.posts.data;
    const place = new Map(postIds.map((id, index) => [id, index]));
    return this.attempt(
      'orderSchedule',
      ['posts'],
      () => this.setPosts(before.map((post) => (place.has(post.id) ? { ...post, order: place.get(post.id) ?? null } : post))),
      () => this.setPosts(before),
      () => order(scheduleId, postIds),
    );
  }

  /** Ends the repeat of one post. It still goes out at its next time. */
  async stopRepeat(post: SocialPost): Promise<void> {
    if (!post.scheduleId) return;
    const scheduleId = post.scheduleId;
    if (await this.editSchedule(scheduleId, { repeat: false })) {
      this.say(this.strings.stopsAfter, { undo: () => void this.editSchedule(scheduleId, { repeat: true }) });
    }
  }

  async connect(network: NetworkId, tab?: Window): Promise<void> {
    if (!this.client.connect) return;
    const here = typeof window === 'undefined' ? '/' : window.location.pathname + window.location.search;
    try {
      const { url } = await withDeadline(this.client.connect(network, this.options.returnTo ?? here));
      const safe = safeUrl(url);
      if (!safe) throw new ClientError('failed', 'The login address is not an https address.');
      if (tab) return (tab.opener = null), tab.location.replace(safe); // The login goes to a tab the caller opened in the press itself, and this page stays.
      if (!this.options.navigate) return window.location.assign(safe);
      await this.options.navigate(safe);
      this.load('overview', true);
      this.load('posts', true);
      this.reloadActivity();
    } catch (error) {
      tab?.close();
      this.failed(error, 'connect');
    }
  }

  disconnect(accountId: string): Promise<boolean> {
    const before = this.state.overview;
    const account = before.data.accounts.find((entry) => entry.id === accountId);
    const disconnect = this.client.disconnect?.bind(this.client);
    if (!account || !disconnect) return Promise.resolve(false);
    return this.attempt(
      'disconnect',
      ['overview', 'posts'],
      () => this.patch({ overview: { ...before, data: { ...before.data, accounts: before.data.accounts.filter((entry) => entry.id !== accountId) } } }),
      () => this.patch({ overview: before }),
      () => disconnect(accountId),
      () => {
        this.say(this.strings.disconnected(account.name));
        this.load('posts', true);
      },
    );
  }
}
