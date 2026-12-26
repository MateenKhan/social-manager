import {
  type AccountPage,
  type ActivityEntry,
  ClientError,
  type Draft,
  type MediaFile,
  type NetworkId,
  type NetworkPost,
  type Notices,
  type PostTarget,
  type Schedule,
  type SocialAccount,
  type SocialClient,
  type SocialPost,
} from '@jugaaadi/social-manager/client';

/**
 * A client that keeps everything in the page's memory, with a sample
 * business. It reaches no server and no network: connecting, posting and
 * uploading only change the sample. A reload starts again.
 */
export interface DemoClient extends SocialClient {
  /** What the "connection" does: `delay` in milliseconds before each answer, `offline` to refuse them all. */
  net: { delay: number; offline: boolean };
  /** Stands in for a network's login page: marks the account as connected. */
  finishConnect(url: string): void;
}

const BRAND = 'Example Studio';
const PERSON = 'Sample Person';
const PROFILES: Record<string, { name?: string; handle: string; followers: number | null; following?: number; posts?: number; views?: number; likes?: number; bio: string }> = {
  instagram: { handle: '@example', followers: 8240, following: 312, posts: 146, bio: 'Wardrobes and storage, drawn in 3D and cut to the millimetre.' },
  youtube: { handle: '@example', followers: 12500, views: 1200000, posts: 64, bio: 'Short films of furniture, from drawing to room.' },
  tiktok: { handle: '@example', followers: 5310, likes: 48200, posts: 37, bio: 'Wardrobes opening, closing and going together.' },
  facebook: { handle: 'Page', followers: 3120, bio: 'Made to measure wardrobes and storage.' },
  pinterest: { handle: 'example', followers: 2480, posts: 210, bio: 'Wardrobe ideas by size and colour.' },
  linkedin_page: { handle: 'Company Page', followers: 940, bio: 'A made-up studio for this demo.' },
  linkedin: { name: PERSON, handle: 'Personal profile', followers: null, bio: '' },
  threads: { handle: '@example', followers: null, bio: 'Notes from the workshop.' },
  x: { handle: '@example', followers: 1060, bio: 'Furniture, drawings and prices.' },
};
/** Every link of the demo goes here, never to a real profile. */
const PLACE = 'https://example.com';
const NETWORKS: NetworkId[] = ['youtube', 'instagram', 'facebook', 'tiktok', 'linkedin', 'linkedin_page', 'pinterest', 'threads', 'x'];
const WALL: [picture: string, words: string, likes: number, comments: number, views: number, seconds: number][] = [
  ['glass', 'Black frame, clear glass', 1204, 38, 14200, 42],
  ['archc', 'An arch cut into two doors', 986, 21, 9870, 78],
  ['open', 'Open shelves above, drawers below', 486, 12, 4310, 58],
  ['blushc', 'Brass, set flush', 731, 16, 7204, 31],
  ['steel', 'A cabinet for the balcony', 342, 9, 2950, 125],
  ['slide', 'Sliding doors for a narrow bedroom', 655, 14, 6118, 104],
  ['mirror', 'A full mirror on one door', 418, 11, 3740, 36],
  ['glassc', 'Smoked drawers behind glass', 890, 27, 8660, 49],
  ['kids', 'A wardrobe children can reach', 290, 7, 1905, 72],
  ['openc', 'How deep should a drawer be?', 377, 10, 2260, 55],
  ['blush', 'Two doors, one round handle', 512, 13, 4480, 40],
  ['arch', 'One sheet each side', 604, 18, 5020, 62],
];
const WIDE: Record<string, string> = { archc: 'arch', glassc: 'glass', openc: 'open', blushc: 'blush', steelc: 'steel' };

