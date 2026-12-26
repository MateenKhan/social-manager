import { type Board, ClientError, type MediaFile, type PostingRules, type ScheduleInput, type SocialAccount, type SocialPost, type TargetOptions } from '../client/types';
import { freeAddress } from '../files/address';
import type { PdfLoader } from '../files/measure';
import { isAbort } from '../files/abort';
import {
  type ComposerDraft,
  type DraftFile,
  type DraftProblem,
  differsFrom,
  dropKept,
  editOf,
  emptyDraft,
  fileOfStored,
  firstRepeatTime,
  hasContent,
  keepDraft,
  newRequestId,
  problemsOf,
  restoreDraft,
  savedOfDraft,
  sendPlan,
  settleSlot,
  withDay,
  withKind,
  withPreset,
  withTime,
  withWhen,
} from '../logic/draft';
import { nextQueueTime } from '../logic/board';
import { fileProblem, mediaKindOf, mimeOf, postKindOf, roomFor } from '../logic/files';
import { type PostKind, rulesFor } from '../logic/networks';
import { headlineOf, isOpen } from '../logic/posts';
import { type RepeatPreset, sentenceOf } from '../logic/schedule';
import { dateOfField } from '../logic/time';
import { idle, type Resource, withDeadline } from './resource';
import type { ManagerStore } from './store';

// The code that reads a file's size and length is fetched once, with the first file, not with the form.
let measuring: typeof import('../files/measure') | undefined;

export interface ComposerState {
  draft: ComposerDraft;
  /** The account whose preview shows. */
  see: string | null;
  sending: boolean;
  /** The problems found at the last try to send. They mark the fields to fix. */
  problems: DraftProblem[];
  rules: Readonly<Record<string, PostingRules | undefined>>;
  boards: Readonly<Record<string, Resource<Board[]>>>;
  /** True when what is shown came back from an earlier visit. */
  restored: boolean;
}

export type ComposerOutcome = 'posted' | 'planned' | 'saved' | 'draft';

export interface ComposerOptions {
  /** Fields to open with, for example the accounts of a schedule or a network's own page. */
  start?: Partial<ComposerDraft>;
  /** Files to attach at once, for example a film handed over by an editor. */
  files?: readonly File[];
  /**
   * The key under which unfinished posts are kept in this browser. They are
   * kept per browser, not per person: a host with sign-in must pass a key that
   * holds the person's own id (never an email address), or the next person who
   * signs in on a shared computer sees them. Null keeps nothing. Left out, one
   * key serves everybody, which is right only without sign-in.
   */
  storageKey?: string | null;
  pdf?: PdfLoader;
  onDone?: (outcome: ComposerOutcome, posts: SocialPost[]) => void;
}

const DEFAULT_KEY = 'social-manager:draft';
const SAVE_AFTER_MS = 400;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

const DEFAULT_OPTIONS: Readonly<Record<string, TargetOptions>> = {
  youtube: { privacy: 'public', madeForKids: false },
  tiktok: { comments: false, duet: false, stitch: false, promotes: false, aiMade: false },
};

export class ComposerStore {
  private state: ComposerState;
  private readonly listeners = new Set<() => void>();
  private readonly sources = new Map<string, File>();
  private readonly uploads = new Map<string, AbortController>();
  private readonly key: string | null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private keys = 0;
  private choseAccounts = false;
  private dropped = false;
  /** True once the person has changed something. A post that was only opened and looked at is not kept. */
  private touched: boolean;

