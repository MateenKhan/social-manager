/**
 * Everything the screens know about the outside world goes through one
 * `SocialClient`. The package holds no server address, no tokens and no
 * knowledge of how a host talks to the networks.
 */

/** The networks the package has rules, words and a logo for. Other ids still work, with plain defaults. */
export type KnownNetwork = 'youtube' | 'instagram' | 'facebook' | 'tiktok' | 'threads' | 'x' | 'linkedin' | 'linkedin_page' | 'pinterest';

export type NetworkId = KnownNetwork | (string & {});

export interface SocialNetwork {
  id: NetworkId;
  /** False when the host does not offer this network yet. It is listed as "Not open yet" and cannot be connected. */
  open: boolean;
  /** False when the host offers the network but has not finished setting it up, so a login would fail. It is listed as "Not open yet" too. Missing means true. */
  ready?: boolean;
}

export interface SocialAccount {
  id: string;
  network: NetworkId;
  name: string;
  handle: string | null;
  /** An https picture. Anything else is ignored and initials are drawn. */
  picture?: string | null;
  /** Null or missing means unknown. Unknown numbers are left out, never shown as 0. */
  followers?: number | null;
  /** False when the network signed the person out and the account must be connected again. */
  ready: boolean;
  /** A sentence for the person, in their language, saying why the account is not ready. */
  problem: string | null;
  /** The https address of the account on its network. With it the screens can say "Look on Instagram". */
  url?: string | null;
}

export interface SocialOverview {
  networks: SocialNetwork[];
  accounts: SocialAccount[];
}

export interface Board {
  id: string;
  name: string;
}

export type Audience = 'everyone' | 'friends' | 'followers' | 'only_me';

/** What one account allows right now. TikTok requires an app to ask before each post. */
export interface PostingRules {
  audiences: Audience[];
  comments: boolean;
  duet: boolean;
  stitch: boolean;
  maxSeconds: number | null;
}

export type Privacy = 'public' | 'unlisted' | 'private';

/** Choices that belong to one account of one post. Every field is optional; a network ignores what it does not use. */
export interface TargetOptions {
  privacy?: Privacy;
  madeForKids?: boolean;
  board?: string;
  audience?: Audience;
  comments?: boolean;
  duet?: boolean;
  stitch?: boolean;
  /** The post promotes a brand, product or service. */
  promotes?: boolean;
  aiMade?: boolean;
}

export type MediaKind = 'image' | 'video' | 'document';

export interface MediaFile {
  id: string;
  kind: MediaKind;
  name: string;
  mime: string;
  size: number;
  /** An https address the browser can show: the picture itself, or a still of a video or document. */
  preview: string | null;
  /** A smaller picture for the board and the lists, where many show at once. Without it the preview is used. */
  thumb?: string | null;
  /** An https address of the video itself, when it can be played. */
  source?: string | null;
  width: number | null;
  height: number | null;
  seconds: number | null;
  pages: number | null;
}

export interface NewFile {
  name: string;
  mime: string;
  size: number;
  kind: MediaKind;
  width: number | null;
  height: number | null;
  seconds: number | null;
  pages: number | null;
}

export interface FileUpload {
  file: MediaFile;
  /** Where the bytes go. The browser sends them straight there with PUT unless `uploadFile` is given. */
  uploadUrl: string;
}

export interface UploadControl {
  onProgress: (share: number) => void;
  signal: AbortSignal;
}

/**
 * `unsure` means the post was sent and the network never answered. It may be
 * there. The screens never send such a post again by themselves: the person
 * looks first and then says "It is there" or "Send again".
 */
export type TargetStatus = 'waiting' | 'sending' | 'processing' | 'posted' | 'failed' | 'unsure' | 'cancelled' | 'paused';

export interface PostTarget {
  accountId: string;
  network: NetworkId;
  /** The account's name when the post was made, so a post still reads right after a disconnect. */
  accountName: string;
  status: TargetStatus;
  options: TargetOptions;
  /** The https address of the post on the network, once it is up. */
  url: string | null;
  /** A sentence for the person about a failure or a delay. */
  problem: string | null;
  /** ISO 8601 instant at which the host tries again by itself. Set only while a send that went wrong waits for its next try. */
  nextTryAt?: string | null;
}

export interface PostResults {
  likes: number | null;
  comments: number | null;
  views: number | null;
}

export interface SocialPost {
  id: string;
  text: string;
  title: string | null;
  link: string | null;
  files: MediaFile[];
  targets: PostTarget[];
  /** ISO 8601 instant. Null while a post waits in a schedule with no time yet. */
  publishAt: string | null;
  scheduleId: string | null;
  /** The place of a waiting post in its schedule, lowest first. Without it the oldest post goes first. */
  order?: number | null;
  createdAt: string;
  /** Missing or null when the host has no numbers. */
  results?: PostResults | null;
}

