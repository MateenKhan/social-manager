import {
  type AccountPage,
  type Board,
  ClientError,
  type Draft,
  type DraftInput,
  type MediaFile,
  type MediaKind,
  type PostingRules,
  type PostTarget,
  type Schedule,
  type ScheduleEdit,
  type ScheduleInput,
  type ActivityEntry,
  type ActivityKind,
  type SocialAccount,
  type SocialClient,
  type SocialNetwork,
  type SocialPost,
  type TargetStatus,
} from './types';

export interface FetchClientOptions {
  /** Where the host serves the calls, for example "/api/social". No trailing slash is needed. */
  baseUrl: string;
  /** Defaults to the browser's fetch. Cookies of the same site are sent; no token is ever read or stored. */
  fetch?: typeof fetch;
  /** A call that takes longer is given up as a timeout. Default 10 seconds. */
  timeoutMs?: number;
  /**
   * Calls beyond the basic set. Turn one on only when the server serves it:
   * `retime` is PATCH /posts/:id with { publishAt }, `edit` is PATCH
   * /posts/:id with the changed fields, `drafts` is GET and POST /drafts,
   * PUT and DELETE /drafts/:id, `files` is GET /files, `activity` is GET
   * /activity and POST /activity/seen, `retry` is POST
   * /posts/:id/accounts/:account with { action: "retry" | "is_up" },
   * `notices` is GET and PUT /notices.
   */
  extras?: { retime?: boolean; edit?: boolean; drafts?: boolean; files?: boolean; activity?: boolean; retry?: boolean; notices?: boolean };
}

type Json = Record<string, unknown>;

const STATUS: Record<string, TargetStatus> = {
  queued: 'waiting',
  working: 'sending',
  checking: 'processing',
  published: 'posted',
  failed: 'failed',
  unsure: 'unsure',
  cancelled: 'cancelled',
  paused: 'paused',
};

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const rows = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isRecord) : []);
const words = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
const seg = (value: string) => encodeURIComponent(value);

function kindOfMime(mime: string): MediaKind {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'document';
}

function fileOf(raw: Json): MediaFile {
  const mime = text(raw.mime) ?? 'application/octet-stream';
  return {
    id: String(raw.id ?? ''),
    kind: kindOfMime(mime),
    name: text(raw.name) ?? '',
    mime,
    size: count(raw.size) ?? 0,
    preview: text(raw.preview) ?? text(raw.url),
    thumb: text(raw.thumb),
    source: text(raw.source),
    width: count(raw.width),
    height: count(raw.height),
    seconds: count(raw.seconds),
    pages: count(raw.pages),
  };
}

function targetOf(raw: Json): PostTarget {
  const account = isRecord(raw.account) ? raw.account : {};
  return {
    accountId: String(account.id ?? ''),
    network: String(account.network ?? ''),
    accountName: text(account.name) ?? '',
    status: STATUS[String(raw.status)] ?? 'waiting',
    options: isRecord(raw.options) ? raw.options : {},
    url: text(raw.url),
    problem: text(raw.error) ?? text(raw.note),
    nextTryAt: text(raw.nextTryAt),
  };
}

type FileReader = (raw: Json, document?: boolean) => MediaFile;

function postOf(raw: Json, file: FileReader): SocialPost {
  const files = rows(raw.files).map((entry) => file(entry));
  if (isRecord(raw.document)) files.push(file(raw.document, true));
  const line = isRecord(raw.line) ? raw.line : null;
  const results = isRecord(raw.results) ? raw.results : null;
  return {
    id: String(raw.id ?? ''),
    text: text(raw.text) ?? '',
    title: text(raw.title),
    link: text(raw.link),
    files,
    targets: rows(raw.targets).map(targetOf),
    publishAt: text(raw.publishAt),
    scheduleId: line ? String(line.id ?? '') : null,
    order: count(raw.order),
    createdAt: text(raw.createdAt) ?? new Date(0).toISOString(),
    results: results ? { likes: count(results.likes), comments: count(results.comments), views: count(results.views) } : null,
  };
}

function scheduleOf(raw: Json): Schedule {
  return {
    id: String(raw.id ?? ''),
    name: text(raw.name) ?? '',
    timeZone: text(raw.timeZone) ?? 'UTC',
    days: Array.isArray(raw.days) ? raw.days.filter((day): day is number => typeof day === 'number') : [],
    times: words(raw.times),
    paused: raw.paused === true,
    repeat: raw.repeat === true,
    accountIds: words(raw.accountIds),
    single: raw.single === true,
  };
}