const HOUR = 3_600_000;
const MINUTE = 60_000;
const dayHour = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}-${date.getHours()}`;
/** The hours the sample schedules use, kept clear of single posts so no hour of the plan is crowded. */
const SCHEDULE_HOURS = [9, 11, 19];

function picture(name: string, kind: MediaFile['kind'] = 'image'): MediaFile {
  const base = { id: `file-${name}-${kind}`, name: `${name}.jpg`, mime: 'image/jpeg', size: 48_000, preview: `m/${name}.svg`, thumb: `m/${WIDE[name] ?? name}-w.svg`, width: 560, height: 840, seconds: null, pages: null };
  if (kind === 'video') return { ...base, kind, name: `${name}.webm`, mime: 'video/webm', size: 5_200_000, source: 'm/film.webm', width: 360, height: 640, seconds: 6 };
  if (kind === 'document') return { ...base, kind, name: `${name}.pdf`, mime: 'application/pdf', size: 880_000, pages: 6 };
  return { ...base, kind };
}

function account(network: NetworkId): SocialAccount {
  const profile = PROFILES[network];
  return { id: network, network, name: profile?.name ?? BRAND, handle: profile?.handle ?? null, picture: network === 'linkedin' ? 'm/face.svg' : 'm/mark.svg', followers: profile?.followers ?? null, ready: network !== 'facebook', problem: network === 'facebook' ? 'Facebook signed you out.' : null, url: `${PLACE}/${network}` };
}

type Trouble = { status: PostTarget['status']; problem: string; nextTryIn?: number };

interface Sample {
  /** A day and a time of day, for days other than today... */
  days?: number;
  minutes?: number;
  /** ...or hours from now, so a post of today is in the past or in the future whatever the hour is. */
  hours?: number;
  picture: string;
  words: string;
  to: NetworkId[];
  posted?: boolean;
  kind?: MediaFile['kind'];
  results?: [number, number, number];
  scheduleId?: string;
  timed?: boolean;
  /** What went wrong on single networks. */
  trouble?: Partial<Record<NetworkId, Trouble>>;
}

/**
 * The sample, placed around `now`: what went out lies before it, what waits
 * lies after it, at whatever hour of the day the page is opened.
 */
export function sampleData(many: number, now: Date) {
  const at = (days: number, minutes: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 0, minutes);
  const weekday = (days: number) => ((at(days, 0).getDay() + 6) % 7) + 1;
  const taken = new Set<string>();
  // The nearest free hour, looking away from now, on the half hour.
  const place = (wanted: Date, past: boolean): Date => {
    const step = past ? -HOUR : HOUR;
    let date = new Date(Math.round(wanted.getTime() / (30 * MINUTE)) * 30 * MINUTE);
    while (taken.has(dayHour(date)) || (!past && SCHEDULE_HOURS.includes(date.getHours()))) date = new Date(date.getTime() + step);
    taken.add(dayHour(date));
    return date;
  };
  let count = 0;
  const make = (sample: Sample): SocialPost => {
    count += 1;
    const past = sample.posted === true;
    const wanted = sample.hours !== undefined ? new Date(now.getTime() + sample.hours * HOUR) : at(sample.days ?? 0, sample.minutes ?? 0);
    const when = sample.timed ? wanted : place(wanted, past);
    const queued = Boolean(sample.scheduleId) && !sample.timed;
    return {
      id: `p${count}`,
      text: sample.words,
      title: null,
      link: null,
      files: sample.picture ? [picture(sample.picture, sample.kind)] : [],
      targets: sample.to.map((network) => {
        const trouble = sample.trouble?.[network];
        const up = past && !trouble;
        return {
          accountId: network,
          network,
          accountName: PROFILES[network]?.name ?? BRAND,
          status: trouble?.status ?? (past ? 'posted' : 'waiting'),
          options: {},
          url: up ? `${PLACE}/${network}/p${count}` : null,
          problem: trouble?.problem ?? null,
          nextTryAt: trouble?.nextTryIn ? new Date(now.getTime() + trouble.nextTryIn * MINUTE).toISOString() : null,
        };
      }),
      publishAt: queued ? null : when.toISOString(),
      scheduleId: sample.scheduleId ?? null,
      order: queued ? count : null,
      createdAt: new Date(when.getTime() - 6 * 24 * HOUR).toISOString(),
      results: sample.results ? { likes: sample.results[0], comments: sample.results[1], views: sample.results[2] } : null,
    };
  };
  const posts = (
    [
      { days: 1, minutes: 660, picture: 'mirror', words: 'A full mirror on one door', to: ['instagram', 'pinterest'], scheduleId: 'once-more', timed: true },
      { days: -1, minutes: 1080, picture: 'glass', words: 'Black frame, clear glass', to: ['instagram', 'youtube', 'tiktok'], posted: true, kind: 'video', results: [1204, 38, 14200], trouble: { tiktok: { status: 'unsure', problem: 'TikTok did not answer after the video was sent.' } } },
      { days: -1, minutes: 540, picture: 'steel', words: 'A cabinet for the balcony', to: ['facebook'], posted: true, trouble: { facebook: { status: 'failed', problem: 'Facebook signed you out.' } } },
      { hours: -3, picture: 'open', words: 'Open shelves above, drawers below', to: ['instagram', 'pinterest'], posted: true, results: [486, 12, 3100], trouble: { pinterest: { status: 'waiting', problem: 'Pinterest is busy. Try 3 of 7.', nextTryIn: 25 } } },
      { hours: -6, picture: 'arch', words: 'One sheet each side', to: ['instagram', 'linkedin_page', 'linkedin'], posted: true, results: [986, 21, 7200] },
      { hours: 2, picture: 'archc', words: 'An arch cut into two doors', to: ['youtube', 'instagram', 'tiktok'], kind: 'video' },
      { picture: 'blush', words: 'Two doors, one round handle', to: ['instagram', 'facebook', 'pinterest'], scheduleId: 'morning' },
      { days: 2, minutes: 990, picture: '', words: 'What size of wardrobe fits a 10 ft wall? Our answer in three lines.', to: ['linkedin', 'facebook'] },
      { days: 3, minutes: 780, picture: 'kit', words: 'Price guide: what a glass front adds', to: ['linkedin', 'linkedin_page'], kind: 'document' },
      { picture: 'slide', words: 'Sliding doors for a narrow bedroom', to: ['instagram', 'facebook', 'pinterest'], scheduleId: 'morning' },
      { days: 4, minutes: 1110, picture: 'openc', words: 'How deep should a drawer be?', to: ['youtube', 'tiktok'], kind: 'video' },
      { days: 5, minutes: 840, picture: 'kids', words: 'A wardrobe children can reach', to: ['instagram', 'pinterest'] },
      { days: -2, minutes: 600, picture: 'blushc', words: 'Brass, set flush', to: ['instagram', 'pinterest'], posted: true, results: [731, 16, 5000] },
      { days: -3, minutes: 1110, picture: 'glassc', words: 'Smoked drawers behind glass', to: ['instagram', 'tiktok'], posted: true, kind: 'video', results: [655, 14, 6100] },
      { days: -5, minutes: 660, picture: 'steelc', words: 'Hinges that take the rain', to: ['pinterest', 'linkedin_page', 'linkedin'], posted: true, results: [204, 6, 1400] },
    ] satisfies Sample[]
  ).map(make);
  // For looking at a long list: ?many=300 adds that many older posts.
  for (let index = 0; index < many; index += 1) {
    const from = WALL[index % WALL.length];
    if (from) posts.push(make({ days: -7 - index, minutes: 540 + (index % 9) * 60, picture: from[0], words: `${from[1]} (${index + 1})`, to: ['instagram', 'pinterest'], posted: true, results: [from[2], from[3], from[4]] }));
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const schedules: Schedule[] = [
    { id: 'morning', name: 'Morning wardrobes', days: [1, 3, 5, 6], times: ['09:00'], timeZone: zone, paused: false, repeat: true, accountIds: ['instagram', 'facebook', 'pinterest'] },
    { id: 'evening', name: 'Evening films', days: [2, 4, 7], times: ['19:00'], timeZone: zone, paused: false, repeat: false, accountIds: ['youtube', 'tiktok'] },
    { id: 'once-more', name: 'A full mirror on one door', days: [...new Set([weekday(1), weekday(3)])].sort(), times: ['11:00'], timeZone: zone, paused: false, repeat: true, accountIds: ['instagram', 'pinterest'], single: true },
  ];
  const draft = (id: string, name: string, words: string, to: NetworkId[], kind?: MediaFile['kind']): Draft => ({ id, text: words, title: '', link: '', files: [picture(name, kind)], accountIds: to, updatedAt: new Date(now.getTime() - 20 * HOUR).toISOString(), filesKeptUntil: new Date(now.getTime() + (id === 'd4' ? 3 : 29) * 24 * HOUR).toISOString() });
  const drafts = [
    draft('d1', 'steelc', 'Handles that line up', ['instagram']),
    draft('d2', 'glassc', 'Light inside a black cabinet', ['instagram', 'tiktok'], 'video'),
    draft('d3', 'arch', 'From drawing to door in five days', ['youtube'], 'video'),
    draft('d4', 'blushc', 'Pick the handle first', ['instagram', 'pinterest']),
  ];
  return { accounts: NETWORKS.filter((network) => network !== 'threads' && network !== 'x').map(account), posts, schedules, drafts, activity: happenings(posts, now), notices: { failed: true, posted: false } as Notices };
}

/**
 * What happened, one entry for each try of each post on each network, as a
 * server would log it, and one account that needs connecting again.
 */
function happenings(posts: readonly SocialPost[], now: Date): ActivityEntry[] {
  let number = 4800;
  const entries: ActivityEntry[] = [];
  for (const post of posts) {
    const at = post.publishAt ? new Date(post.publishAt) : null;
    if (!at || at > now) continue;
    for (const target of post.targets) {
      const later = (minutes: number) => new Date(Math.min(now.getTime(), at.getTime() + minutes * MINUTE)).toISOString();
      const say = (kind: ActivityEntry['kind'], minutes: number, tries: number, message: string, open = false) => {
        number += 3;
        entries.push({ id: `${post.id}-${target.accountId}-${tries}`, at: later(minutes), kind, network: target.network, accountId: target.accountId, accountName: target.accountName, postId: post.id, message, reason: open ? target.problem : null, nextTryAt: open ? (target.nextTryAt ?? null) : null, tries, needsLook: kind !== 'posted', reference: `SM-${number}` });
      };
      if (target.status === 'posted') say('posted', 1, 1, 'Sent. It is up.');
      else if (target.status === 'unsure') say('unsure', 2, 1, 'Sent. No answer came back.', true);
      else if (target.status === 'failed') say('failed', 1, 1, 'Refused: the account is signed out.', true);
      else {
        say('retrying', 1, 1, 'Sent. The network was busy.');
        say('retrying', 6, 2, 'Tried again. Still busy.');
        say('retrying', 21, 3, 'Tried again. Still busy.', true);
      }
    }
  }
  const ends = new Date(now.getTime() + 6 * 24 * HOUR).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  const told = new Date(now.getTime() - 26 * HOUR).toISOString();
  entries.push({ id: 'linkedin-ends', at: told, kind: 'reconnect', network: 'linkedin', accountId: 'linkedin', accountName: PERSON, postId: null, message: `The permission of LinkedIn ends on ${ends}. Connect again before then.`, reason: 'LinkedIn does not let anyone renew it for you.', nextTryAt: null, tries: 1, needsLook: true, reference: 'SM-4790' });
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

function wallOf(network: NetworkId, from: number, to: number, now: Date): NetworkPost[] {
  return WALL.slice(from, to).map(([name, words, likes, comments, views, seconds], index) => {
    const film = network === 'youtube';
    const feed = !['instagram', 'tiktok', 'youtube', 'pinterest'].includes(network);
    return {
      id: `${network}-${name}`,
      kind: film || network === 'tiktok' ? 'video' : network === 'pinterest' ? 'pin' : 'photo',
      text: words,
      picture: film || feed ? `m/${WIDE[name] ?? name}-w.svg` : `m/${name}.svg`,
      url: `${PLACE}/${network}/${name}`,
      at: new Date(now.getTime() - (1 + (from + index) * 2) * 24 * HOUR).toISOString(),
      likes,
      comments,
      views: film || network === 'tiktok' ? views : null,
      seconds: film ? seconds : null,
    };
  });
}

export function createDemoClient(options: { many?: number; now?: Date; empty?: boolean } = {}): DemoClient {
  const start = options.now ?? new Date();
  const data = sampleData(options.many ?? 0, start);
  // A person who has connected nothing yet: every network is offered and nothing else is there.
  if (options.empty) Object.assign(data, { accounts: [], posts: [], schedules: [], drafts: [], activity: [] });
  const net = { delay: 250, offline: false };
  const blobs = new Map<string, string>();
  let made = 0;
  const id = (prefix: string) => `${prefix}-new-${(made += 1)}`;

  const answer = async <T>(value: () => T, signal?: AbortSignal): Promise<T> => {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, net.delay);
      signal?.addEventListener('abort', () => (clearTimeout(timer), reject(new DOMException('Aborted', 'AbortError'))), { once: true });
    });
    if (net.offline || !navigator.onLine) throw new ClientError('offline', 'No connection.');
    return structuredClone(value());
  };
  const find = (postId: string) => {
    const post = data.posts.find((entry) => entry.id === postId);
    if (!post) throw new ClientError('refused', 'Not found.', { problems: ['This post is no longer there.'] });
    return post;
  };
  // Marks one account of a post as up, in the post and in the list of what happened.
  const settle = (post: SocialPost, accountId: string, words: string) => {
    const target = post.targets.find((entry) => entry.accountId === accountId);
    if (!target) throw new ClientError('refused', 'Not found.', { problems: ['This post does not go to that account.'] });
    Object.assign(target, { status: 'posted', problem: null, nextTryAt: null, url: `${PLACE}/${target.network}/${post.id}` });
    // The problem is solved: its entries no longer need a look, and a new one says how it ended.
    const before = data.activity.filter((held) => held.postId === post.id && held.accountId === accountId);
    for (const held of before) Object.assign(held, { needsLook: false, nextTryAt: null, reason: null });
    made += 1;
    data.activity.unshift({ id: `${post.id}-${accountId}-settled-${made}`, at: new Date().toISOString(), kind: 'posted', network: target.network, accountId, accountName: target.accountName, postId: post.id, message: words, reason: null, nextTryAt: null, tries: before.length + 1, needsLook: false, reference: before[0]?.reference ?? null });
    return post;
  };
  const files = new Map<string, MediaFile>();
  for (const post of data.posts) for (const file of post.files) files.set(file.id, file);
  for (const draft of data.drafts) for (const file of draft.files) files.set(file.id, file);

  return {
    net,
    finishConnect(url) {
      const network = new URL(url).searchParams.get('network') ?? '';
      const held = data.accounts.find((entry) => entry.network === network);
      if (held) Object.assign(held, { ready: true, problem: null });
      else if (PROFILES[network]) data.accounts.push({ ...account(network), ready: true, problem: null });
      for (const entry of data.activity) if (entry.kind === 'reconnect' && entry.network === network) Object.assign(entry, { needsLook: false, reason: null });
    },

    overview: (signal) => answer(() => ({ networks: NETWORKS.map((network) => ({ id: network, open: true })), accounts: data.accounts }), signal),
    connect: (network) => answer(() => ({ url: `https://example.com/login?network=${encodeURIComponent(network)}` })),
    disconnect: (accountId) =>
      answer(() => {
        data.accounts = data.accounts.filter((entry) => entry.id !== accountId);
      }),
    boards: (_accountId, signal) =>
      answer(
        () => [
          { id: 'wardrobes', name: 'Wardrobes' },
          { id: 'small-rooms', name: 'Small bedrooms' },
          { id: 'handles', name: 'Handles and details' },
        ],
        signal,
      ),
    postingRules: (_accountId, signal) => answer(() => ({ audiences: ['everyone', 'friends', 'only_me'] as const, comments: true, duet: true, stitch: true, maxSeconds: 600 }), signal).then((rules) => ({ ...rules, audiences: [...rules.audiences] })),

    startFile: (file) =>
      answer(() => {
        const stored: MediaFile = { id: id('file'), kind: file.kind, name: file.name, mime: file.mime, size: file.size, preview: null, source: null, width: file.width, height: file.height, seconds: file.seconds, pages: file.pages };
        files.set(stored.id, stored);
        return { file: stored, uploadUrl: 'https://example.com/upload' };
      }),
    // Nothing is sent anywhere: the bytes stay in the page, and the bar fills by the clock.
    uploadFile: (upload, bytes, control) =>
      new Promise<void>((resolve, reject) => {
        const steps = Math.max(4, Math.min(40, Math.round(bytes.size / 400_000)));
        let step = 0;
        const timer = setInterval(() => {
          if (net.offline || !navigator.onLine) return (clearInterval(timer), reject(new ClientError('offline', 'No connection.')));
          step += 1;
          control.onProgress(step / steps);
          if (step < steps) return;
          clearInterval(timer);
          blobs.set(upload.file.id, URL.createObjectURL(bytes));
          resolve();
        }, Math.max(60, net.delay / 2));
        control.signal.addEventListener('abort', () => (clearInterval(timer), reject(new DOMException('Aborted', 'AbortError'))), { once: true });
      }),
    finishFile: (fileId) =>
      answer(() => {
        const stored = files.get(fileId);
        if (!stored) throw new ClientError('failed', 'No such file.');
        const address = blobs.get(fileId) ?? null;
        Object.assign(stored, stored.kind === 'image' ? { preview: address } : stored.kind === 'video' ? { source: address } : {});
        return stored;
      }),

    // The pictures the sample business "already holds", offered beside Upload.
    listFiles: (signal) => answer(() => ['archc', 'glass', 'open', 'blush', 'steel', 'slide', 'mirror', 'kids'].map((name) => picture(name)), signal),

    listPosts: (query, signal) =>
      answer(() => {
        const sorted = [...data.posts].sort((a, b) => (b.publishAt ?? '9').localeCompare(a.publishAt ?? '9'));
        const start = query?.before ? Number(query.before) : 0;
        const page = sorted.slice(start, start + 100);
        return { posts: page, next: start + 100 < sorted.length ? String(start + 100) : null };
      }, signal),
    createPost: (input) =>
      answer(() => {
        const held = data.posts.find((entry) => entry.id === `p-${input.requestId}`);
        if (held) return { post: held, repeated: true };
        const waits = Boolean(input.publishAt || input.scheduleId);
        const post: SocialPost = {
          id: `p-${input.requestId}`,
          text: input.text,
          title: input.title ?? null,
          link: input.link ?? null,
          files: input.fileIds.flatMap((fileId) => files.get(fileId) ?? []),
          targets: input.targets.flatMap((target) => {
            const to = data.accounts.find((entry) => entry.id === target.accountId);
            return to ? [{ accountId: to.id, network: to.network, accountName: to.name, status: waits ? ('waiting' as const) : ('posted' as const), options: target.options ?? {}, url: waits ? null : `${PLACE}/${to.network}`, problem: null }] : [];
          }),
          publishAt: input.publishAt ?? (waits ? null : new Date().toISOString()),
          scheduleId: input.scheduleId ?? null,
          order: input.scheduleId && !input.publishAt ? Date.now() : null,
          createdAt: new Date().toISOString(),
          results: null,
        };
        data.posts.push(post);
        return { post, repeated: false };
      }),
    cancelPost: (postId) =>
      answer(() => {
        find(postId);
        data.posts = data.posts.filter((entry) => entry.id !== postId);
      }),
    retimePost: (postId, publishAt) => answer(() => Object.assign(find(postId), { publishAt })),
    editPost: (postId, edit) =>
      answer(() => {
        const post = find(postId);
        if (edit.text !== undefined) post.text = edit.text;
        if (edit.title !== undefined) post.title = edit.title;
        if (edit.link !== undefined) post.link = edit.link;
        if (edit.fileIds) post.files = edit.fileIds.flatMap((fileId) => files.get(fileId) ?? []);
        return post;
      }),

    listActivity: (query, signal) =>
      answer(() => {
        const from = query?.before ? Number(query.before) : 0;
        const asked = query?.needsLook ? data.activity.filter((entry) => entry.needsLook) : data.activity;
        return { entries: asked.slice(from, from + 30), next: from + 30 < asked.length ? String(from + 30) : null };
      }, signal),
    markActivitySeen: () => answer(() => undefined),
    retryTarget: (postId, accountId) =>
      answer(() => {
        const to = data.accounts.find((entry) => entry.id === accountId);
        if (to && !to.ready) throw new ClientError('refused', 'Signed out.', { problems: [`${to.name} is signed out. Sign in again, then press Send again.`] });
        return settle(find(postId), accountId, 'Sent again by you. It is up.');
      }),
    confirmTarget: (postId, accountId) => answer(() => settle(find(postId), accountId, 'You said it is there.')),
    notices: (signal) => answer(() => data.notices, signal),
    saveNotices: (notices) => answer(() => (data.notices = { ...notices })),

    listDrafts: (signal) => answer(() => data.drafts, signal),
    saveDraft: (input) =>
      answer(() => {
        if (!input.text.trim() && !input.title.trim() && !input.link.trim() && input.files.length === 0) throw new ClientError('refused', 'Empty.', { problems: ['An empty draft is not kept.'] });
        const draft: Draft = { ...input, id: input.id ?? id('draft'), updatedAt: new Date().toISOString(), filesKeptUntil: new Date(Date.now() + 30 * 24 * HOUR).toISOString() };
        data.drafts = [draft, ...data.drafts.filter((entry) => entry.id !== draft.id)];
        return draft;
      }),
    removeDraft: (draftId) =>
      answer(() => {
        data.drafts = data.drafts.filter((entry) => entry.id !== draftId);
      }),

    listSchedules: (signal) => answer(() => data.schedules, signal),
    createSchedule: (input) =>
      answer(() => {
        const schedule: Schedule = { ...input, id: id('schedule'), paused: false };
        data.schedules.push(schedule);
        return schedule;
      }),
    editSchedule: (scheduleId, edit) =>
      answer(() => {
        const schedule = data.schedules.find((entry) => entry.id === scheduleId);
        if (!schedule) throw new ClientError('failed', 'No such schedule.');
        return Object.assign(schedule, edit);
      }),
    deleteSchedule: (scheduleId) =>
      answer(() => {
        const waiting = data.posts.filter((post) => post.scheduleId === scheduleId && post.targets.some((target) => target.status === 'waiting'));
        data.posts = data.posts.filter((post) => !waiting.includes(post));
        data.schedules = data.schedules.filter((entry) => entry.id !== scheduleId);
        return { cancelled: waiting.length };
      }),
    orderSchedule: (_scheduleId, postIds) =>
      answer(() => {
        postIds.forEach((postId, index) => Object.assign(find(postId), { order: index }));
      }),

    accountPage: (accountId, after, signal) =>
      answer((): AccountPage => {
        const held = data.accounts.find((entry) => entry.id === accountId);
        const profile = PROFILES[held?.network ?? ''];
        if (!held || !profile) throw new ClientError('failed', 'No such account.');
        const from = after ? Number(after) : 0;
        const quiet = held.network === 'linkedin' || held.network === 'threads';
        return {
          profile: { name: held.name, handle: profile.handle, picture: held.picture ?? null, bio: profile.bio || null, followers: profile.followers, following: profile.following ?? null, posts: profile.posts ?? null, views: profile.views ?? null, likes: profile.likes ?? null, url: `${PLACE}/${held.network}` },
          posts: quiet ? [] : wallOf(held.network, from, from + 9, start),
          next: !quiet && from + 9 < WALL.length ? String(from + 9) : null,
          note: held.network === 'linkedin' ? 'LinkedIn does not share the posts of a personal profile. Only posts sent from here are listed.' : null,
        };
      }, signal),
  };
}
