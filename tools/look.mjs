// Opens the demo in a browser and saves pictures of every screen, so a person
// can look at them: four widths, both themes, a slow connection and a cut one.
// It also runs the axe accessibility rules on each screen.
//
//   node tools/look.mjs shots  http://127.0.0.1:5300/
//   node tools/look.mjs slow   http://127.0.0.1:5300/
//   node tools/look.mjs cut    http://127.0.0.1:5300/
//   node tools/look.mjs axe    http://127.0.0.1:5300/
//   node tools/look.mjs readme http://127.0.0.1:5300/   the picture in the README
//   node tools/look.mjs theme  http://127.0.0.1:5300/   a host's own colours arrive
//
// The demo must be built and served first (pnpm build, then vite preview in
// apps/demo). Pictures go to test-results/look, which git ignores.
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const [mode = 'shots', base = 'http://127.0.0.1:5300/', ...rest] = process.argv.slice(2);
const only = rest.find((word) => /^\d+$/.test(word));
const out = join('test-results', 'look', mode);
const SIZES = [
  { width: 320, height: 640, phone: true },
  { width: 390, height: 844, phone: true },
  { width: 768, height: 1024, phone: false },
  { width: 1366, height: 768, phone: false },
].filter((size) => !only || String(size.width) === only);
const THEMES = ['light', 'dark'];
const problems = [];

const address = (view, theme, extra = '') => `${base}?bare&view=${view}&theme=${theme}${extra}`;
const settled = (page) => page.waitForFunction(() => !document.querySelector('.sm-root [aria-busy="true"], .sm-root .sm-skel'), null, { timeout: 20_000 });

async function open(browser, size, theme) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.phone ? 2 : 1,
    hasTouch: size.phone,
    isMobile: size.phone,
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`page error at ${size.width} ${theme}: ${error.message}`));
  // With the connection cut on purpose, the browser's own word for a file it could not fetch is expected.
  const expected = (text) => mode === 'cut' && text.includes('ERR_INTERNET_DISCONNECTED');
  page.on('console', (message) => message.type() === 'error' && !expected(message.text()) && problems.push(`console error at ${size.width} ${theme}: ${message.text()}`));
  return { context, page };
}

/** The screens and panels to look at: a name, where to start, and what to press to get there. */
const SCREENS = [
  { name: 'plan', view: 'plan' },
  { name: 'posts', view: 'posts' },
  { name: 'accounts', view: 'accounts' },
  { name: 'account-instagram', view: 'account:instagram' },
  { name: 'account-youtube', view: 'account:youtube' },
  { name: 'account-tiktok', view: 'account:tiktok' },
  { name: 'account-pinterest', view: 'account:pinterest' },
  { name: 'account-facebook', view: 'account:facebook' },
  { name: 'account-linkedin', view: 'account:linkedin' },
  { name: 'post', view: 'posts', act: (page) => page.locator('.sm-table tbody tr.is-link').nth(1).click() },
  { name: 'schedules', view: 'plan', act: (page) => page.getByRole('button', { name: /^Repeat/ }).first().click() },
  { name: 'activity', view: 'plan', act: (page) => page.getByRole('button', { name: /^Activity/ }).first().click(), wait: '.sm-log' },
  { name: 'post-with-trouble', view: 'posts', act: (page) => page.locator('.sm-table tbody tr.is-link', { hasText: 'Black frame' }).first().click(), wait: '.sm-why' },
  { name: 'composer', view: 'plan', act: (page) => page.getByRole('button', { name: 'New post' }).first().click(), wait: '.sm-pane.is-composer textarea' },
];

async function noSideScroll(page, label) {
  const wide = await page.evaluate(() => {
    const root = document.querySelector('.sm-root');
    return root ? root.scrollWidth - root.clientWidth : 0;
  });
  if (wide > 1) problems.push(`${label}: the page is ${wide}px wider than its box`);
}

/**
 * Two things a picture shows and a person may miss: a control whose words or
 * whose box is cut off, and, on a phone, a control too small for a finger.
 */