function draftOf(raw: Json, file: FileReader): Draft {
  return {
    id: String(raw.id ?? ''),
    text: text(raw.text) ?? '',
    title: text(raw.title) ?? '',
    link: text(raw.link) ?? '',
    files: rows(raw.files).map((entry) => file(entry)),
    accountIds: words(raw.accountIds),
    updatedAt: text(raw.updatedAt) ?? new Date(0).toISOString(),
    filesKeptUntil: text(raw.filesKeptUntil),
  };
}

const ACTIVITY: readonly ActivityKind[] = ['posted', 'retrying', 'failed', 'unsure', 'reconnect'];

function activityOf(raw: Json): ActivityEntry {
  const account = isRecord(raw.account) ? raw.account : {};
  const kind = ACTIVITY.find((entry) => entry === raw.kind) ?? 'failed';
  return {
    id: String(raw.id ?? ''),
    at: text(raw.at) ?? new Date(0).toISOString(),
    kind,
    network: String(raw.network ?? account.network ?? ''),
    accountId: text(raw.accountId) ?? text(account.id),
    accountName: text(raw.accountName) ?? text(account.name) ?? '',
    postId: text(raw.postId),
    message: text(raw.sentence) ?? text(raw.message) ?? '',
    reason: text(raw.reason),
    nextTryAt: text(raw.nextTryAt),
    tries: typeof raw.tries === 'number' && raw.tries > 0 ? raw.tries : 1,
    ...(typeof raw.needsLook === 'boolean' ? { needsLook: raw.needsLook } : {}),
    reference: text(raw.reference),
  };
}

function refusal(status: number, body: Json): ClientError {
  const details = isRecord(body.details) ? body.details : {};
  const problems = words(details.problems);
  const message = text(body.message) ?? text(body.error) ?? `The server answered ${status}.`;
  const reference = text(body.reference) ?? text(details.reference);
  const code = text(body.code) ?? text(body.error);
  if (status === 429) return new ClientError('limit', message, { status, problems, reference, code });
  if (status >= 400 && status < 500) return new ClientError('refused', message, { status, problems, reference, code });
  return new ClientError('failed', message, { status, reference, code });
}

/**
 * A client for a server that serves the plain HTTP form: `GET /my`,
 * `POST /connect`, `DELETE /accounts/:id`, `GET /accounts/:id/boards`,
 * `/rules` and `/page`, `POST /files` and `POST /files/:id`, `GET` and
 * `POST /posts`, `DELETE /posts/:id`, `GET` and `POST /lines`, `PUT` and
 * `DELETE /lines/:id`, `POST /lines/:id/order`. docs/http.md lists the bodies.
 */