export interface PostInput {
  /** One id per draft. A host must answer a repeated id with the post it already made. */
  requestId: string;
  text: string;
  title?: string;
  link?: string;
  fileIds: string[];
  /** The one of `fileIds` that is a document such as a PDF, for a host that takes a document apart from pictures. */
  documentId?: string;
  targets: { accountId: string; options?: TargetOptions }[];
  /** ISO 8601 instant. Left out to post now, or when `scheduleId` decides the time. */
  publishAt?: string;
  /**
   * Puts the post in a schedule, which then decides the time: the first one
   * nothing waits for yet. A post for a later time carries `publishAt` instead.
   */
  scheduleId?: string;
}

export interface PostEdit {
  text?: string;
  title?: string | null;
  link?: string | null;
  fileIds?: string[];
  targets?: { accountId: string; options?: TargetOptions }[];
}

export interface PostQuery {
  /** A cursor from the last answer. */
  before?: string;
  scheduleId?: string;
}

export interface PostList {
  posts: SocialPost[];
  next: string | null;
}

/** Days are 1 (Monday) to 7 (Sunday). Times are "HH:MM" on the wall clock of `timeZone`. */
export interface ScheduleRule {
  days: number[];
  times: string[];
  timeZone: string;
}

export interface Schedule extends ScheduleRule {
  id: string;
  name: string;
  paused: boolean;
  /** Start again from the first post when the posts run out. */
  repeat: boolean;
  accountIds: string[];
  /**
   * True for a schedule that exists only to repeat one post. The composer makes
   * these; they are shown on the post, not in the list of schedules.
   */
  single?: boolean;
}

export interface ScheduleInput extends ScheduleRule {
  name: string;
  repeat: boolean;
  accountIds: string[];
  single?: boolean;
}

export type ScheduleEdit = Partial<ScheduleInput & { paused: boolean }>;

/** The unfinished work of the person using the screen. */
export interface Draft {
  id: string;
  text: string;
  title: string;
  link: string;
  files: MediaFile[];
  accountIds: string[];
  updatedAt: string;
  /** For a host that keeps the files of a draft only for a time: when they go. The draft says so in its last days. */
  filesKeptUntil?: string | null;
}

export type DraftInput = Omit<Draft, 'id' | 'updatedAt'> & { id?: string };

export interface NetworkProfile {
  name: string | null;
  handle: string | null;
  picture: string | null;
  bio: string | null;
  followers: number | null;
  following: number | null;
  posts: number | null;
  url: string | null;
  /** All views of the account, where the network counts them. */
  views?: number | null;
  /** All likes of the account, where the network counts them. */
  likes?: number | null;
}

export type NetworkPostKind = 'post' | 'photo' | 'video' | 'short' | 'reel' | 'pin';

export interface NetworkPost {
  id: string;
  kind: NetworkPostKind;
  text: string | null;
  picture: string | null;
  url: string | null;
  at: string | null;
  likes: number | null;
  comments: number | null;
  views: number | null;
  seconds?: number | null;
}

export interface AccountPage {
  profile: NetworkProfile;
  posts: NetworkPost[];
  next: string | null;
  /** A sentence about what the list holds, for example that a network only lists posts sent from this app. */
  note: string | null;
}

export type ActivityKind = 'posted' | 'retrying' | 'failed' | 'unsure' | 'reconnect';

/** One thing that happened to a post on one network, or to an account. */
export interface ActivityEntry {
  id: string;
  /** ISO 8601 instant. */
  at: string;
  kind: ActivityKind;
  network: NetworkId;
  accountId: string | null;
  accountName: string;
  postId: string | null;
  /** What happened at this moment, as a plain sentence for the person. */
  message: string;
  /** The network's own reason, while the problem is open. */
  reason?: string | null;
  /** When the host tries again by itself, for `retrying`. */
  nextTryAt: string | null;
  /**
   * Which try this was, counting from 1. Each try is an entry of its own: the
   * screen joins the entries of one post on one account and lists them as its tries.
   */
  tries: number;
  /** False once the problem is solved. Left out, everything but `posted` needs a look. */
  needsLook?: boolean;
  /** A number the person can give to the host's support, who can find the entry by it. */
  reference: string | null;
}

export interface ActivityQuery {
  /** A cursor from the last answer. */
  before?: string;
  /** Only what still needs the person. A host may ignore it: the screen filters again. */
  needsLook?: boolean;
}

export interface ActivityList {
  entries: ActivityEntry[];
  next: string | null;
}

/** Which emails the person wants about their posts. */
export interface Notices {
  failed: boolean;
  posted: boolean;
}