  constructor(
    private readonly manager: ManagerStore,
    private readonly options: ComposerOptions = {},
  ) {
    const now = manager.now();
    const fresh = options.start === undefined && (options.files?.length ?? 0) === 0;
    this.key = options.storageKey === undefined ? DEFAULT_KEY : options.storageKey;
    const kept = fresh && this.key ? restoreDraft(storage()?.getItem(this.key) ?? null, now) : null;
    const draft = kept ?? emptyDraft(now, options.start);
    this.touched = kept !== null;
    this.state = { draft, see: null, sending: false, problems: [], rules: {}, boards: {}, restored: kept !== null && hasContent(kept) };
    if (!kept && !options.start?.accountIds) this.state.draft = { ...draft, accountIds: this.firstAccounts() };
    this.state.draft = this.withDefaults(this.state.draft);
    for (const id of this.state.draft.accountIds) this.askNetwork(id);
    if (options.files?.length) void this.addFiles(options.files);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): ComposerState => this.state;

  private patch(change: Partial<ComposerState>, byPerson = true): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
    if (!change.draft) return;
    if (byPerson) this.touched = true;
    this.keepSoon();
  }

  private get accounts(): readonly SocialAccount[] {
    return this.manager.getState().overview.data.accounts;
  }

  /** A new post starts with the accounts the newest post went to, or with the first account. */
  private firstAccounts(): string[] {
    const ready = this.accounts.filter((account) => account.ready);
    const newest = [...this.manager.getState().posts.data].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const again = ready.filter((account) => newest?.targets.some((target) => target.accountId === account.id));
    return (again.length > 0 ? again : ready.slice(0, 1)).map((account) => account.id);
  }

  private withDefaults(draft: ComposerDraft): ComposerDraft {
    const options = { ...draft.options };
    for (const id of draft.accountIds) {
      const network = this.accounts.find((account) => account.id === id)?.network;
      if (network && !options[id] && DEFAULT_OPTIONS[network]) options[id] = { ...DEFAULT_OPTIONS[network] };
    }
    return { ...draft, options };
  }

  private keepSoon(): void {
    if (!this.key || this.state.draft.postId) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.keepNow(), SAVE_AFTER_MS);
  }

  private keepNow(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.key || this.dropped || !this.touched || this.state.draft.postId) return;
    if (hasContent(this.state.draft)) this.store((held) => keepDraft(held, this.state.draft, this.manager.now()));
    else this.store((held) => dropKept(held, this.state.draft.requestId, this.manager.now()));
  }

  /**
   * Changes what the browser keeps. The key holds every unfinished post, so
   * this one is put with the others or taken from among them: a post started
   * another way never takes the place of one that was not finished.
   */
  private store(change: (held: string | null) => string | null): void {
    try {
      const held = storage();
      if (!this.key || !held) return;
      const next = change(held.getItem(this.key));
      if (next === null) held.removeItem(this.key);
      else held.setItem(this.key, next);
    } catch {
      // A full or closed store only means the post is not kept.
    }
  }

  /** Drops this post and what the browser kept of it, for example when its draft is deleted. */
  discard(): void {
    this.dropped = true;
    this.forget();
    const made = this.state.draft.madeSchedule;
    if (made) this.manager.dropSchedule(made.id);
  }

  private forget(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.store((held) => dropKept(held, this.state.draft.requestId, this.manager.now()));
  }

  /** Call when the composer goes away. What was typed is kept; uploads on their way are stopped, and said to be. */
  dispose(): void {
    this.keepNow();
    // The words stay in the browser; a file that had not arrived cannot, and the person is told so.
    const lost = this.dropped ? undefined : this.state.draft.files.find((file) => file.state !== 'done');
    if (lost) this.manager.say(this.manager.strings.fileNotKept(lost.name), { tone: 'bad' });
    for (const control of this.uploads.values()) control.abort();
    for (const file of this.state.draft.files) {
      if (file.preview !== file.stored?.preview) freeAddress(file.preview);
      freeAddress(file.source);
    }
  }

  change(fields: Partial<Pick<ComposerDraft, 'text' | 'title' | 'link'>>): void {
    this.patch({ draft: { ...this.state.draft, ...fields } });
  }

  setSee(accountId: string): void {
    this.patch({ see: accountId });
  }

  toggleAccount(accountId: string): void {
    this.choseAccounts = true;
    const { draft } = this.state;
    const chosen = draft.accountIds.includes(accountId);
    const accountIds = chosen ? draft.accountIds.filter((id) => id !== accountId) : [...draft.accountIds, accountId];
    this.patch({ draft: this.withDefaults({ ...draft, accountIds }), see: chosen ? this.state.see : accountId });
    if (chosen) return;
    this.askNetwork(accountId);
    this.sendHeld();
  }

  /** Asks the host what an account allows and which boards it has, when its network needs that. */
  private askNetwork(accountId: string): void {
    const account = this.accounts.find((entry) => entry.id === accountId);
    if (!account) return;
    const asks = rulesFor(account.network).asks;
    const { client } = this.manager;
    if (asks.includes('audience') && client.postingRules && !this.state.rules[accountId]) {
      withDeadline(client.postingRules(accountId)).then(
        (rules) => this.patch({ rules: { ...this.state.rules, [accountId]: rules } }),
        // Without them the post is checked by the general rules of the network; the host still hears of it.
        (error: unknown) => this.manager.report(error, 'postingRules'),
      );
    }
    if (asks.includes('board') && client.boards && !this.state.boards[accountId]?.loaded) {
      const set = (boards: Resource<Board[]>) => this.patch({ boards: { ...this.state.boards, [accountId]: boards } });
      set({ ...idle<Board[]>([]), state: 'loading' });
      withDeadline(client.boards(accountId)).then(
        (boards) => set({ state: 'ready', data: boards, loaded: true }),
        (error: unknown) => {
          set({ state: 'failed', data: [], loaded: false });
          this.manager.report(error, 'boards');
        },
      );
    }
  }

  retryBoards(accountId: string): void {
    this.patch({ boards: { ...this.state.boards, [accountId]: idle<Board[]>([]) } });
    this.askNetwork(accountId);
  }

  setKind(kind: PostKind): void {
    const before = this.state.draft.files;
    const draft = withKind(this.state.draft, kind);
    for (const file of before) if (!draft.files.includes(file)) this.dropFile(file);
    this.patch({ draft });
  }

  setPreset(preset: RepeatPreset): void {
    this.patch({ draft: withPreset(this.state.draft, preset) });
  }

  toggleDay(day: number): void {
    this.patch({ draft: withDay(this.state.draft, day) });
  }

  /** A time chosen by hand belongs to the post alone, so it leaves the schedule whose free time it was filling. */
  setWhen(when: string): void {
    const draft = withWhen(this.state.draft, when);
    this.patch({ draft: when === this.state.draft.when ? draft : { ...draft, scheduleId: null } });
  }

  /** The time of day of a repeat. A repeat has no day field: it starts at its next time, which `firstOut` tells. */
  setTime(time: string): void {
    this.patch({ draft: withTime(this.state.draft, time) });
  }

  /** When a repeat goes out the first time, or null for a post that goes out once. */
  firstOut(): Date | null {
    return firstRepeatTime(this.state.draft, this.manager.timeZone, this.manager.now());
  }

  /** "First one: Tomorrow, 10:00", for the screen. */
  firstOutWords(): string | null {
    const at = this.firstOut();
    return at ? this.manager.strings.firstGoesOut(...this.manager.dayAndTime(at)) : null;
  }

  /** The accounts can arrive after the composer has opened. A post nobody has chosen accounts for then gets the usual ones. */
  accountsLoaded(): void {
    const { draft } = this.state;
    if (this.choseAccounts || draft.accountIds.length > 0 || this.options.start?.accountIds) return;
    const accountIds = this.firstAccounts();
    if (accountIds.length === 0) return;
    this.patch({ draft: this.withDefaults({ ...draft, accountIds }) }, false);
    for (const id of accountIds) this.askNetwork(id);
    this.sendHeld();
  }

  /** Puts "#" where the person is writing. */
  insertAt(position: number, words: string): number {
    const { text } = this.state.draft;
    const at = Math.max(0, Math.min(text.length, position));
    const space = at > 0 && !/\s/.test(text[at - 1] ?? '') ? ' ' : '';
    this.change({ text: `${text.slice(0, at)}${space}${words}${text.slice(at)}` });
    return at + space.length + words.length;
  }

  setOption(accountId: string, options: TargetOptions): void {
    const { draft } = this.state;
    this.patch({ draft: { ...draft, options: { ...draft.options, [accountId]: { ...draft.options[accountId], ...options } } } });
  }

  private dropFile(file: DraftFile): void {
    this.uploads.get(file.key)?.abort();
    this.uploads.delete(file.key);
    this.sources.delete(file.key);
    if (file.preview !== file.stored?.preview) freeAddress(file.preview);
    freeAddress(file.source);
  }

  private setFile(key: string, change: Partial<DraftFile>): void {
    const { draft } = this.state;
    if (!draft.files.some((file) => file.key === key)) return;
    this.patch({ draft: { ...draft, files: draft.files.map((file) => (file.key === key ? { ...file, ...change } : file)) } });
  }

  removeFile(key: string): void {
    const { draft } = this.state;
    const file = draft.files.find((entry) => entry.key === key);
    if (!file) return;
    this.dropFile(file);
    this.patch({ draft: { ...draft, files: draft.files.filter((entry) => entry.key !== key) } });
  }

  /** Takes the chosen files, says why any cannot be used, and starts sending the rest. */
  async addFiles(files: readonly File[]): Promise<void> {
    const words = this.manager.strings;
    if (!this.manager.can.files) return;
    const usable: { file: File; mime: string }[] = [];
    for (const file of files) {
      const problem = fileProblem(file.name, file.type, file.size);
      if (problem) this.manager.say(`${file.name}: ${words.fileProblem[problem]}`, { tone: 'bad' });
      else usable.push({ file, mime: mimeOf(file.name, file.type) });
    }
    const first = usable[0];
    const firstKind = first ? mediaKindOf(first.mime) : null;
    if (!first || !firstKind) return;
    const kind = postKindOf(firstKind);
    if (this.state.draft.kind !== kind) this.setKind(kind);
    const most = Math.max(1, ...this.state.draft.accountIds.map((id) => rulesFor(this.accounts.find((account) => account.id === id)?.network ?? '').pictures));
    const room = roomFor(kind, most);
    const same = usable.filter(({ mime }) => mediaKindOf(mime) === firstKind);
    if (kind !== 'photo') for (const file of this.state.draft.files) this.removeFile(file.key);
    const free = Math.max(0, room - this.state.draft.files.length);
    for (const { file, mime } of same.slice(0, free)) {
      this.keys += 1;
      const key = `f${Date.now().toString(36)}-${this.keys}`;
      this.sources.set(key, file);
      const entry: DraftFile = { key, kind: firstKind, name: file.name, mime, size: file.size, preview: null, source: null, width: null, height: null, seconds: null, pages: null, state: 'uploading', progress: 0, stored: null };
      this.patch({ draft: { ...this.state.draft, files: [...this.state.draft.files, entry] } });
      void this.sendFile(key);
    }
  }

  /** Attaches a file the host already holds. Nothing is uploaded. */
  addStored(stored: MediaFile): void {
    const kind = postKindOf(stored.kind);
    if (this.state.draft.kind !== kind) this.setKind(kind);
    if (this.state.draft.files.some((file) => file.stored?.id === stored.id)) return;
    if (kind !== 'photo') for (const file of this.state.draft.files) this.removeFile(file.key);
    const most = Math.max(1, ...this.state.draft.accountIds.map((id) => rulesFor(this.accounts.find((account) => account.id === id)?.network ?? '').pictures));
    if (this.state.draft.files.length >= roomFor(kind, most)) return;
    this.patch({ draft: { ...this.state.draft, files: [...this.state.draft.files, fileOfStored(stored)] } });
  }

  /** Files that waited for an account are uploaded now that the post has somewhere to go. */
  private sendHeld(): void {
    for (const file of this.state.draft.files) {
      if (file.state !== 'held') continue;
      this.setFile(file.key, { state: 'uploading', progress: 0 });
      void this.sendFile(file.key, true);
    }
  }

  retryFile(key: string): void {
    if (!this.sources.has(key)) return;
    this.setFile(key, { state: 'uploading', progress: 0 });
    void this.sendFile(key);
  }

  private async sendFile(key: string, wanted = false): Promise<void> {
    const source = this.sources.get(key);
    const entry = this.state.draft.files.find((file) => file.key === key);
    const { client } = this.manager;
    if (!source || !entry || !client.startFile) return;
    const control = new AbortController();
    this.uploads.set(key, control);
    try {
      if (entry.preview === null && entry.source === null) {
        measuring ??= await import('../files/measure');
        const measured = await measuring.measureFile(source, entry.kind, entry.mime, this.options.pdf);
        if (control.signal.aborted) return freeAddress(measured.preview), freeAddress(measured.source);
        this.setFile(key, measured);
      }
      // Nothing leaves the device before an account is chosen: the file is shown from here and waits.
      if (!wanted && this.state.draft.accountIds.length === 0) return this.setFile(key, { state: 'held' });
      const now = this.state.draft.files.find((file) => file.key === key) ?? entry;
      const upload = await withDeadline(
        client.startFile({ name: now.name, mime: now.mime, size: now.size, kind: now.kind, width: now.width, height: now.height, seconds: now.seconds, pages: now.pages }),
      );
      const progress = { onProgress: (share: number) => this.setFile(key, { progress: Math.min(0.99, share) }), signal: control.signal };
      if (client.uploadFile) await client.uploadFile(upload, source, progress);
      else await (await import('../files/upload')).putBytes(upload.uploadUrl, source, now.mime, progress);
      const stored: MediaFile = client.finishFile ? await withDeadline(client.finishFile(upload.file.id)) : upload.file;
      this.setFile(key, { state: 'done', progress: 1, stored });
    } catch (error) {
      if (isAbort(error) || control.signal.aborted) return;
      // A host that will not take the file yet, and says why in words, is not a failed upload: the file goes on waiting here.
      const told = wanted && error instanceof ClientError && error.problems.length > 0;
      this.setFile(key, { state: told ? 'held' : 'failed' });
      this.manager.report(error, 'upload');
      this.manager.say(told ? error.problems.join(' ') : error instanceof ClientError && error.kind === 'offline' ? this.manager.strings.actionOffline : this.manager.strings.uploadFailed(entry.name), { tone: 'bad' });
    } finally {
      if (this.uploads.get(key) === control) this.uploads.delete(key);
    }
  }

  private wordsOf(problem: DraftProblem): string {
    const words = this.manager.strings;
    const nameOf = (network: string) => rulesFor(network).name;
    const account = (id: string) => this.accounts.find((entry) => entry.id === id);
    const list = (networks: string[]) => networks.map(nameOf).join(words.listJoin);
    switch (problem.code) {
      case 'not_ready':
        return words.problem.not_ready(account(problem.accountId)?.name ?? '');
      case 'needs_media':
      case 'video_only':
      case 'no_documents':
        return words.problem[problem.code](list(problem.networks));
      case 'too_long':
      case 'title_too_long':
        return words.problem[problem.code](nameOf(problem.network), problem.over);
      case 'title_needed':
        return words.problem.title_needed(nameOf(problem.network));
      case 'audience_needed':
        return words.problem.audience_needed(nameOf(account(problem.accountId)?.network ?? ''));
      case 'too_many_pictures':
        return words.problem.too_many_pictures(nameOf(problem.network), problem.most);
      case 'video_too_long':
        return words.problem.video_too_long(nameOf(problem.network), problem.seconds);
      default:
        return words.problem[problem.code];
    }
  }

  /** The sentence of each problem, for the screen. */
  problemWords(): string[] {
    return this.state.problems.map((problem) => this.wordsOf(problem));
  }

  /** The sentence that says how the post repeats, or null when it goes out once. */
  repeatSentence(): string | null {
    const { draft } = this.state;
    if (draft.preset === 'once') return null;
    return draft.days.length > 0 ? sentenceOf(draft, this.manager.strings) : null;
  }

  /**
   * Sends the post. A second press while the first is on its way does
   * nothing, and a retry after a failure carries the same request id, so the
   * host can tell it is the same post.
   */
  async send(mode: 'plan' | 'now'): Promise<boolean> {
    if (this.state.sending) return false;
    const { manager } = this;
    const words = manager.strings;
    const draft = this.settled();
    const problems = problemsOf(draft, { accounts: this.accounts, rules: this.state.rules, now: manager.now(), mode });
    // What stops the post is said once, in the form, where the fields to fix are.
    if (problems[0]) return this.patch({ problems }), false;
    this.patch({ sending: true, problems: [] });
    try {
      const made: SocialPost[] = [];
      const editPost = manager.client.editPost?.bind(manager.client);
      if (draft.postId && editPost) {
        const plan = sendPlan({ ...draft, preset: 'once' }, this.accounts, manager.timeZone, 'plan', '', manager.now());
        const input = plan.posts[0];
        if (!input) throw new ClientError('failed', 'Nothing to save.');
        const before = manager.getState().posts.data.find((post) => post.id === draft.postId);
        made.push(await withDeadline(editPost(draft.postId, editOf(before, input))));
        const when = dateOfField(draft.when);
        for (const post of made) manager.putPost(post, true);
        if (when && before?.publishAt && Date.parse(before.publishAt) !== when.getTime() && !draft.scheduleId) await manager.retime(draft.postId, when, false);
        manager.say(words.postSaved);
        this.finish('saved', made);
        return true;
      }
      const sentence = this.repeatSentence();
      const plan = sendPlan(draft, this.accounts, manager.timeZone, mode, words.repeatOf(headlineOf(draft).slice(0, 40) || words.post), manager.now());
      const scheduleId = await this.scheduleFor(plan.schedule);
      if (plan.schedule && !scheduleId) return this.patch({ sending: false }), false;
      for (const [index, entry] of plan.posts.entries()) {
        const input = index === 0 && scheduleId ? { ...entry, scheduleId } : entry;
        const answer = await withDeadline(manager.client.createPost(input));
        manager.putPost(answer.post, index === 0);
        if (answer.repeated && differsFrom(answer.post, input)) return this.alreadyMade(answer.post), false;
        made.push(answer.post);
      }
      const first = made[0];
      const repeats = sentence !== null && scheduleId !== null;
      if (mode === 'now') manager.say(words.sendingTo(draft.accountIds.length));
      else if (repeats) manager.say(words.untilStop(sentence));
      // A draft the post came from is deleted there, once the Undo it offers has gone.
      else if (first) manager.announcePlanned(first, (first.publishAt ? new Date(first.publishAt) : dateOfField(draft.when)) ?? manager.now(), draft.draftId);
      if (draft.draftId && (mode === 'now' || repeats || !first)) void manager.removeDraft(draft.draftId);
      this.finish(mode === 'now' ? 'posted' : 'planned', made);
      return true;
    } catch (error) {
      this.patch({ sending: false });
      // A schedule made for a repeat is kept for the next try. After a refusal
      // the next try starts clean, so the schedule is taken back.
      const held = this.state.draft.madeSchedule;
      if (held && error instanceof ClientError && error.kind === 'refused') {
        manager.dropSchedule(held.id);
        this.remember(null);
      }
      manager.failed(error, 'send', ['posts']);
      return false;
    }
  }

  /**
   * The draft as it is sent. A post that fills a free time of a schedule is
   * put in the schedule only when that time is the first one nothing waits
   * for, as a host fills that one. A later time is sent as the post's own.
   */
  private settled(): ComposerDraft {
    const { draft } = this.state;
    if (!draft.scheduleId || draft.postId) return draft;
    const state = this.manager.getState();
    const line = state.schedules.data.find((entry) => entry.id === draft.scheduleId);
    return settleSlot(draft, line ? nextQueueTime(line, state.posts.data, this.manager.now()) : null);
  }

  private remember(madeSchedule: ComposerDraft['madeSchedule']): void {
    this.patch({ draft: { ...this.state.draft, madeSchedule } }, false);
    this.keepNow();
  }

  /**
   * The schedule a repeat goes into. One that an earlier try made is used
   * again while the repeat is the same, so a retry never makes a second one;
   * when the repeat has changed or was taken off, the old one is taken back.
   */
  private async scheduleFor(wanted: ScheduleInput | null): Promise<string | null> {
    const held = this.state.draft.madeSchedule;
    const from = wanted ? JSON.stringify(wanted) : null;
    if (held && held.from === from) return held.id;
    if (held) {
      this.manager.dropSchedule(held.id);
      this.remember(null);
    }
    if (!wanted || from === null) return null;
    const schedule = await this.manager.createSchedule(wanted, false);
    // Remembered before the post is sent, so a failure from here on cannot lose it.
    if (schedule) this.remember({ id: schedule.id, from });
    return schedule?.id ?? null;
  }

  /**
   * The host answered with a post it made from this request before, and what
   * is written here is no longer what it holds: the first answer was lost and
   * the person went on writing. Nothing is sent twice. While the post can
   * still be changed it is opened for editing with the words of now, so one
   * press on Save brings it up to date.
   */
  private alreadyMade(post: SocialPost): void {
    const { manager } = this;
    const held = this.state.draft.madeSchedule;
    if (held && post.scheduleId !== held.id) manager.dropSchedule(held.id);
    const editable = manager.can.edit && isOpen(post);
    const draft = { ...this.state.draft, madeSchedule: null };
    this.patch({ sending: false, draft: editable ? { ...draft, postId: post.id, preset: 'once', days: [], times: [], scheduleId: post.scheduleId } : draft }, false);
    manager.say(editable ? manager.strings.alreadyMadeEdit : manager.strings.alreadyMade, { tone: 'bad' });
  }

  private finish(outcome: ComposerOutcome, posts: SocialPost[]): void {
    this.forget();
    // The key is cleared first, so nothing written by the listeners below can bring the sent post back.
    this.state = { ...this.state, sending: false, draft: { ...this.state.draft, postId: this.state.draft.postId ?? 'sent', requestId: newRequestId() } };
    this.options.onDone?.(outcome, posts);
  }

  /** Puts the post with the drafts and closes. */
  async saveAsDraft(): Promise<boolean> {
    const { manager } = this;
    if (this.state.sending || !manager.can.drafts) return false;
    // Only a file that has arrived is in a draft. Saving over one that has not would drop it without a word.
    const { files } = this.state.draft;
    const failed = files.find((file) => file.state === 'failed');
    // One that waited for an account is uploaded now, and the person is asked to wait for it.
    const held = files.some((file) => file.state === 'held');
    if (held) this.sendHeld();
    const waiting = held || files.some((file) => file.state === 'uploading') ? manager.strings.problem.uploading : failed ? manager.strings.fileNotSaved(failed.name) : null;
    if (waiting) return manager.say(waiting, { tone: 'bad' }), false;
    const input = savedOfDraft(this.state.draft);
    // A host refuses a draft that holds nothing.
    if (input.text.trim() === '' && input.title.trim() === '' && input.link.trim() === '' && input.files.length === 0) return manager.say(manager.strings.nothingToSave, { tone: 'bad' }), false;
    this.patch({ sending: true });
    const saved = await manager.saveDraft(input);
    if (!saved) return this.patch({ sending: false }), false;
    manager.say(manager.strings.savedToDrafts);
    this.finish('draft', []);
    return true;
  }
}
