/** Line drawings on a 24 by 24 grid. Each is a list of shapes, so nothing is ever written into the page as markup. */
type Shape = readonly ['path', string] | readonly ['circle', number, number, number] | readonly ['rect', number, number, number, number, number];

const path = (d: string): Shape => ['path', d];
const circle = (cx: number, cy: number, r: number): Shape => ['circle', cx, cy, r];
const rect = (x: number, y: number, width: number, height: number, rx: number): Shape => ['rect', x, y, width, height, rx];

export const ICONS = {
  link: [path('M9 15l6-6M10.5 6.5l1.8-1.8a4.2 4.2 0 0 1 6 6l-1.8 1.8M13.5 17.5l-1.8 1.8a4.2 4.2 0 0 1-6-6l1.8-1.8')],
  send: [path('M21 3 10 14M21 3l-7 18-4-7-7-4z')],
  clock: [circle(12, 12, 9), path('M12 7v5l3.5 2')],
  repeat: [path('M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3')],
  list: [path('M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01')],
  photo: [rect(3, 4, 18, 16, 3), circle(8.5, 9.5, 1.7), path('M4 18l5-5 4 4 3-3 4 4')],
  video: [rect(2.5, 5, 13, 14, 3), path('M15.5 10.5 21.5 7v10l-6-3.5')],
  doc: [path('M14 2.5H7a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-12zM14 2.5v5h5M9 13h6M9 17h4')],
  text: [path('M5 6V4h14v2M12 4v16M9 20h6')],
  heart: [path('M12 20.5S3.5 15.5 3.5 9.3A4.6 4.6 0 0 1 12 6.9a4.6 4.6 0 0 1 8.5 2.4c0 6.2-8.5 11.2-8.5 11.2z')],
  talk: [path('M20.5 11.5a8 8 0 0 1-11.7 7.1L3.5 20.5l1.9-5.2a8 8 0 1 1 15.1-3.8z')],
  eye: [path('M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z'), circle(12, 12, 3)],
  people: [circle(9, 8, 3.7), path('M2.5 20.5a6.5 6.5 0 0 1 13 0M16 4.6a3.7 3.7 0 0 1 0 6.8M18.5 14.6a6.5 6.5 0 0 1 3 5.9')],
  pause: [circle(12, 12, 9), path('M10 9v6M14 9v6')],
  check: [path('M5 12.5l4.5 4.5L19 7.5')],
  again: [path('M20.5 12a8.5 8.5 0 1 1-2.5-6M20.5 3v5h-5')],
  open: [path('M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4')],
  cut: [path('M4 4l16 16M10.5 6.5l1.8-1.8a4.2 4.2 0 0 1 6 6l-1.3 1.3M13.5 17.5l-1.8 1.8a4.2 4.2 0 0 1-6-6L7 12')],
  build: [path('M5 21V4.5h9V21M14 9.5h5V21M3 21h18M8.5 8.5h2M8.5 12.5h2M8.5 16.5h2')],
  cal: [rect(3.5, 5, 17, 15.5, 2.5), path('M3.5 10h17M8 2.8v4M16 2.8v4')],
  plus: [path('M12 5v14M5 12h14')],
  play: [path('M8 5.5v13l11-6.5z')],
  back: [path('M15 5l-7 7 7 7')],
  fwd: [path('M9 5l7 7-7 7')],
  up: [path('M5 15l7-7 7 7')],
  bell: [path('M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2.2 2.2 0 0 0 4 0')],
  pen: [path('M4 20l1-4L16.5 4.5l3 3L8 19z')],
  alert: [path('M12 4 2.8 20h18.4zM12 10v4.5M12 17.2v.1')],
  off: [path('M9 7 6.5 9.5a4 4 0 0 0 5 6M15 17l2.5-2.5a4 4 0 0 0-5-6M4 4l16 16')],
  down: [path('M5 9l7 7 7-7')],
  save: [path('M6 3.5h12V21l-6-4.5L6 21z')],
  x: [path('M6 6l12 12M18 6 6 18')],
  find: [circle(11, 11, 6.5), path('M20 20l-4.2-4.2')],
  copy: [rect(8, 8, 12, 12, 2), path('M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2')],
  bin: [path('M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13')],
  tag: [path('M9 4 7 20M17 4l-2 16M4 9h16M3.5 15h16')],
  offline: [path('M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 4.2-2.5M19 13a10 10 0 0 0-5.2-2.8M2 9.5a15 15 0 0 1 4.5-3M22 9.5a15 15 0 0 0-11-4.3M12 20h.01')],
} as const satisfies Record<string, readonly Shape[]>;

export type IconName = keyof typeof ICONS;
export type { Shape };