/**
 * The one interface a host implements. Methods without a question mark are
 * needed by every screen. The others are abilities: when a host leaves one
 * out, the screens hide what depends on it.
 *
 * Every method may reject with a `ClientError`; any other error is shown as a
 * plain failure with a retry.
 */
export interface SocialClient {
  overview(signal?: AbortSignal): Promise<SocialOverview>;
  listPosts(query?: PostQuery, signal?: AbortSignal): Promise<PostList>;
  createPost(input: PostInput): Promise<{ post: SocialPost; repeated: boolean }>;

  /** Answers the address of the network's login page. Without it no Connect button is shown. */
  connect?(network: NetworkId, returnTo: string): Promise<{ url: string }>;
  disconnect?(accountId: string): Promise<void>;
  boards?(accountId: string, signal?: AbortSignal): Promise<Board[]>;
  postingRules?(accountId: string, signal?: AbortSignal): Promise<PostingRules>;

  /** Without `startFile` the composer takes text only. */
  startFile?(file: NewFile): Promise<FileUpload>;
  /** Replaces the plain PUT to `uploadUrl`. */
  uploadFile?(upload: FileUpload, bytes: Blob, control: UploadControl): Promise<void>;
  finishFile?(fileId: string): Promise<MediaFile>;
  /**
   * Files the host already holds for this person, newest first: pictures and
   * films made in the host's own product, or sent before. The composer offers
   * them beside Upload. Without it there is only Upload.
   */
  listFiles?(signal?: AbortSignal): Promise<MediaFile[]>;
  /** A fresh address for a stored file, for hosts whose addresses expire. */
  fileLink?(fileId: string): Promise<MediaFile>;

  /** Without it a waiting post has no Delete. */
  cancelPost?(postId: string): Promise<void>;
  /** Without it posts cannot be dragged or moved to another time. */
  retimePost?(postId: string, publishAt: string): Promise<SocialPost>;
  /** Without it a waiting post has no Edit. */
  editPost?(postId: string, edit: PostEdit): Promise<SocialPost>;

  /** Without all three there is no tray of drafts and no "Save draft". */
  listDrafts?(signal?: AbortSignal): Promise<Draft[]>;
  saveDraft?(draft: DraftInput): Promise<Draft>;
  removeDraft?(draftId: string): Promise<void>;

  /** Without `listSchedules` there are no schedules, no free times on the board and no Repeat. */
  listSchedules?(signal?: AbortSignal): Promise<Schedule[]>;
  createSchedule?(input: ScheduleInput): Promise<Schedule>;
  editSchedule?(scheduleId: string, edit: ScheduleEdit): Promise<Schedule>;
  /** Answers how many waiting posts were cancelled with it. */
  deleteSchedule?(scheduleId: string): Promise<{ cancelled: number }>;
  orderSchedule?(scheduleId: string, postIds: string[]): Promise<void>;

  /** Without it there is no bell and no Activity panel. */
  listActivity?(query?: ActivityQuery, signal?: AbortSignal): Promise<ActivityList>;
  /** Told once each time the person opens Activity, with the entries they then saw. */
  markActivitySeen?(entryIds: string[]): Promise<void>;
  /** Sends a post again on one account, because the person asked. Without it there is no "Try now" and no "Send again". */
  retryTarget?(postId: string, accountId: string): Promise<SocialPost>;
  /** The person looked and the post is on the network. Without it there is no "It is there". */
  confirmTarget?(postId: string, accountId: string): Promise<SocialPost>;
  /** Without both there are no email choices. */
  notices?(signal?: AbortSignal): Promise<Notices>;
  saveNotices?(notices: Notices): Promise<Notices>;

  /** Without it an account has no page of its own. */
  accountPage?(accountId: string, after?: string, signal?: AbortSignal): Promise<AccountPage>;
}

export type ClientErrorKind = 'offline' | 'timeout' | 'refused' | 'limit' | 'failed';

/**
 * `refused` carries sentences for the person in `problems`. `limit` means
 * the host will take no more for now. `offline` and `timeout` get a retry.
 */
export class ClientError extends Error {
  readonly kind: ClientErrorKind;
  readonly problems: string[];
  readonly status: number | null;
  /** A number from the host by which its support can find what went wrong. */
  readonly reference: string | null;
  /** The host's own short name for a refusal, such as "already_started". The words for it are in `strings.refusals`. */
  readonly code: string | null;

  constructor(kind: ClientErrorKind, message: string, detail: { problems?: string[]; status?: number | null; reference?: string | null; code?: string | null } = {}) {
    super(message);
    this.name = 'ClientError';
    this.kind = kind;
    this.problems = detail.problems ?? [];
    this.status = detail.status ?? null;
    this.reference = detail.reference ?? null;
    this.code = detail.code ?? null;
  }
}