export function createFetchClient(options: FetchClientOptions): SocialClient {
  const base = options.baseUrl.replace(/\/+$/, '');
  const send = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? 10_000;
  const extras = options.extras ?? {};
  const kinds = new Map<string, MediaKind>();

  // A server that takes a document apart from the pictures must be told which
  // file is one when the post is sent, and a post names its files by id alone.
  // So the kind of every file read here is remembered: from an upload, a post,
  // a draft or the library.
  const file: FileReader = (raw, document = false) => {
    const read = fileOf(raw);
    const kind = document ? 'document' : (kinds.get(read.id) ?? read.kind);
    if (read.id && (document || text(raw.mime))) kinds.set(read.id, kind);
    return kind === read.kind ? read : { ...read, kind };
  };
  const post = (raw: unknown) => postOf(isRecord(raw) ? raw : {}, file);
  const draft = (raw: unknown) => draftOf(isRecord(raw) ? raw : {}, file);

  async function call(method: string, path: string, body?: unknown, outer?: AbortSignal): Promise<Json> {
    const control = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      control.abort();
    }, timeoutMs);
    const stop = () => control.abort();
    outer?.addEventListener('abort', stop, { once: true });
    try {
      const answer = await send(base + path, {
        method,
        // A delete is held back while Undo is offered and sent when the page goes
        // away. Without this the browser drops it with the page, and the post
        // the person deleted would still go out.
        keepalive: method === 'DELETE',
        credentials: 'same-origin',
        signal: control.signal,
        headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const parsed: unknown = answer.status === 204 ? {} : await answer.json().catch(() => ({}));
      const json = isRecord(parsed) ? parsed : {};
      if (!answer.ok) throw refusal(answer.status, json);
      return json;
    } catch (error) {
      if (error instanceof ClientError) throw error;
      if (timedOut) throw new ClientError('timeout', 'The server took too long to answer.');
      if (outer?.aborted) throw error;
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      throw new ClientError(offline ? 'offline' : 'failed', offline ? 'There is no connection.' : 'The server could not be reached.');
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener('abort', stop);
    }
  }

  const scheduleBody = (input: ScheduleEdit): Json => ({ ...input });

  const client: SocialClient = {
    async overview(signal) {
      const raw = await call('GET', '/my', undefined, signal);
      if (raw.available !== true) return { networks: [], accounts: [] };
      const networks: SocialNetwork[] = rows(raw.networks).map((network) => ({ id: String(network.id ?? ''), open: network.open === true, ready: network.ready !== false }));
      const accounts: SocialAccount[] = rows(raw.accounts).map((account) => ({
        id: String(account.id ?? ''),
        network: String(account.network ?? ''),
        name: text(account.name) ?? '',
        handle: text(account.handle),
        picture: text(account.picture),
        followers: count(account.followers),
        ready: account.ready !== false && !text(account.problem),
        problem: text(account.problem),
        url: text(account.url),
      }));
      return { networks, accounts };
    },
    async listPosts(query, signal) {
      const search = new URLSearchParams();
      if (query?.before) search.set('before', query.before);
      if (query?.scheduleId) search.set('line', query.scheduleId);
      const tail = search.toString();
      const raw = await call('GET', `/posts${tail ? `?${tail}` : ''}`, undefined, signal);
      return { posts: rows(raw.posts).map(post), next: text(raw.next) };
    },
    async createPost(input) {
      const documentId = input.documentId ?? input.fileIds.find((id) => kinds.get(id) === 'document');
      const raw = await call('POST', '/posts', {
        requestId: input.requestId,
        text: input.text,
        ...(input.title ? { title: input.title } : {}),
        ...(input.link ? { link: input.link } : {}),
        files: input.fileIds.filter((id) => id !== documentId).map((id) => ({ id })),
        ...(documentId ? { document: documentId } : {}),
        to: input.targets.map((target) => ({ account: target.accountId, options: target.options ?? {} })),
        ...(input.publishAt ? { at: input.publishAt } : {}),
        ...(input.scheduleId ? { line: input.scheduleId } : {}),
      });
      return { post: post(raw.post), repeated: raw.repeated === true };
    },
    connect: async (network, returnTo) => {
      const raw = await call('POST', '/connect', { network, returnTo });
      return { url: text(raw.url) ?? '' };
    },
    disconnect: async (accountId) => {
      await call('DELETE', `/accounts/${seg(accountId)}`);
    },
    boards: async (accountId, signal) => {
      const raw = await call('GET', `/accounts/${seg(accountId)}/boards`, undefined, signal);
      return rows(raw.boards).map((board): Board => ({ id: String(board.id ?? ''), name: text(board.name) ?? '' }));
    },
    postingRules: async (accountId, signal) => {
      const raw = await call('GET', `/accounts/${seg(accountId)}/rules`, undefined, signal);
      const rules = isRecord(raw.rules) ? raw.rules : {};
      return {
        audiences: words(rules.audiences) as PostingRules['audiences'],
        comments: rules.comments !== false,
        duet: rules.duet !== false,
        stitch: rules.stitch !== false,
        maxSeconds: count(rules.maxSeconds),
      };
    },
    startFile: async (file) => {
      const { kind, ...fields } = file;
      const body = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
      const raw = await call('POST', '/files', body);
      const stored = fileOf(isRecord(raw.file) ? raw.file : {});
      if (stored.id) kinds.set(stored.id, kind);
      return { file: { ...stored, kind }, uploadUrl: text(raw.uploadUrl) ?? '' };
    },
    finishFile: async (fileId) => {
      const raw = await call('POST', `/files/${seg(fileId)}`, {});
      return file(isRecord(raw.file) ? raw.file : {});
    },
    fileLink: async (fileId) => {
      const raw = await call('GET', `/files/${seg(fileId)}`);
      return file(isRecord(raw.file) ? raw.file : {});
    },
    cancelPost: async (postId) => {
      await call('DELETE', `/posts/${seg(postId)}`);
    },
    listSchedules: async (signal) => rows((await call('GET', '/lines', undefined, signal)).lines).map(scheduleOf),
    createSchedule: async (input: ScheduleInput) => {
      const raw = await call('POST', '/lines', scheduleBody(input));
      const line = isRecord(raw.line) ? raw.line : {};
      const made = scheduleOf(line);
      // A server that does not keep these still gets a schedule that knows them for this visit.
      return { ...made, accountIds: Array.isArray(line.accountIds) ? made.accountIds : input.accountIds, single: typeof line.single === 'boolean' ? made.single : input.single === true };
    },
    editSchedule: async (scheduleId, edit) => {
      const raw = await call('PUT', `/lines/${seg(scheduleId)}`, scheduleBody(edit));
      return scheduleOf(isRecord(raw.line) ? raw.line : {});
    },
    deleteSchedule: async (scheduleId) => {
      const raw = await call('DELETE', `/lines/${seg(scheduleId)}`);
      return { cancelled: count(raw.cancelled) ?? 0 };
    },
    orderSchedule: async (scheduleId, postIds) => {
      await call('POST', `/lines/${seg(scheduleId)}/order`, { posts: postIds });
    },
    accountPage: async (accountId, after, signal): Promise<AccountPage> => {
      const raw = await call('GET', `/accounts/${seg(accountId)}/page${after ? `?after=${seg(after)}` : ''}`, undefined, signal);
      const profile = isRecord(raw.profile) ? raw.profile : {};
      return {
        profile: {
          name: text(profile.name),
          handle: text(profile.handle),
          picture: text(profile.picture),
          bio: text(profile.bio),
          followers: count(profile.followers),
          following: count(profile.following),
          posts: count(profile.posts),
          url: text(profile.url),
          views: count(profile.views),
          likes: count(profile.likes),
        },
        posts: rows(raw.posts).map((post) => ({
          id: String(post.id ?? ''),
          kind: (text(post.kind) ?? 'post') as AccountPage['posts'][number]['kind'],
          text: text(post.text),
          picture: text(post.picture),
          url: text(post.url),
          at: text(post.at),
          likes: count(post.likes),
          comments: count(post.comments),
          views: count(post.views),
          seconds: count(post.seconds),
        })),
        next: text(raw.next),
        note: text(raw.postsNote) ?? text(raw.note),
      };
    },
  };

  if (extras.retime) {
    client.retimePost = async (postId, publishAt) => {
      const raw = await call('PATCH', `/posts/${seg(postId)}`, { publishAt });
      return post(raw.post);
    };
  }
  if (extras.edit) {
    client.editPost = async (postId, edit) => {
      const { targets, ...fields } = edit;
      const raw = await call('PATCH', `/posts/${seg(postId)}`, { ...fields, ...(targets ? { targets: targets.map((target) => ({ account: target.accountId, options: target.options ?? {} })) } : {}) });
      return post(raw.post);
    };
  }
  if (extras.files) client.listFiles = async (signal) => rows((await call('GET', '/files', undefined, signal)).files).map((entry) => file(entry));
  if (extras.activity) {
    client.listActivity = async (query, signal) => {
      const asked = [query?.before ? `after=${seg(query.before)}` : '', query?.needsLook ? 'needsLook=1' : ''].filter(Boolean).join('&');
      const raw = await call('GET', `/activity${asked ? `?${asked}` : ''}`, undefined, signal);
      return { entries: rows(raw.events).map(activityOf), next: text(raw.next) };
    };
    // Everything up to now is seen: the server keeps the count, so no list is sent.
    client.markActivitySeen = async () => {
      await call('POST', '/activity/seen', {});
    };
  }
  if (extras.retry) {
    const act = (action: 'retry' | 'is_up') => async (postId: string, accountId: string) => {
      const raw = await call('POST', `/posts/${seg(postId)}/accounts/${seg(accountId)}`, { action });
      return post(raw.post);
    };
    client.retryTarget = act('retry');
    client.confirmTarget = act('is_up');
  }
  if (extras.notices) {
    const noticesOf = (raw: Json) => {
      const held = isRecord(raw.notices) ? raw.notices : raw;
      return { failed: held.failed === true, posted: held.posted === true };
    };
    client.notices = async (signal) => noticesOf(await call('GET', '/notices', undefined, signal));
    client.saveNotices = async (notices) => noticesOf(await call('PUT', '/notices', notices));
  }
  if (extras.drafts) {
    client.listDrafts = async (signal) => rows((await call('GET', '/drafts', undefined, signal)).drafts).map(draft);
    client.saveDraft = async (input: DraftInput) => {
      const { files, id, ...fields } = input;
      for (const held of files) kinds.set(held.id, held.kind);
      const body = { ...fields, fileIds: files.map((held) => held.id) };
      const raw = id ? await call('PUT', `/drafts/${seg(id)}`, body) : await call('POST', '/drafts', body);
      return draft(raw.draft);
    };
    client.removeDraft = async (draftId) => {
      await call('DELETE', `/drafts/${seg(draftId)}`);
    };
  }
  return client;
}
