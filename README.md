# Social manager

React screens for planning and posting to social networks: a week board, a
composer with a preview for each network, repeating schedules, a table of
posts, an activity log and a page for each connected account.

![The plan of a week: posts by day and hour, the connected accounts at the side and a tray of drafts below](https://raw.githubusercontent.com/MateenKhan/social-manager/main/docs/screenshot.png)

**This package is the screens only. It needs a server.** It does not talk to
any social network and holds no keys. Your server connects the accounts,
stores the files, sends the posts at their time and answers the calls listed
under [The client](#the-client). The screens reach it through one object that
you pass in.

- Package: `@jugaaadi/social-manager`
- React 18 or 19 as a peer dependency, no other runtime dependency
- TypeScript types included, ES modules only
- MIT licence

## Install

```sh
npm install @jugaaadi/social-manager
```

## Start

```tsx
import { SocialManager, createFetchClient } from '@jugaaadi/social-manager';
import '@jugaaadi/social-manager/styles.css';

// One object for all calls. Make it once, outside the component.
const client = createFetchClient({ baseUrl: '/api/social' });

export function SocialPage() {
  return (
    // The manager fills the box it is put in, so give the box a height.
    <div style={{ height: '100vh' }}>
      <SocialManager
        client={client}
        brand={{ name: 'Example Studio' }}
        theme="auto"
        onError={(error, context) => console.error(context.where, error)}
      />
    </div>
  );
}
```

`createFetchClient` speaks the plain HTTP form described in
[docs/http.md](https://github.com/MateenKhan/social-manager/blob/main/docs/http.md).
If your server looks different, write your own client object instead: it is
an ordinary object with the methods below.

### Keeping the screen in your router

`view` is one of `plan`, `posts`, `accounts` or `account:<account id>`.
Pass `view` and `onViewChange` to keep it in your own router. Leave them out
and the manager keeps it itself. The package never touches the address bar.

### Only the composer

A host that posts from a button of its own can load the composer by itself:

```ts
import { openComposer } from '@jugaaadi/social-manager/composer';
import '@jugaaadi/social-manager/styles.css';

const composer = openComposer({ client, files: [file], onDone: (outcome, posts) => console.log(outcome, posts) });
// composer.close() takes it away again. composer.update({ ... }) changes what it was given.
```

When the form closes after sending, what it said ("Sending to 2 accounts", or
a plan with its Undo) stays at the bottom of the page until it has gone.
`onClose` is called after that, so a container given to it can be removed there.

### Before any account is connected

The composer can be opened by a person who has connected nothing yet. Each
network your server offers shows as a tile in its colour. Pressing a tile
shows the post the way that network draws it. Nothing is posted to a tile.
The day, the time and the repeat can all be set, and Post now and Add to
plan say in one line why they wait.

- **Connect does not leave the page.** The login opens in a new tab, and
  the accounts are read again when the person comes back. The new account is
  chosen, with the words, the file and the time kept. If you pass a
  `navigate` of your own, that is used in place of the new tab.
- **A file is not uploaded before an account is chosen.** It is measured
  and shown from the device at once.
- **The preview does not cut the film.** A picture or video is shown in the
  shape the network gives it: a wide video on YouTube as an ordinary 16:9
  video, a reel or a TikTok whole inside the tall screen, the others in the
  file's own shape. Pass `width` and `height` with a file when you know
  them; without them the size is read once the file has loaded.
- **On a phone the preview is one press away.** It lies below the form
  there, so the header has an eye button that brings it into sight, and the
  top of the form back.
- **A step of your own first.** If a person must sign in to your site
  before connecting, pass `connectFirst`:

```tsx
<SocialManager client={client} connectFirst={signedIn ? undefined : { label: 'Sign in to connect', onPress: openSignIn }} />
```

  It takes the place of Connect everywhere: in the composer, above the
  networks in the list of accounts, and for "Sign in again". Until then you
  can pass a client that answers empty lists and refuses what needs your
  server with a sentence, such as `new ClientError('refused', 'Signed out',
  { problems: ['Sign in to save a draft.'] })`: the sentence is shown and
  nothing written is lost. When you take `connectFirst` away, everything is
  read again.

  `onPress` runs in the press itself, so it may open a new tab. The accounts
  are read again when the person comes back to the page. A composer opened
  with `openComposer` is told by its handle when that step is no longer
  needed, and keeps everything written in it:

```ts
const composer = openComposer({ client, files: [film], connectFirst: { label: 'Sign in to connect', onPress: openSignIn } });
// later, once the person has signed in:
composer.update({ connectFirst: undefined });
```
- **A network that is not set up.** `overview()` may answer a network with
  `ready: false`. It reads "Not open yet" and has no Connect, like one with
  `open: false`. A missing `ready` means it is set up.

### Unfinished posts on a site with sign-in

An unfinished post is kept in the browser, under `storageKey`. That is per
browser, not per person: the package does not know who is signed in. On a
shared computer the next person who signs in would see what the last one was
writing, unless each person has a key of their own. So a host with sign-in
must pass a key that holds the person's own id:

```tsx
<SocialManager client={client} storageKey={`social-posts:${user.id}`} />
```

- Use the id your server gives the person, such as a number. Never an email
  address or a name: the key can be read by anyone who uses that browser.
- Change the key the moment another person signs in. A signed-out visitor
  gets `storageKey={null}`.
- `storageKey={null}` keeps nothing in the browser.
- Left out, one key serves everybody who uses this browser. That is right
  only for a site without sign-in.

`SocialProvider` and `openComposer` take the same `storageKey`.

### Entry points

| Import | What it holds |
| --- | --- |
| `@jugaaadi/social-manager` | `SocialManager`, and the parts one by one: `WeekBoard`, `PostsTable`, `Schedules`, `AccountsView`, `AccountPage`, `PostPane`, `Activity`, `ActivityBell`, `NetworkLogo`, `SocialProvider`. The composer and the preview are fetched when first opened. |
| `@jugaaadi/social-manager/composer` | `Composer`, `openComposer`, `SocialProvider` |
| `@jugaaadi/social-manager/preview` | `NetworkPreview`, `NetworkLogo`. Needs no client. |
| `@jugaaadi/social-manager/client` | `createFetchClient`, `ClientError` and the types |
| `@jugaaadi/social-manager/logic` | The rules of each network, schedules and time arithmetic as plain functions. No React, no browser. |
| `@jugaaadi/social-manager/styles.css` | The stylesheet |

The parts need a `SocialProvider` around them, which takes the same `client`,
`theme`, `strings` and `onError` as `SocialManager`.

## The client

`SocialClient` is one typed interface. Three methods are needed:

| Method | What it does |
| --- | --- |
| `overview()` | The networks your server offers and the accounts this person has connected |
| `listPosts(query)` | Posts, newest first, in pages |
| `createPost(input)` | Makes a post. `input.requestId` stays the same for one draft, so a second call with the same id must answer the post already made, never a second one. |

Everything else is optional. **A control is shown only when its method
exists**, so a small server gets a small, honest screen.

| Methods | Without them |
| --- | --- |
| `connect`, `disconnect` | No Connect button, no Disconnect |
| `startFile`, `finishFile`, `uploadFile` | The composer takes text only |
| `listFiles`, `fileLink` | No picking from files already stored |
| `boards`, `postingRules` | No board choice for Pinterest, default choices for TikTok |
| `cancelPost` | A waiting post has no Delete |
| `retimePost` | Posts cannot be dragged or moved to another time |
| `editPost` | A waiting post has no Edit |
| `listDrafts`, `saveDraft`, `removeDraft` | No drafts |
| `listSchedules`, `createSchedule`, `editSchedule`, `deleteSchedule`, `orderSchedule` | No schedules, no free times on the board, no Repeat |
| `listActivity`, `markActivitySeen` | No bell and no Activity panel |
| `retryTarget` | No "Try now" and no "Send again" |
| `confirmTarget` | No "It is there" |
| `notices`, `saveNotices` | No email choices |
| `accountPage` | An account has no page of its own |

A method that fails throws a `ClientError` with a `kind`: `offline`,
`timeout`, `refused`, `limit` or `failed`. The screens then say what happened,
undo what they had shown ahead of the answer, and offer a retry.

Reads are tried again by themselves, twice, with growing waits. Writes are
never repeated by themselves. The one exception is `createPost`, which is
safe to repeat because of its `requestId`.

### A post that may already be up

Sometimes a network takes a post and the answer is lost. Such a post has the
status `unsure`. The screens say "Needs a look", ask the person to look on the
network first, and send again only when the person chooses it. Your server
must do the same: never send an unsure post again by itself.

## What each network takes

These rules are built in and checked before a post is sent. They follow what
the networks publish; a network can change them at any time.

| Network | Text | Title | Kinds of post | Pictures in one post | Asks for |
| --- | --- | --- | --- | --- | --- |
| YouTube | 5,000 | needed, 100 | video | none | who can see it, made for children or not |
| Instagram | 2,200 | not used | photo, video | 10 | |
| Facebook Page | 63,206 | not used | photo, video, text | 10 | |
| TikTok | 2,200 | not used | photo, video | 35 | who can see it, comments, duet, stitch, whether it promotes something |
| Threads | 500 | not used | photo, video, text | 20 | |
| X | 280, counted as X counts | not used | photo, video, text | 4 | |
| LinkedIn, LinkedIn Page | 3,000 | optional, 150 | photo, video, document, text | 20 | |
| Pinterest | 800 | optional, 100 | photo, video | 1 | a board |

What is not allowed:

- **X does not allow the same post twice.** A repeating post goes out there
  once, and the composer says so.
- Instagram, TikTok, Pinterest and YouTube do not take text alone.
- YouTube takes videos only and needs a title.
- Only LinkedIn takes a document (PDF, Word or PowerPoint).
- A picture may be up to 30 MB, a video up to 1 GB, a document up to 100 MB.
  Your server may set lower limits and refuse a file.

The screens only check and draw. Whether a post really goes out depends on
your server and on what each network has allowed your application to do.

## Theming

Every colour, radius, size and shadow is a CSS variable that starts with
`--sm-`. Set them on a class of your own and pass that class to the manager:

```tsx
<SocialManager client={client} className="my-social" />
```

```css
.my-social {
  --sm-act: #1d4ed8; /* buttons and what is selected */
  --sm-on-act: #ffffff; /* words on that colour */
  --sm-bg: #ffffff;
  --sm-ink: #111827;
  --sm-radius-m: 6px;
}
```

- Your class wins over the built-in colours in both themes, wherever your
  stylesheet stands. A value set on an element around the manager does not
  arrive, because the manager's own element sets them. `style` works too,
  and `SocialProvider` and `openComposer` take the same `className`.
- `theme` is `auto` (follows the device), `light` or `dark`. A site with one
  look of its own passes that one.
- The font is taken from your page. Set `--sm-font` to choose another.
- All rules sit under `.sm-root`, so nothing leaks into your page.
- The layout follows the width of the box the manager is put in, not the
  width of the window: wide, narrow, or the phone layout with bottom tabs.
- If you change colours, check the contrast yourself. The built-in colours
  keep at least 4.5 to 1 for text in both themes.

The full list of variables is at the top of
[tokens.css](https://github.com/MateenKhan/social-manager/blob/main/packages/social-manager/src/styles/tokens.css).

## Words

All visible words are in one object. Pass `strings` to replace all or a few
of them, for another language or another tone:

```tsx
<SocialManager client={client} strings={{ newPost: 'Write a post', addToPlan: 'Plan it' }} />
```

`locale` sets the format of dates and numbers, and `timeZone` the zone new
schedules are made in.

## What it does about slow and broken connections

- Headings come first, then grey shapes in the exact place of what is
  loading. Pictures shimmer until loaded.
- Each action shows its result at once and is undone on screen if the server
  refuses.
- No call waits longer than 10 seconds. Slow, failed and offline each have
  their own words and a retry.
- An unfinished post is kept in the browser's storage until it is sent, so a
  reload or a lost connection does not lose it. Nothing else is stored, and
  no token is ever read or kept by this package. A site with sign-in must
  pass a `storageKey` that holds the person's own id, as said under
  [Unfinished posts on a site with sign-in](#unfinished-posts-on-a-site-with-sign-in).
- Text from people and networks is always drawn as text, never as markup.
  Links are opened only when they start with `https://`.

## Errors

Each page and each side panel has its own guard: if one cannot be drawn, the
rest stays up and the person gets a "Try again". `onError(error, { where,
reference })` hears every error the screens meet, so you can log it. The
package adds no error listeners to your window.

## PDF files

To show the page count and first page of a PDF in the composer, pass a loader
for `pdfjs-dist`, which is an optional peer dependency:

```tsx
<SocialManager client={client} pdf={() => import('pdfjs-dist')} />
```

Without it documents still upload; they just have no picture.

## Content security policy

The package uses no `eval` and no inline scripts. Two things need room in a
strict policy: the picture of a file that was just chosen is shown from a
`blob:` address, so allow `blob:` for `img-src` and `media-src`; and the
composer and the preview are loaded as separate script files from where your
bundler puts them.

## Browsers

Written for the current versions of Chrome, Edge, Firefox and Safari, on
desktop and phone. It uses ES2022 and CSS features such as `:is()`, `:where()`
and `inset`. The automated checks in this repository run in Chromium only;
Firefox and Safari are not yet covered by a test.

Keyboard use, screen reader names, focus kept inside open panels and reduced
motion are built in and checked with axe-core in Chromium.

## The demo

```sh
pnpm install
pnpm build
pnpm demo
```

The demo runs without a server. Its sample business is invented and its data
lives in the page. Its pictures and its short film are drawings made by
`tools/make-demo-pictures.mjs`, not photographs.

To see the same screens against your own server, serve the plain HTTP form
on the same site as the demo and add its path to the address:
`?api=/api/social`.

`?start=empty` opens the demo as a person who has connected nothing yet.

## Development

See [CONTRIBUTING.md](https://github.com/MateenKhan/social-manager/blob/main/CONTRIBUTING.md).
Security reports: see [SECURITY.md](https://github.com/MateenKhan/social-manager/blob/main/SECURITY.md).
Changes: see the [changelog](https://github.com/MateenKhan/social-manager/blob/main/packages/social-manager/CHANGELOG.md).

## Licence and trademarks

MIT, see [LICENSE](https://github.com/MateenKhan/social-manager/blob/main/LICENSE).

The names and logos of YouTube, Instagram, Facebook, TikTok, Threads, X,
LinkedIn and Pinterest belong to their owners. They are used here only to
show which network a post is for. This project is not connected to, approved
by or sponsored by any of them. The logo shapes come from
[Simple Icons](https://simpleicons.org) (CC0). If you ship these screens,
follow each network's own brand rules.

The small line icons of the interface were drawn for this project in the
style of [Feather](https://feathericons.com). A few of the simplest shapes
are close to Feather's, which is under the MIT licence, Copyright (c)
2013-2017 Cole Bemis.

The licences of everything this project depends on are listed in
[docs/licences.md](https://github.com/MateenKhan/social-manager/blob/main/docs/licences.md).
