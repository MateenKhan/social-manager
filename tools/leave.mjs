// Proves in a real browser that a delete still reaches the server when the
// person leaves the page while its Undo is offered.
//
//   node tools/leave.mjs [port]
//
// A delete waits a few seconds for Undo before it is sent. When the page goes
// away in that time it is sent at that moment, and the browser has to carry
// it out although the page is gone. This serves the built demo (pnpm build
// first) with a small stand-in server, opens the screens against it, deletes
// a post and leaves at once: to another address, by a reload, and by closing
// the tab. Each time the stand-in must hear DELETE /posts/:id.
//
// On one computer a call that the browser drops with the page still slips
// out in its first milliseconds, which a real network would not allow. So the
// stand-in takes half a second over a delete, as a slow line would, and
// counts it only when the browser is still behind the call at the end.
//
// Without a port it takes the first one from 5300 that nothing answers on.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const SITE = resolve('apps/demo/dist');
const API = '/api/social';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const WAIT_MS = 4000;
const SLOW_LINE_MS = 500;

const heard = [];
const post = (id) => ({
  id,
  text: `A post to delete, ${id}`,
  files: [],
  targets: [{ account: { id: 'a1', network: 'linkedin', name: 'Sample Person' }, status: 'queued', options: {} }],
  publishAt: new Date(Date.now() + 86_400_000).toISOString(),
  createdAt: new Date().toISOString(),
});
let posts = [];

/** The least a server has to answer for the screens to show a list of posts. */
function answer(method, path) {
  if (method !== 'GET') return null;
  if (path === '/my') return { available: true, networks: [{ id: 'linkedin', open: true }], accounts: [{ id: 'a1', network: 'linkedin', name: 'Sample Person', handle: null, ready: true, problem: null }] };
  if (path === '/posts') return { posts, next: null };
  if (path === '/lines') return { lines: [] };
  if (path === '/drafts') return { drafts: [] };
  if (path === '/activity') return { events: [], next: null };
  return null;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  const send = (status, type, body) => response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
  if (request.method === 'DELETE' && url.pathname.startsWith(`${API}/posts/`)) {
    let dropped = false;
    response.once('close', () => (dropped = !response.writableEnded));
    await new Promise((done) => setTimeout(done, SLOW_LINE_MS));
    if (dropped) return;
    heard.push(decodeURIComponent(url.pathname.slice(`${API}/posts/`.length)));
    return send(200, 'application/json', '{}');
  }
  if (url.pathname.startsWith(`${API}/`)) {
    const body = answer(request.method ?? 'GET', url.pathname.slice(API.length));
    return send(body ? 200 : 404, 'application/json', JSON.stringify(body ?? { error: 'not_found' }));
  }
  if (url.pathname === '/left') return send(200, 'text/html; charset=utf-8', '<!doctype html><title>Left</title><p>The page was left.</p>');
  const file = normalize(join(SITE, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
  if (!file.startsWith(SITE)) return send(403, 'text/plain', 'no');
  try {
    send(200, TYPES[extname(file)] ?? 'application/octet-stream', await readFile(file));
  } catch {
    send(404, 'text/plain', 'not found');
  }
});

/** True when something already answers on the port. Asked before listening, so a port in use by another program is never shared. */
const taken = (port) =>
  new Promise((done) => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.setTimeout(500, () => (socket.destroy(), done(false)));
    socket.once('connect', () => (socket.destroy(), done(true)));
    socket.once('error', () => done(false));
  });

async function listen() {
  const asked = Number(process.argv[2]);
  for (let port = asked || 5300; port < (asked ? asked + 1 : 5400); port += 1) {
    if (await taken(port)) continue;
    const ok = await new Promise((done) => {
      server.once('error', () => done(false));
      server.listen({ port, host: '127.0.0.1', exclusive: true }, () => done(true));
    });
    if (ok) return port;
  }
  throw new Error(asked ? `Port ${asked} is in use.` : 'No free port from 5300 to 5399.');
}

const WAYS = [
  ['going to another address', (page, base) => page.goto(`${base}/left`)],
  ['a reload', (page) => page.reload()],
  ['closing the tab', (page) => page.close({ runBeforeUnload: true })],
];

const port = await listen();
const base = `http://127.0.0.1:${port}`;
const problems = [];
const browser = await chromium.launch();
try {
  for (const [name, leave] of WAYS) {
    for (let round = 1; round <= 3; round += 1) {
      const id = `${name.replaceAll(' ', '-')}-${round}`;
      posts = [post(id)];
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      const page = await context.newPage();
      await page.goto(`${base}/index.html?bare&view=posts&api=${API}`);
      await page.locator('.sm-table tbody tr.is-link').first().click();
      await page.getByRole('button', { name: 'Delete post' }).click();
      await page.getByText('Post removed').waitFor();
      if (heard.includes(id)) problems.push(`${name}: the delete was sent before the Undo had gone`);
      await leave(page, base).catch(() => undefined);
      const until = Date.now() + WAIT_MS;
      while (!heard.includes(id) && Date.now() < until) await new Promise((done) => setTimeout(done, 50));
      if (!heard.includes(id)) problems.push(`${name}, try ${round}: the server never heard the delete`);
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
console.log(problems.length === 0 ? `leave: the delete arrived all ${WAYS.length * 3} times (${WAYS.map(([name]) => name).join(', ')}).` : `leave: ${problems.length} to look at\n${problems.join('\n')}`);
process.exitCode = problems.length === 0 ? 0 : 1;