async function controlsFit(page, label, phone) {
  const found = await page.evaluate((phone) => {
    const out = [];
    const root = document.querySelector('.sm-root');
    if (!root) return ['there is no .sm-root on the page'];
    const view = root.getBoundingClientRect();
    const name = (element) => (element.getAttribute('aria-label') || element.textContent || element.getAttribute('placeholder') || element.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
    const shown = (element) => {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || box.bottom <= view.top || box.top >= view.bottom || box.right <= view.left || box.left >= view.right) return false;
      for (let at = element; at && at !== root.parentElement; at = at.parentElement) {
        const style = getComputedStyle(at);
        if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false;
      }
      return true;
    };
    // A box that hides what sticks out of it, and cannot be scrolled sideways to reach it.
    const cutBy = (element) => {
      const box = element.getBoundingClientRect();
      for (let at = element.parentElement; at; at = at.parentElement) {
        const style = getComputedStyle(at);
        const hides = style.overflowX === 'hidden' || style.overflowX === 'clip';
        const frame = at.getBoundingClientRect();
        if (hides && (box.right > frame.right + 1 || box.left < frame.left - 1)) return at;
        if (style.overflowX === 'auto' || style.overflowX === 'scroll') return null;
        if (at === root) break;
      }
      return box.right > view.right + 1 || box.left < view.left - 1 ? root : null;
    };
    for (const control of root.querySelectorAll('button, a[href], select, input:not([type=hidden]), textarea, [role=switch], [role=tab]')) {
      if (!shown(control)) continue;
      const worded = control.matches('.sm-btn, [role=tab], .sm-seg button, .sm-presets button, .sm-kinds button, .sm-tabs button, .sm-rail button');
      if (worded && getComputedStyle(control).overflowX !== 'visible' && control.scrollWidth > control.clientWidth + 1) out.push(`the words of "${name(control)}" are cut off (${control.scrollWidth} in ${control.clientWidth}px)`);
      if (worded && control.childNodes.length > 0) {
        // Words that fit only by running into the padding touch the edge of the button.
        const range = document.createRange();
        range.selectNodeContents(control);
        const style = getComputedStyle(control);
        const room = control.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const needs = range.getBoundingClientRect().width;
        if (needs > room + 1) out.push(`the words of "${name(control)}" need ${Math.round(needs)}px and have ${Math.round(room)}px`);
      }
      if (cutBy(control)) out.push(`"${name(control)}" is cut off by the edge of its box`);
      if (!phone) continue;
      // A finger needs 44 by 44. A control drawn smaller passes when its label or its row
      // takes the press for it, or when its own padding or an unseen edge round it does.
      const box = control.getBoundingClientRect();
      const big = (element) => element.getBoundingClientRect().width >= 43.5 && element.getBoundingClientRect().height >= 43.5;
      const holder = control.closest('label, .is-link');
      if (big(control) || (holder && holder !== control && big(holder))) continue;
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const top = document.elementFromPoint(x, y);
      // Under an open panel or a bar: not in reach, so not measured.
      if (!top || !(top === control || control.contains(top))) continue;
      const takes = (x, y) => {
        const hit = document.elementFromPoint(x, y);
        return hit !== null && (hit === control || control.contains(hit));
      };
      const reach = 21.5;
      if (!(takes(x - reach, y) && takes(x + reach, y) && takes(x, y - reach) && takes(x, y + reach))) out.push(`"${name(control)}" is ${Math.round(box.width)}x${Math.round(box.height)}px, under 44, and nothing round it takes the press`);
    }
    return out;
  }, phone);
  for (const problem of new Set(found)) problems.push(`${label}: ${problem}`);
}

async function shots(browser) {
  for (const theme of THEMES) {
    for (const size of SIZES) {
      const { context, page } = await open(browser, size, theme);
      for (const screen of SCREENS) {
        const label = `${screen.name}-${size.width}-${theme}`;
        await page.goto(address(screen.view, theme));
        await settled(page);
        if (screen.act) {
          await screen.act(page);
          if (screen.wait) await page.waitForSelector(screen.wait);
          await settled(page);
        }
        await page.waitForTimeout(250);
        await noSideScroll(page, label);
        await controlsFit(page, label, size.phone);
        await page.screenshot({ path: join(out, `${label}.png`) });
      }
      await context.close();
    }
  }
}

/** 100 kbit a second with one second of delay on every request, and four seconds on every answer of the sample client. */
async function slow(browser) {
  for (const size of SIZES.filter((entry) => entry.width === 390 || entry.width === 1366)) {
    const { context, page } = await open(browser, size, 'light');
    const session = await context.newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', { offline: false, latency: 1000, downloadThroughput: 12_500, uploadThroughput: 12_500 });
    const started = Date.now();
    const loading = page.goto(address('plan', 'light', '&net=slow'), { waitUntil: 'commit', timeout: 180_000 });
    for (const second of [2, 6, 12, 20, 30, 45, 60, 90]) {
      await page.waitForTimeout(Math.max(0, second * 1000 - (Date.now() - started)));
      await page.screenshot({ path: join(out, `plan-${size.width}-at-${String(second).padStart(2, '0')}s.png`) }).catch(() => undefined);
    }
    await loading;
    await context.close();
  }
}

