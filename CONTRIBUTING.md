# Contributing

Thank you for looking. Small, focused changes are the easiest to take in.

## Setting up

You need Node 20 or newer and pnpm.

```sh
pnpm install
pnpm build
pnpm demo
```

The demo needs no server. It imports the built package, so run `pnpm build`
again after changing the package.

## Where things are

| Folder | What it holds |
| --- | --- |
| `packages/social-manager/src/logic` | Rules and arithmetic as plain functions. No React, no browser. |
| `packages/social-manager/src/client` | The client interface and the plain HTTP client |
| `packages/social-manager/src/state` | The store that the screens read and act through |
| `packages/social-manager/src/ui` | The React parts |
| `packages/social-manager/src/styles` | The stylesheet. Every value is a `--sm-*` variable. |
| `packages/social-manager/src/strings.ts` | Every visible word |
| `apps/demo` | The demo and its sample data |
| `tools` | The checks |

The layers go one way: logic, then client and state, then ui. A lower layer
never imports a higher one. `pnpm check` fails when this is broken.

## Before you open a pull request

```sh
pnpm build
pnpm test
pnpm check
```

- `pnpm test` runs the unit and screen tests, and the tests of the guard.
- `pnpm check` checks the types, the direction of imports, the size of each
  file and entry, and what goes into the published package.
- For a change that can be seen, also look at it. Serve the built demo and
  run the look script, which opens every screen at four widths in both
  themes and fails on cut-off words, small touch targets on a phone and
  sideways scrolling:

```sh
pnpm --filter demo preview --port 5300 --strictPort
pnpm look shots http://127.0.0.1:5300/
pnpm look axe http://127.0.0.1:5300/
```

- For a change to how deletes are sent, run `pnpm leave`. It opens the built
  demo against a small stand-in server, deletes a post and leaves the page
  at once, and fails unless the delete still arrives.
- The pictures of the demo are drawings made by `pnpm pictures`. Change the
  script, not the files. `pnpm pictures --film` also records the short film,
  and `pnpm look readme http://127.0.0.1:5300/` makes the picture in the
  README again.

## What we ask of a change

- A test that fails without the change. Test what a person sees or what a
  function answers, not how it is written inside.
- No new runtime dependency unless it clearly earns its place. Say why in
  the pull request.
- New visible words go into `strings.ts`, never into a component.
- New colours and sizes become `--sm-*` variables, with a dark value.
- A control for an optional client method is shown only when the method
  exists.
- Text from people or networks is drawn as text, never as markup. No `eval`,
  no inline scripts.
- Works with the keyboard and a screen reader, at 320 px wide, in both
  themes, with reduced motion.
- Nothing private: no keys, tokens, real names, addresses, phone numbers or
  paths from your computer. Sample data uses invented names and
  `example.com`. `pnpm guard --public` looks through the files for the
  common shapes of these, and the check on GitHub runs it on every pull
  request.
- Material from elsewhere needs a licence that allows it, and a line in
  `docs/licences.md`.

## Network rules

The limits of each network are in `src/logic/networks.ts`. If a network
changes a limit, open a pull request with a link to the network's own page
that states the new value.

## Reporting a bug

Open an issue with what you did, what you expected and what happened, the
browser and its version, and a picture if it is about the look. For a
security problem, see `SECURITY.md` instead.

## Licence

By contributing you agree that your work is released under the MIT licence
of this project.
