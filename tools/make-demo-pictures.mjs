// Draws the pictures of the demo: flat wardrobes and cabinets, written as SVG
// files into apps/demo/public/m. Nothing here is a photograph or comes from
// elsewhere, so the pictures carry the licence of this repository.
//
//   node tools/make-demo-pictures.mjs          the pictures
//   node tools/make-demo-pictures.mjs --film   the pictures and the short film
//
// The film is recorded from the drawings in the Chromium of Playwright
// (pnpm exec playwright install chromium). Its bytes differ a little from run
// to run, so it is made only when asked for.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'demo', 'public', 'm');
const GAP = 3;
const BRASS = '#c9a253';
const INK = '#20242a';
const n = (value) => Math.round(value * 10) / 10;
const box = (x, y, w, h, fill, more = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"${more}/>`;
const dot = (x, y, r, fill, more = '') => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}"${more}/>`;
const shape = (points, fill, more = '') => `<path d="M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}z" fill="${fill}"${more}/>`;
const leaf = (x, y, rx, ry, turn, fill) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}" transform="rotate(${turn} ${n(x)} ${n(y)})"/>`;

/** The same numbers on every run, so a picture made again is the same file. */
function dice(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Books, boxes and pots standing on a board, from left to right. */
function things(x, floor, w, room, roll, colours, toys = false) {
  let svg = '';
  let at = x + 6 + roll() * 10;
  const pick = () => colours[Math.floor(roll() * colours.length)];
  while (at < x + w - 30) {
    const kind = roll();
    if (toys && kind < 0.4) {
      const r = room * (0.2 + roll() * 0.12);
      svg += dot(at + r, floor - r, r, pick());
      at += r * 2 + 8;
    } else if (kind < 0.5) {
      const count = 3 + Math.floor(roll() * 3);
      for (let index = 0; index < count && at < x + w - 14; index += 1) {
        const wide = 6 + roll() * 5;
        const tall = room * (0.5 + roll() * 0.34);
        svg += box(at, floor - tall, wide, tall, pick());
        at += wide + 1;
      }
      at += 9;
    } else if (kind < 0.78) {
      const wide = Math.min(26 + roll() * 22, x + w - at - 6);
      const tall = room * (0.3 + roll() * 0.22);
      svg += box(at, floor - tall, wide, tall, pick(), ' rx="2"');
      at += wide + 10;
    } else {
      const r = room * (0.16 + roll() * 0.08);
      svg += box(at + r - 3, floor - r * 2.9, 6, r * 1.2, pick()) + dot(at + r, floor - r, r, pick());
      at += r * 2 + 10;
    }
  }
  return svg;
}

const pull = (kind, x, y, length, upright, colour) =>
  kind === 'knob' ? dot(x, y, 5, colour) : kind === 'bar' ? (upright ? box(x - 2, y - length / 2, 4, length, colour, ' rx="2"') : box(x - length / 2, y - 2, length, 4, colour, ' rx="2"')) : '';

/** The leaves of a part: one door, or a pair that meets in the middle. */
function leavesOf(part, x, w) {
  const count = part.leaves ?? 1;
  const each = (w - GAP * (count - 1)) / count;
  return Array.from({ length: count }, (_, index) => {
    const at = x + index * (each + GAP);
    const meets = count === 2 ? index === 0 : part.hand !== 'left';
    return { at, each, meets, edge: meets ? at + each : at };
  });
}

const PARTS = {
  door(part, x, y, w, h, look) {
    let svg = '';
    let front = '';
    const kind = part.handle ?? look.handle;
    for (const { at, each, meets } of leavesOf(part, x, w)) {
      svg += box(at, y, each, h, part.fill ?? look.front);
      for (let slat = 1; slat < (part.slats ?? 0); slat += 1) svg += box(at + each * 0.12, y + h * 0.07 + (h * 0.86 * slat) / part.slats, each * 0.76, 2.4, look.line);
      if (part.hinges) for (const share of [0.13, 0.87]) front += box(meets ? at : at + each - 6, y + h * share - 10, 6, 20, look.metal, ' rx="1"');
      if (kind !== 'half') front += pull(kind, meets ? at + each - 13 : at + 13, y + h * (part.handleAt ?? 0.5), Math.min(h * 0.2, 84), true, look.metal);
    }
    if (part.arch) {
      const side = w * 0.15;
      const r = (w - side * 2) / 2;
      const spring = y + h * 0.13 + r;
      svg += `<path d="M${n(x + side)} ${n(y + h)}V${n(spring)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w - side)} ${n(spring)}V${n(y + h)}z" fill="${look.inset}"/>`;
    }
    if ((part.leaves ?? 1) === 2) svg += box(x + (w - GAP) / 2, y, GAP, h, look.body);
    if (kind === 'half') {
      const middle = y + h * (part.handleAt ?? 0.5);
      front += dot(x + w / 2, middle, 17, look.metal) + box(x + (w - GAP) / 2, middle - 18, GAP, 36, look.body);
    }
    return svg + front;
  },

  glass(part, x, y, w, h, look, roll) {
    let svg = '';
    const frame = 9;
    for (const { at, each, meets } of leavesOf(part, x, w)) {
      const [ix, iy, iw, ih] = [at + frame, y + frame, each - frame * 2, h - frame * 2];
      svg += box(at, y, each, h, look.front) + box(ix, iy, iw, ih, look.inside);
      if (part.light) svg += box(ix, iy, iw, ih * 0.3, '#ffe9a8', ' opacity=".12"') + box(ix, iy, iw, 4, '#ffe9a8');
      const rows = part.shelves ?? 4;
      const behind = part.drawersBehind ?? 0;
      const row = ih / rows;
      for (let index = 0; index < rows; index += 1) {
        const floor = iy + (index + 1) * row;
        if (index >= rows - behind) svg += box(ix + 5, floor - row + 5, iw - 10, row - 9, look.smoked, ' rx="2"') + box(ix + iw / 2 - 16, floor - row / 2 - 1, 32, 3.5, look.metal, ' rx="1.5"');
        else svg += box(ix, floor - 4, iw, 4, look.board) + things(ix, floor - 4, iw, row - 12, roll, look.things);
      }
      svg += box(ix, iy, iw, ih, look.tint, ' opacity=".2"');
      svg += shape([[ix + iw * 0.5, iy], [ix + iw * 0.78, iy], [ix + iw * 0.28, iy + ih], [ix, iy + ih]], '#fff', ' opacity=".1"');
      svg += pull('bar', meets ? at + each - frame / 2 : at + frame / 2, y + h * 0.5, 80, true, look.metal);
    }
    return svg;
  },

  mirror(part, x, y, w, h, look) {
    const [ix, iy, iw, ih] = [x + 6, y + 6, w - 12, h - 12];
    return (
      box(x, y, w, h, look.front) +
      box(ix, iy, iw, ih, '#c6d8e0') +
      shape([[ix + iw * 0.55, iy], [ix + iw * 0.92, iy], [ix + iw * 0.3, iy + ih * 0.62], [ix, iy + ih * 0.62], [ix, iy + ih * 0.5]], '#fff', ' opacity=".42"') +
      shape([[ix + iw, iy + ih * 0.3], [ix + iw, iy + ih * 0.44], [ix + iw * 0.45, iy + ih], [ix + iw * 0.3, iy + ih]], '#fff', ' opacity=".28"')
    );
  },

  drawers(part, x, y, w, h, look) {
    const count = part.count ?? 3;
    const each = (h - GAP * (count - 1)) / count;
    let svg = '';
    for (let index = 0; index < count; index += 1) {
      const top = y + index * (each + GAP);
      svg += box(x, top, w, each, part.fill ?? look.front) + pull(look.handle === 'knob' ? 'knob' : 'bar', x + w / 2, top + each * 0.5, Math.min(w * 0.32, 70), false, look.metal);
    }
    return svg;
  },

  shelves(part, x, y, w, h, look, roll) {
    const rows = part.shelves ?? 3;
    const row = h / rows;
    let svg = box(x, y, w, h, look.inside);
    for (let index = 0; index < rows; index += 1) {
      const floor = y + (index + 1) * row - (index === rows - 1 ? 0 : 5);
      if (index < rows - 1) svg += box(x, floor, w, 5, look.body);
      svg += things(x, floor, w, row - 14, roll, look.things, part.toys);
    }
    return svg;
  },

  slide(part, x, y, w, h, look) {
    const count = part.panels;
    const each = w / count;
    let svg = '';
    for (let index = 0; index < count; index += 1) {
      const at = x + index * each;
      svg += box(at, y, each, h, part.fills[index % part.fills.length]);
      if (index > 0) svg += box(at, y, 6, h, '#000', ' opacity=".16"');
      svg += box(index % 2 === 0 ? at + each - 18 : at + 14, y + h * 0.41, 6, h * 0.18, '#000', ' opacity=".28" rx="3"');
    }
    return svg + box(x, y, w, 9, look.line) + box(x, y + h - 7, w, 7, look.line);
  },
};

function cabinet(look, x, y, w, h, wide, roll) {
  const legs = look.legs ? Math.max(h * 0.045, 16) : 0;
  const tall = h - legs;
  const edge = look.edge ?? 8;
  let svg = `<ellipse cx="${n(x + w / 2)}" cy="${n(y + h)}" rx="${n(w * 0.55)}" ry="${n(8 + w * 0.012)}" fill="#000" opacity=".13"/>`;
  if (legs) for (const at of [x + w * 0.07, x + w * 0.93 - 9]) svg += box(at, y + tall - 1, 9, legs + 1, look.legColour ?? look.metal);
  svg += box(x, y, w, tall, look.body, ' rx="3"');
  const [ix, iy, iw, ih] = [x + edge, y + edge, w - edge * 2, tall - edge - (look.legs ? edge : Math.max(h * 0.035, 14))];
  const shares = look.bays.reduce((sum, bay) => sum + (bay.share ?? 1), 0);
  let left = ix;
  for (const bay of look.bays) {
    const bw = ((iw - GAP * (look.bays.length - 1)) * (bay.share ?? 1)) / shares;
    const stack = bay.parts.reduce((sum, part) => sum + (part.share ?? 1), 0);
    let top = iy;
    for (const part of bay.parts) {
      const bh = ((ih - GAP * (bay.parts.length - 1)) * (part.share ?? 1)) / stack;
      const drawn = part.kind === 'slide' ? { ...part, panels: part.panels[wide ? 1 : 0] } : part;
      svg += PARTS[part.kind](drawn, left, top, bw, bh, look, roll);
      top += bh + GAP;
    }
    left += bw + GAP;
  }
  return svg;
}

function plant(x, floor, size, pot) {
  const top = floor - size * 0.42;
  const green = ['#4f7c5a', '#5f9068', '#41694c'];
  const leaves = [[-0.34, -0.3, -38], [0.32, -0.34, 36], [-0.14, -0.62, -14], [0.16, -0.66, 16], [0, -0.44, 0]];
  return (
    leaves.map(([dx, dy, turn], index) => leaf(x + dx * size, top + dy * size, size * 0.15, size * 0.36, turn, green[index % 3])).join('') +
    shape([[x - size * 0.22, top], [x + size * 0.22, top], [x + size * 0.16, floor], [x - size * 0.16, floor]], pot)
  );
}

const picture = (x, y, w, h, art) =>
  box(x, y, w, h, '#fbf8f1', ` stroke="${INK}" stroke-width="4"`) + dot(x + w * 0.62, y + h * 0.4, w * 0.16, art[0]) + shape([[x + 4, y + h - 4], [x + w * 0.4, y + h * 0.5], [x + w * 0.7, y + h * 0.78], [x + w - 4, y + h * 0.62], [x + w - 4, y + h - 4]], art[1]);

/** A room, or a balcony, with the cabinet standing in it. `wide` is the lying picture used for thumbnails. */
function scene(look, W, H, seed) {
  const wide = W > H;
  const roll = dice(seed);
  const floorAt = H * 0.8;
  const stands = floorAt + (H - floorAt) * 0.32;
  let svg = box(0, 0, W, H, look.wall);
  if (look.balcony) {
    svg += dot(W * 0.82, H * 0.14, H * 0.05, '#fff3c9');
    for (let at = 14; at < W; at += 30) svg += box(at, floorAt - H * 0.44, 4, H * 0.2, look.rail);
    svg += box(0, floorAt - H * 0.45, W, 8, look.rail) + box(0, floorAt - H * 0.26, W, H * 0.26, look.parapet);
  }
  svg += box(0, floorAt, W, H - floorAt, look.floor) + box(0, floorAt - 7, W, 7, look.skirt);
  for (const share of [0.3, 0.68]) svg += box(0, floorAt + (H - floorAt) * share, W, 1.5, '#000', ' opacity=".07"');
  let tall = (stands - H * 0.06) * look.tall;
  let w = tall * look.ratio;
  const fills = look.fills && !wide;
  if (fills) w = W + 16;
  else if (w > W * 0.9) [tall, w] = [(tall * W * 0.9) / w, W * 0.9];
  const x = (W - w) / 2;
  const beside = x - 16;
  const size = wide ? H * 0.26 : W * 0.2;
  if (look.art && !look.balcony && (wide ? x > size * 0.8 + 40 : tall < (stands - H * 0.06) * 0.66)) {
    svg += wide ? picture(x / 2 - size * 0.4, H * 0.2, size * 0.8, size, look.art) : picture(W * 0.2, H * 0.1, size, size * 1.2, look.art) + picture(W * 0.2 + size + 22, H * 0.14, size * 0.8, size * 0.8, [look.art[1], look.art[0]]);
  }
  svg += cabinet(look, x, stands - tall, w, tall, wide, roll);
  if (look.pot && beside > 46) svg += plant(x + w + 16 + beside / 2, stands + 6, Math.min(beside * 0.92, H * 0.3), look.pot);
  return svg;
}

const WOOD = { things: ['#e9dcc3', '#c96f4a', '#6f8f7b', '#d8b25a', '#f4efe6', '#3f5a6b'] };
const CABINETS = {
  glass: {
    ...WOOD,
    wall: '#e9e2d5', floor: '#c39a6d', skirt: '#f5f0e7', body: INK, front: INK, inside: '#3a4047', smoked: '#555c64', board: '#191c20', tint: '#9fc4cf', metal: '#d6d7d4', legColour: INK,
    legs: true, tall: 0.9, ratio: 0.6, pot: '#c96f4a', art: ['#d8b25a', '#6f8f7b'],
    bays: [{ parts: [{ kind: 'glass', leaves: 2, shelves: 5, drawersBehind: 2, light: true }] }],
  },
  arch: {
    wall: '#cdd8c5', floor: '#a98059', skirt: '#eef2e9', body: '#dfcfae', front: '#f3ead6', inset: '#e3d3b3', metal: BRASS, handle: 'knob',
    tall: 0.92, ratio: 0.58, pot: '#f3ead6', art: ['#c96f4a', '#8fa68a'],
    bays: [{ parts: [{ kind: 'door', leaves: 2, arch: true, handleAt: 0.56 }] }],
  },
  open: {
    ...WOOD,
    wall: '#ead9cb', floor: '#8c6a4f', skirt: '#f6eee6', body: '#b98755', front: '#cfa06c', inside: '#8a6240', metal: '#3a2f28', handle: 'bar',
    tall: 0.88, ratio: 0.66, pot: '#3f5a6b', art: ['#c96f4a', '#3f5a6b'],
    bays: [
      { parts: [{ kind: 'shelves', shelves: 3, share: 3 }, { kind: 'drawers', count: 3, share: 2 }] },
      { parts: [{ kind: 'shelves', shelves: 3, share: 3 }, { kind: 'drawers', count: 3, share: 2 }] },
    ],
  },
  blush: {
    wall: '#f4e1d9', floor: '#b68a64', skirt: '#fcf5f1', body: '#d58f82', front: '#e6aa9d', metal: BRASS, legColour: BRASS, handle: 'half',
    legs: true, tall: 0.84, ratio: 0.56, pot: '#fcf5f1', art: ['#e6aa9d', '#c9a253'],
    bays: [{ parts: [{ kind: 'door', leaves: 2 }] }],
  },
  steel: {
    balcony: true,
    wall: '#cfe3ea', parapet: '#ddd6c8', rail: '#5b6468', floor: '#a9aaa2', skirt: '#c8c4b7', body: '#5d7773', front: '#74918c', line: '#5d7773', metal: '#27302f', handle: 'bar',
    legs: true, tall: 0.74, ratio: 0.6, pot: '#b5654a',
    bays: [{ parts: [{ kind: 'door', leaves: 2, slats: 15, hinges: true }] }],
  },
  slide: {
    wall: '#dcd7e6', floor: '#9a7557', skirt: '#f0edf5', body: '#4a3122', line: '#3a2619', edge: 0, fills: true,
    tall: 0.96, ratio: 1.5, art: ['#7d5539', '#a79bc4'],
    bays: [{ parts: [{ kind: 'slide', panels: [3, 4], fills: ['#7d5539', '#eadfcd'] }] }],
  },
  mirror: {
    wall: '#dfe6ee', floor: '#b08e6e', skirt: '#f4f7fa', body: '#dcd6ca', front: '#f6f3ec', metal: '#8c8f93', handle: 'bar',
    tall: 0.92, ratio: 0.76, pot: '#8c8f93', art: ['#e2a04f', '#6d8fb3'],
    bays: [{ parts: [{ kind: 'door' }] }, { parts: [{ kind: 'mirror' }] }, { parts: [{ kind: 'door', hand: 'left' }] }],
  },
  kids: {
    things: ['#e2574c', '#f3c24f', '#fff6dc', '#3f6fb0', '#f08a4b'],
    wall: '#fbe9b8', floor: '#c9a27a', skirt: '#fff7df', body: '#4f9584', front: '#f3c24f', inside: '#3f7d6e', metal: '#e2574c', legColour: '#3f7d6e', handle: 'knob',
    legs: true, tall: 0.58, ratio: 1.02, pot: '#e2574c', art: ['#e2574c', '#4f9584'],
    bays: [
      { parts: [{ kind: 'shelves', shelves: 1, toys: true }, { kind: 'door', leaves: 2, share: 2.6 }] },
      { parts: [{ kind: 'shelves', shelves: 1 }, { kind: 'drawers', count: 3, share: 2.6, fill: '#f6f0dc' }] },
    ],
  },
};

/** A part of a standing picture, seen closer: [middle x, middle y, how many times closer], as shares of the picture. */
const CLOSER = { archc: ['arch', 0.5, 0.4, 1.7], blushc: ['blush', 0.5, 0.47, 2.5], glassc: ['glass', 0.5, 0.68, 2], openc: ['open', 0.5, 0.7, 1.9], steelc: ['steel', 0.36, 0.5, 2.3] };
const [TALL_W, TALL_H, WIDE_W, WIDE_H, CLOSE_H] = [560, 840, 720, 480, 700];
const svgOf = (w, h, view, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${view.map(n).join(' ')}">${body}</svg>\n`;

/** The first page of a price guide, for the sample document. */
function guidePage() {
  const green = '#1d4a3e';
  const small = cabinet({ ...CABINETS.glass, legs: true }, 392, 176, 112, 190, false, dice(5)).replace(/<ellipse[^>]*>/, '');
  let svg = box(0, 0, TALL_W, 792, '#fbfaf6') + box(0, 0, TALL_W, 132, green);
  svg += `<text x="48" y="72" font-family="Georgia, 'Times New Roman', serif" font-size="38" fill="#f0e2c4">Price guide</text>`;
  svg += `<text x="48" y="104" font-family="Georgia, 'Times New Roman', serif" font-size="17" fill="#f0e2c4" opacity=".8">What a glass front adds</text>`;
  for (const [index, wide] of [250, 286, 230, 270, 190].entries()) svg += box(48, 190 + index * 22, wide, 8, '#cfcabd', ' rx="4"');
  svg += small;
  for (let row = 0; row < 6; row += 1) {
    const top = 420 + row * 52;
    svg += box(48, top, 464, 1.5, '#dedacf') + box(48, top + 22, 150 + ((row * 53) % 90), 9, row === 0 ? green : '#b9b4a6', ' rx="4"') + box(430 + (row % 2) * 14, top + 22, 82 - (row % 2) * 14, 9, row === 0 ? green : '#8f8a7c', ' rx="4"');
  }
  return svg + box(48, 732, 464, 1.5, '#dedacf') + box(48, 750, 120, 7, '#cfcabd', ' rx="3.5"');
}

function pictures() {
  const made = {};
  for (const [index, [name, look]] of Object.entries(CABINETS).entries()) {
    made[`${name}.svg`] = svgOf(TALL_W, TALL_H, [0, 0, TALL_W, TALL_H], scene(look, TALL_W, TALL_H, index + 11));
    // A thumbnail is small, so it stands a little closer. Not more: a film's tile cuts it to 16:9, and the tallest cabinet still has to fit.
    made[`${name}-w.svg`] = svgOf(WIDE_W / 2, WIDE_H / 2, [WIDE_W * 0.04, WIDE_H * 0.04, WIDE_W * 0.92, WIDE_H * 0.92], scene(look, WIDE_W, WIDE_H, index + 11));
  }
  for (const [name, [from, cx, cy, times]] of Object.entries(CLOSER)) {
    const [w, h] = [TALL_W / times, CLOSE_H / times];
    const view = [Math.min(Math.max(cx * TALL_W - w / 2, 0), TALL_W - w), Math.min(Math.max(cy * TALL_H - h / 2, 0), TALL_H - h), w, h];
    made[`${name}.svg`] = svgOf(TALL_W, CLOSE_H, view, scene(CABINETS[from], TALL_W, TALL_H, Object.keys(CABINETS).indexOf(from) + 11));
  }
  made['kit.svg'] = svgOf(TALL_W, 792, [0, 0, TALL_W, 792], guidePage());
  made['kit-w.svg'] = svgOf(WIDE_W / 2, WIDE_H / 2, [0, 0, TALL_W, (TALL_W * WIDE_H) / WIDE_W], guidePage());
  return made;
}

/** Runs in the page: shows the drawings one after another, each a little closer as it stays, and records that. */
async function record({ drawings, seconds, width, height }) {
  const CLOSEST = 1.07;
  const images = await Promise.all(
    drawings.map(
      (svg) =>
        new Promise((done, fail) => {
          const image = new Image();
          image.onload = () => done(image);
          image.onerror = () => fail(new Error('A drawing could not be read.'));
          image.src = `data:image/svg+xml;base64,${btoa(svg)}`;
        }).then((image) => {
          // Drawn once at the largest size it is shown at: drawing the SVG anew for every frame is too slow to record.
          const scale = Math.max(width / image.width, height / image.height) * CLOSEST;
          return createImageBitmap(image, { resizeWidth: Math.round(image.width * scale), resizeHeight: Math.round(image.height * scale), resizeQuality: 'high' });
        }),
    ),
  );
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const pen = canvas.getContext('2d');
  const each = seconds / images.length;
  const show = (image, closer, alpha) => {
    const scale = Math.max(width / image.width, height / image.height) * closer;
    pen.globalAlpha = alpha;
    pen.drawImage(image, (width - image.width * scale) / 2, (height - image.height * scale) / 2, image.width * scale, image.height * scale);
  };
  const draw = (time) => {
    const index = Math.min(Math.floor(time / each), images.length - 1);
    const into = time - index * each;
    show(images[index], 1 + (into / each) * (CLOSEST - 1), 1);
    if (index + 1 < images.length && into > each - 0.4) show(images[index + 1], 1, (into - (each - 0.4)) / 0.4);
  };
  draw(0);
  const recorder = new MediaRecorder(canvas.captureStream(25), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 160_000 });
  const parts = [];
  recorder.ondataavailable = (event) => parts.push(event.data);
  recorder.start();
  const began = performance.now();
  await new Promise((done) => {
    const step = () => {
      const time = (performance.now() - began) / 1000;
      draw(Math.min(time, seconds - 0.001));
      if (time < seconds) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
  await new Promise((done) => {
    recorder.onstop = done;
    recorder.stop();
  });
  const recording = new Blob(parts, { type: 'video/webm' });
  // A film whose length is not written in it cannot be shown with its length, so such a recording is not kept.
  const length = await new Promise((done) => {
    const video = document.createElement('video');
    video.onloadedmetadata = () => done(video.duration);
    video.onerror = () => done(Number.NaN);
    video.src = URL.createObjectURL(recording);
  });
  if (!Number.isFinite(length)) throw new Error('The recording does not say how long it is.');
  const bytes = new Uint8Array(await recording.arrayBuffer());
  let text = '';
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(text);
}

async function film(made) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const drawings = ['arch', 'glass', 'open', 'blush'].map((name) => made[`${name}.svg`]);
    return Buffer.from(await page.evaluate(record, { drawings, seconds: 6, width: 360, height: 640 }), 'base64');
  } finally {
    await browser.close();
  }
}

const made = pictures();
mkdirSync(out, { recursive: true });
for (const [name, svg] of Object.entries(made)) writeFileSync(join(out, name), svg);
console.log(`${Object.keys(made).length} pictures drawn.`);
if (process.argv.includes('--film')) {
  const bytes = await film(made);
  writeFileSync(join(out, 'film.webm'), bytes);
  console.log(`The film is made: ${Math.round(bytes.length / 1024)} kB.`);
}
