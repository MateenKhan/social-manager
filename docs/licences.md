# Licences of what this project uses

## What the published package needs

The package `@jugaaadi/social-manager` has no runtime dependencies of its
own. It expects the host to provide:

| Package | Use | Licence |
| --- | --- | --- |
| react | peer dependency, 18 or 19 | MIT |
| react-dom | peer dependency, 18 or 19 | MIT |
| pdfjs-dist | optional peer dependency, loaded only when the host passes it in | Apache-2.0 |

## Material inside the package

| Material | Where it comes from | Licence |
| --- | --- | --- |
| The logo shapes of the networks | [Simple Icons](https://simpleicons.org), version 11.15.0, copied into `src/ui/brand-paths.ts` by `tools/make-brand-paths.mjs` | CC0-1.0 |
| The interface icons | drawn for this project in the style of [Feather](https://feathericons.com); a few of the simplest shapes are close to Feather's | MIT, as the project. Feather is MIT, Copyright (c) 2013-2017 Cole Bemis. |

The names and logos of the networks are trademarks of their owners. CC0
covers the drawing of a shape, not the right to use a trademark. See the
trademark note in the README.

## Material in the demo

The demo is not part of the published package.

| Material | Where it comes from | Licence |
| --- | --- | --- |
| The pictures of wardrobes and cabinets, the page of the sample document and the short film in `apps/demo/public/m` | drawn for this project by `tools/make-demo-pictures.mjs`. No photograph and nothing from elsewhere is in them. | MIT, as the project |
| The two account pictures in the same folder | drawn for this project | MIT, as the project |
| The picture in the README, `docs/screenshot.png` | a picture of the demo, made by `pnpm look readme` | MIT, as the project |

## Used only to build and test

None of these is in the published package.

| Package | Use | Licence |
| --- | --- | --- |
| typescript | types and the import check | Apache-2.0 |
| vite | build | MIT |
| @vitejs/plugin-react | build | MIT |
| vitest | tests | MIT |
| jsdom | a browser-like page for tests | MIT |
| @testing-library/react | screen tests | MIT |
| @testing-library/dom | screen tests | MIT |
| @types/react, @types/react-dom | types | MIT |
| @playwright/test | the look script, and recording the demo's film | Apache-2.0 |
| axe-core | accessibility rules in the look script | MPL-2.0 |
| simple-icons | source of the logo shapes | CC0-1.0 |

Each of these brings further packages of its own. Their licences can be
listed with `pnpm licenses list`.