/** The connection is cut while the page is in use, then comes back. */
async function cut(browser) {
  for (const size of SIZES.filter((entry) => entry.width === 390 || entry.width === 1366)) {
    const { context, page } = await open(browser, size, 'light');
    const shot = (name) => page.screenshot({ path: join(out, `${size.width}-${name}.png`) });
    await page.goto(address('plan', 'light'));
    await settled(page);
    await context.setOffline(true);
    await page.goto(address('plan', 'light')).catch(() => undefined);
    await shot('1-reload-while-cut');
    await context.setOffline(false);
    await page.goto(address('plan', 'light'));
    await settled(page);
    await page.getByRole('button', { name: 'New post' }).first().click();
    await page.waitForSelector('.sm-pane.is-composer textarea');
    await page.locator('.sm-pane.is-composer textarea').first().fill('Typed just before the connection went.');
    await context.setOffline(true);
    await page.getByRole('button', { name: /^(Post now|Schedule|Post)/ }).last().click();
    await page.waitForTimeout(1500);
    await shot('2-send-while-cut');
    if (!(await page.getByText('You are offline').first().isVisible())) problems.push(`${size.width}: nothing says the connection is cut`);
    await noSideScroll(page, `${size.width} cut`);
    await controlsFit(page, `${size.width} cut`, size.phone);
    await page.reload().catch(() => undefined);
    await context.setOffline(false);
    await page.goto(address('posts', 'light', '&net=offline'));
    await page.waitForTimeout(1500);
    await shot('3-list-while-cut');
    await page.goto(address('plan', 'light'));
    await settled(page);
    await page.getByRole('button', { name: 'New post' }).first().click();
    await page.waitForSelector('.sm-pane.is-composer textarea');
    await page.waitForTimeout(300);
    await shot('4-words-kept-after-reload');
    const kept = await page.locator('.sm-pane.is-composer textarea').first().inputValue();
    if (!kept.includes('Typed just before')) problems.push(`${size.width}: the typed words were lost by the reload`);
    await context.close();
  }
}

async function axe(browser) {
  const source = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
  for (const theme of THEMES) {
    for (const size of SIZES.filter((entry) => entry.width === 390 || entry.width === 1366)) {
      const { context, page } = await open(browser, size, theme);
      for (const screen of SCREENS) {
        await page.goto(address(screen.view, theme));
        await settled(page);
        if (screen.act) {
          await screen.act(page);
          if (screen.wait) await page.waitForSelector(screen.wait);
          await settled(page);
        }
        await page.waitForTimeout(250);
        await page.addScriptTag({ path: source });
        const found = await page.evaluate(() => globalThis.axe.run(document.querySelector('.sm-root'), { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }));
        for (const violation of found.violations) {
          problems.push(`axe ${screen.name} ${size.width} ${theme}: ${violation.id} (${violation.nodes.length}) ${violation.nodes.slice(0, 3).map((node) => `${node.target.join(' ')} ${node.any[0]?.message ?? ''}`).join(' | ')}`);
        }
      }
      await context.close();
    }
  }
}

/** The picture at the top of the README: the plan on a desktop, in the light theme, on a fixed morning so it is the same picture whenever it is made. */
async function readme(browser) {
  const { context, page } = await open(browser, { width: 1366, height: 768, phone: false }, 'light');
  await page.clock.setFixedTime(new Date(2026, 5, 10, 10, 20));
  await page.goto(address('plan', 'light'));
  await settled(page);
  await page.waitForFunction(() => [...document.images].every((image) => image.complete && image.naturalWidth > 0));
  await page.screenshot({ path: join('docs', 'screenshot.png') });
  await context.close();
}

/**
 * A host sets the colours on a class of its own that it passes to the
 * manager. They have to arrive in both themes, and whether the host's
 * stylesheet stands before or after this package's.
 */
async function theme(browser) {
  const wanted = 'rgb(1, 2, 3)';
  for (const scheme of THEMES) {
    for (const first of [true, false]) {
      const { context, page } = await open(browser, { width: 1366, height: 768, phone: false }, scheme);
      await page.goto(address('plan', scheme));
      await settled(page);
      const seen = await page.evaluate(
        ({ colour, before }) => {
          const sheet = document.createElement('style');
          sheet.textContent = `.host-look { --sm-act: ${colour}; --sm-bg: ${colour}; }`;
          if (before) document.head.prepend(sheet);
          else document.head.append(sheet);
          const root = document.querySelector('.sm-root');
          root.classList.add('host-look');
          return { button: getComputedStyle(root.querySelector('.sm-btn.is-primary')).backgroundColor, page: getComputedStyle(root).backgroundColor };
        },
        { colour: wanted, before: first },
      );
      const where = `${scheme} theme, host stylesheet ${first ? 'before' : 'after'} the package's`;
      if (seen.button !== wanted) problems.push(`${where}: the main button is ${seen.button}, not the host's ${wanted}`);
      if (seen.page !== wanted) problems.push(`${where}: the background is ${seen.page}, not the host's ${wanted}`);
      await context.close();
    }
  }
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
try {
  await { shots, slow, cut, axe, readme, theme }[mode](browser);
} finally {
  await browser.close();
}
await writeFile(join(out, 'problems.txt'), problems.join('\n'));
console.log(problems.length === 0 ? `${mode}: nothing to report. Pictures are in ${out}` : `${mode}: ${problems.length} to look at\n${[...new Set(problems)].join('\n')}`);
process.exitCode = problems.length === 0 ? 0 : 1;
