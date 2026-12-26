import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFetchClient } from '../../src/client/fetch-client';
import { ClientError } from '../../src/client/types';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function clientWith(answer: (url: string, init: RequestInit) => Response | Promise<Response>, options = {}) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), method: init.method ?? 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
    return answer(String(input), init);
  });
  return { client: createFetchClient({ baseUrl: '/api/social/', fetch: fetcher as typeof fetch, ...options }), calls };
}

afterEach(() => vi.useRealTimers());

describe('the plain HTTP client', () => {
  it('reads networks and accounts, and treats a problem as not ready', async () => {
    const { client, calls } = clientWith(() =>
      json({ available: true, networks: [{ id: 'instagram', open: true }, { id: 'x', open: false }], accounts: [{ id: 'a1', network: 'instagram', name: 'Example Studio', handle: '@example', ready: true, problem: 'Signed out' }] }),
    );
    const overview = await client.overview();
    expect(calls[0]).toMatchObject({ url: '/api/social/my', method: 'GET' });
    // A network that says nothing about being set up counts as set up.
    expect(overview.networks).toEqual([{ id: 'instagram', open: true, ready: true }, { id: 'x', open: false, ready: true }]);
    expect(overview.accounts[0]).toMatchObject({ id: 'a1', ready: false, problem: 'Signed out', followers: null });
  });

  it('reads whether a network is set up, so a login that would fail is not offered', async () => {
    const { client } = clientWith(() => json({ available: true, networks: [{ id: 'instagram', open: true, ready: false }, { id: 'youtube', open: true, ready: true }], accounts: [] }));
    expect((await client.overview()).networks).toEqual([{ id: 'instagram', open: true, ready: false }, { id: 'youtube', open: true, ready: true }]);
  });

  it('answers nothing to connect when the host says the feature is closed', async () => {
    const { client } = clientWith(() => json({ available: false }));
    expect(await client.overview()).toEqual({ networks: [], accounts: [] });
  });

  it('sends a post in the shape the server takes, with the document apart from the pictures', async () => {
    const { client, calls } = clientWith((url) =>
      url.endsWith('/files')
        ? json({ file: { id: 'doc1', name: 'plan.pdf', mime: 'application/pdf', size: 9 }, uploadUrl: 'https://store.example/put' }, 201)
        : json({ post: { id: 'p1', text: 'Hello', targets: [{ account: { id: 'a1', network: 'linkedin', name: 'Example Studio' }, status: 'queued', options: {} }], line: { id: 'l1', name: 'Morning' } }, repeated: true }, 201),
    );
    await client.startFile?.({ name: 'plan.pdf', mime: 'application/pdf', size: 9, kind: 'document', width: null, height: null, seconds: null, pages: 4 });
    expect(calls[0]?.body).toEqual({ name: 'plan.pdf', mime: 'application/pdf', size: 9, pages: 4 });
    const answer = await client.createPost({ requestId: 'r1', text: 'Hello', fileIds: ['pic1', 'doc1'], targets: [{ accountId: 'a1', options: { privacy: 'public' } }], publishAt: '2026-06-12T05:00:00.000Z' });
    expect(calls[1]).toEqual({
      url: '/api/social/posts',
      method: 'POST',
      body: { requestId: 'r1', text: 'Hello', files: [{ id: 'pic1' }], document: 'doc1', to: [{ account: 'a1', options: { privacy: 'public' } }], at: '2026-06-12T05:00:00.000Z' },
    });
    expect(answer.repeated).toBe(true);
    expect(answer.post).toMatchObject({ id: 'p1', scheduleId: 'l1', targets: [{ accountId: 'a1', network: 'linkedin', status: 'waiting' }] });
  });

  it('maps every state the server uses', async () => {
    const states = ['queued', 'working', 'checking', 'published', 'failed', 'unsure', 'cancelled', 'paused'];
    const { client } = clientWith(() =>
      json({ posts: [{ id: 'p', targets: states.map((status) => ({ account: { id: 'a', network: 'x', name: 'n' }, status, error: status === 'failed' ? 'Refused' : null })) }], next: 'c2' }),
    );
    const list = await client.listPosts();
    expect(list.next).toBe('c2');
    expect(list.posts[0]?.targets.map((target) => target.status)).toEqual(['waiting', 'sending', 'processing', 'posted', 'failed', 'unsure', 'cancelled', 'paused']);
    expect(list.posts[0]?.targets[4]?.problem).toBe('Refused');
  });

  it('asks for a page of posts with the cursor and the schedule in the address', async () => {
    const { client, calls } = clientWith(() => json({ posts: [] }));
    await client.listPosts({ before: 'c1', scheduleId: 'l 1' });
    await client.accountPage?.('a/1', 'next page');
    expect(calls.map((call) => call.url)).toEqual(['/api/social/posts?before=c1&line=l+1', '/api/social/accounts/a%2F1/page?after=next%20page']);
  });

  it('serves schedules through the lines calls', async () => {
    const { client, calls } = clientWith((_url, init) =>
      init.method === 'DELETE' ? json({ cancelled: 3 }) : json({ line: { id: 'l1', name: 'Morning', timeZone: 'UTC', days: [1], times: ['09:00'], paused: false, repeat: true }, lines: [] }),
    );
    const made = await client.createSchedule?.({ name: 'Morning', days: [1], times: ['09:00'], timeZone: 'UTC', repeat: true, accountIds: ['a1'], single: true });
    expect(made).toMatchObject({ id: 'l1', accountIds: ['a1'], single: true, repeat: true });
    await client.editSchedule?.('l1', { paused: true });
    expect(await client.deleteSchedule?.('l1')).toEqual({ cancelled: 3 });
    await client.orderSchedule?.('l1', ['p2', 'p1']);
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual(['POST /api/social/lines', 'PUT /api/social/lines/l1', 'DELETE /api/social/lines/l1', 'POST /api/social/lines/l1/order']);
    expect(calls[3]?.body).toEqual({ posts: ['p2', 'p1'] });
  });

  it('has no retime, edit or drafts unless the host turns them on', async () => {
    const plain = clientWith(() => json({})).client;
    expect([plain.retimePost, plain.editPost, plain.listDrafts, plain.saveDraft, plain.removeDraft]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    const { client, calls } = clientWith(() => json({ post: { id: 'p1' } }), { extras: { retime: true, edit: true, drafts: true } });
    await client.retimePost?.('p1', '2026-06-12T05:00:00.000Z');
    expect(calls[0]).toEqual({ url: '/api/social/posts/p1', method: 'PATCH', body: { publishAt: '2026-06-12T05:00:00.000Z' } });
    expect(typeof client.saveDraft).toBe('function');
  });

  it('has no activity, retry or email choices unless the host turns them on', async () => {
    const plain = clientWith(() => json({})).client;
    expect([plain.listActivity, plain.markActivitySeen, plain.retryTarget, plain.confirmTarget, plain.notices, plain.saveNotices, plain.listFiles].every((method) => method === undefined)).toBe(true);
  });

  it('reads what happened in the shape the server gives, and says when it was seen', async () => {
    const { client, calls } = clientWith((url) =>
      url.includes('/seen')
        ? json({ unseen: 0 })
        : json({
            events: [
              { id: 'e1', reference: 'SM-4821', kind: 'unsure', at: '2026-06-10T09:00:00.000Z', network: 'tiktok', account: { id: 'a9', name: 'Example Studio' }, postId: 'p1', sentence: 'No answer after the video was sent.', reason: 'TikTok did not answer.', nextTryAt: null, tries: 2, needsLook: true },
              { id: 'e2', kind: 'something new' },
            ],
            next: 'c2',
            unseen: 3,
          }),
      { extras: { activity: true } },
    );
    const list = await client.listActivity?.({ before: 'c 1', needsLook: true });
    expect(calls[0]).toMatchObject({ url: '/api/social/activity?after=c%201&needsLook=1', method: 'GET' });
    expect(list?.next).toBe('c2');
    expect(list?.entries[0]).toEqual({ id: 'e1', at: '2026-06-10T09:00:00.000Z', kind: 'unsure', network: 'tiktok', accountId: 'a9', accountName: 'Example Studio', postId: 'p1', message: 'No answer after the video was sent.', reason: 'TikTok did not answer.', nextTryAt: null, tries: 2, needsLook: true, reference: 'SM-4821' });
    // A kind this version does not know is shown as a problem, never as a success.
    expect(list?.entries[1]).toMatchObject({ kind: 'failed', accountId: null, postId: null, tries: 1 });
    expect(list?.entries[1]).not.toHaveProperty('needsLook');
    await client.listActivity?.();
    expect(calls[1]?.url).toBe('/api/social/activity');
    await client.markActivitySeen?.(['e1', 'e2']);
    expect(calls[2]).toEqual({ url: '/api/social/activity/seen', method: 'POST', body: {} });
  });

  it('sends again and confirms one account of a post, each by its own action', async () => {
    const { client, calls } = clientWith(() => json({ status: 'sending', post: { id: 'p1', targets: [{ account: { id: 'a/1', network: 'tiktok' }, status: 'unsure', nextTryAt: '2026-06-10T14:31:00.000Z' }] } }), { extras: { retry: true } });
    const post = await client.retryTarget?.('p1', 'a/1');
    await client.confirmTarget?.('p1', 'a/1');
    expect(calls).toEqual([
      { method: 'POST', url: '/api/social/posts/p1/accounts/a%2F1', body: { action: 'retry' } },
      { method: 'POST', url: '/api/social/posts/p1/accounts/a%2F1', body: { action: 'is_up' } },
    ]);
    expect(post?.targets[0]).toMatchObject({ status: 'unsure', nextTryAt: '2026-06-10T14:31:00.000Z' });
  });

  it('carries the name of a refusal, so the screen can word it', async () => {
    const { client } = clientWith(() => json({ error: 'changed_meanwhile' }, 409), { extras: { retry: true } });
    await expect(client.retryTarget?.('p1', 'a1')).rejects.toMatchObject({ kind: 'refused', status: 409, code: 'changed_meanwhile' });
  });

  it('reads and saves the email choices, wrapped or plain', async () => {
    const { client, calls } = clientWith((url, init) => (init.method === 'PUT' ? json({ failed: false, posted: true }) : json({ notices: { failed: true, posted: 'yes' } })), { extras: { notices: true } });
    expect(await client.notices?.()).toEqual({ failed: true, posted: false });
    expect(await client.saveNotices?.({ failed: false, posted: true })).toEqual({ failed: false, posted: true });
    expect(calls[1]).toEqual({ url: '/api/social/notices', method: 'PUT', body: { failed: false, posted: true } });
  });

  it('changes a post with PATCH, and names the accounts as the server does', async () => {
    const { client, calls } = clientWith(() => json({ post: { id: 'p1', line: null } }), { extras: { retime: true, edit: true } });
    await client.retimePost?.('p1', '2026-06-12T05:00:00.000Z');
    await client.editPost?.('p1', { text: 'New words', targets: [{ accountId: 'a1', options: { board: 'b' } }] });
    expect(calls).toEqual([
      { url: '/api/social/posts/p1', method: 'PATCH', body: { publishAt: '2026-06-12T05:00:00.000Z' } },
      { url: '/api/social/posts/p1', method: 'PATCH', body: { text: 'New words', targets: [{ account: 'a1', options: { board: 'b' } }] } },
    ]);
  });

  it('makes a new draft with POST, saves a known one with PUT, and reads how long its files are kept', async () => {
    const { client, calls } = clientWith(() => json({ draft: { id: 'd1', text: 'Words', files: [], accountIds: ['a1'], updatedAt: '2026-06-10T09:00:00.000Z', filesKeptUntil: '2026-07-10T09:00:00.000Z' } }, 201), { extras: { drafts: true } });
    const fields = { text: 'Words', title: '', link: '', files: [], accountIds: ['a1'] };
    const made = await client.saveDraft?.(fields);
    await client.saveDraft?.({ ...fields, id: 'd1' });
    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['POST', '/api/social/drafts'],
      ['PUT', '/api/social/drafts/d1'],
    ]);
    expect(calls[1]?.body).not.toHaveProperty('id');
    expect(made?.filesKeptUntil).toBe('2026-07-10T09:00:00.000Z');
  });

  it('names the files of a draft by their ids alone, so none is lost', async () => {
    const { client, calls } = clientWith(() => json({ draft: { id: 'd1' } }, 201), { extras: { drafts: true } });
    const file = { id: 'f1', kind: 'image' as const, name: 'a.jpg', mime: 'image/jpeg', size: 9, preview: null, width: null, height: null, seconds: null, pages: null };
    await client.saveDraft?.({ text: '', title: '', link: '', files: [file, { ...file, id: 'f2' }], accountIds: ['a1'] });
    expect(calls[0]?.body).toEqual({ text: '', title: '', link: '', fileIds: ['f1', 'f2'], accountIds: ['a1'] });
  });

  it('lets a delete outlive the page that asked for it, and no other call', async () => {
    const seen: [string, boolean | undefined][] = [];
    const { client } = clientWith(
      (_url, init) => {
        seen.push([init.method ?? 'GET', init.keepalive]);
        return json({});
      },
      { extras: { drafts: true } },
    );
    await client.cancelPost?.('p1');
    await client.removeDraft?.('d1');
    await client.deleteSchedule?.('l1');
    await client.disconnect?.('a1');
    await client.listPosts();
    await client.createPost({ requestId: 'r1', text: 'Hello', fileIds: [], targets: [] });
    expect(seen).toEqual([
      ['DELETE', true],
      ['DELETE', true],
      ['DELETE', true],
      ['DELETE', true],
      ['GET', false],
      ['POST', false],
    ]);
  });

  it('sends a PDF as the document wherever its id was learnt: a draft, a post, the library, or the post itself', async () => {
    const pdf = (id: string) => ({ id, name: 'plan.pdf', mime: 'application/pdf', size: 9 });
    const { client, calls } = clientWith(
      (url) => {
        if (url.endsWith('/drafts')) return json({ drafts: [{ id: 'd1', text: 'Words', files: [pdf('from-draft')], accountIds: [] }] });
        if (url.endsWith('/files')) return json({ files: [pdf('from-library')] });
        if (url.endsWith('/posts')) return json({ posts: [{ id: 'p0', document: pdf('from-post'), files: [{ id: 'pic', mime: 'image/png' }] }], post: { id: 'p1' } });
        return json({});
      },
      { extras: { drafts: true, files: true } },
    );
    await client.listDrafts?.();
    await client.listFiles?.();
    await client.listPosts();
    const bodies = [];
    for (const id of ['from-draft', 'from-library', 'from-post']) {
      await client.createPost({ requestId: id, text: '', fileIds: [id], targets: [] });
      bodies.push(calls.at(-1)?.body);
    }
    expect(bodies).toEqual(['from-draft', 'from-library', 'from-post'].map((id) => ({ requestId: id, text: '', files: [], document: id, to: [] })));
    await client.createPost({ requestId: 'r4', text: '', fileIds: ['pic'], targets: [] });
    expect(calls.at(-1)?.body).toMatchObject({ files: [{ id: 'pic' }] });
    expect(calls.at(-1)?.body).not.toHaveProperty('document');
    // A file this client never read, for example one kept in the browser from an earlier visit: the post says which it is.
    const fresh = clientWith(() => json({ post: { id: 'p2' } }));
    await fresh.client.createPost({ requestId: 'r5', text: '', fileIds: ['kept'], documentId: 'kept', targets: [] });
    expect(fresh.calls[0]?.body).toMatchObject({ files: [], document: 'kept' });
  });

  it('keeps the accounts and the one-post mark a server sends back for a schedule, and its own when the server sends none', async () => {
    const line = { id: 'l1', name: 'Morning', timeZone: 'UTC', days: [1], times: ['09:00'], paused: false, repeat: true };
    const input = { name: 'Morning', days: [1], times: ['09:00'], timeZone: 'UTC', repeat: true, accountIds: ['a1'], single: true };
    const told = clientWith(() => json({ line: { ...line, accountIds: ['a1', 'a2'], single: false }, lines: [{ ...line, accountIds: ['a3'], single: true }] }));
    expect(await told.client.createSchedule?.(input)).toMatchObject({ accountIds: ['a1', 'a2'], single: false });
    expect((await told.client.listSchedules?.())?.[0]).toMatchObject({ accountIds: ['a3'], single: true });
    const silent = clientWith(() => json({ line }));
    expect(await silent.client.createSchedule?.(input)).toMatchObject({ accountIds: ['a1'], single: true });
  });

  it('keeps the number for support that came with a refusal', async () => {
    const { client } = clientWith(() => json({ error: 'nope', details: { reference: 'SM-9001' } }, 400));
    await expect(client.listPosts()).rejects.toMatchObject({ kind: 'refused', reference: 'SM-9001' });
  });

  it('turns refusals into errors a screen can explain', async () => {
    const refused = clientWith(() => json({ error: 'post_not_allowed', details: { problems: ['Instagram needs a picture.'] } }, 400)).client;
    await expect(refused.createPost({ requestId: 'r', text: '', fileIds: [], targets: [] })).rejects.toMatchObject({ kind: 'refused', status: 400, problems: ['Instagram needs a picture.'] });
    const limit = clientWith(() => json({ error: 'daily_limit' }, 429)).client;
    await expect(limit.listPosts()).rejects.toMatchObject({ kind: 'limit' });
    const broken = clientWith(() => new Response('<html>oops</html>', { status: 502 })).client;
    await expect(broken.listPosts()).rejects.toMatchObject({ kind: 'failed', status: 502 });
  });

  it('says offline when there is no connection, and failed when the server cannot be reached', async () => {
    const { client } = clientWith(() => {
      throw new TypeError('Failed to fetch');
    });
    const online = vi.spyOn(navigator, 'onLine', 'get');
    online.mockReturnValue(false);
    await expect(client.listPosts()).rejects.toMatchObject({ kind: 'offline' });
    online.mockReturnValue(true);
    await expect(client.listPosts()).rejects.toMatchObject({ kind: 'failed' });
  });

  it('gives up a call that takes longer than its time', async () => {
    vi.useFakeTimers();
    const { client } = clientWith((_url, init) => new Promise<Response>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))), {
      timeoutMs: 2000,
    });
    const pending = client.listPosts().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(2001);
    const error = await pending;
    expect(error).toBeInstanceOf(ClientError);
    expect(error).toMatchObject({ kind: 'timeout' });
  });
});
