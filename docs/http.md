# The plain HTTP form

`createFetchClient({ baseUrl })` turns the client interface into the calls
below. If your server serves them, you need no client code of your own. If
it does not, write your own client object instead; the screens only know the
interface.

All paths are under `baseUrl`, for example `/api/social`. Bodies and answers
are JSON. The browser sends the cookies of the same site and nothing else.
Times are ISO 8601 strings in UTC. A field marked `?` may be left out.

## Answers that say no

| Status | The screens |
| --- | --- |
| 4xx | say the action was refused and undo it on screen |
| 429 | say a limit was reached. Reads are not tried again. |
| 5xx, no answer | say it failed and offer a retry |
| no answer in 10 seconds | give up as a timeout (change with `timeoutMs`), then read the list again, as the change may still have gone through |

A `DELETE` is sent with `keepalive`. A delete waits a few seconds while Undo
is offered; when the person closes the page in that time it is sent at that
moment, and the browser carries it out although the page is gone. No answer
is read then.

A refusal can carry:

```json
{
  "code": "already_started",
  "message": "Words for your logs.",
  "reference": "ABC-123",
  "details": { "problems": ["Instagram needs a picture or a video."] }
}
```

- `details.problems` are sentences for the person. They are shown as they
  are, as text, before anything else.
- `message` is not shown. It reaches the host through `onError`.

- `code` is a short name. The screens have words for `not_failed`,
  `not_unsure`, `account_disconnected`, `files_removed`, `changed_meanwhile`,
  `already_started` and `not_waiting`. For any other code the general
  sentence is shown. A host can add words through `strings.refusals`.
- `reference` is a number your support can find the event by. The person
  can copy it.
- On a 409 the screens read the posts again, because something changed
  meanwhile.

## The basic set

These are always used.

### `GET /my`

```json
{
  "available": true,
  "networks": [{ "id": "instagram", "open": true }],
  "accounts": [
    {
      "id": "a1",
      "network": "instagram",
      "name": "Example Studio",
      "handle": "@example",
      "picture": "https://example.com/p.jpg",
      "followers": 8240,
      "ready": true,
      "problem": null,
      "url": "https://example.com/instagram"
    }
  ]
}
```

- `available: false` shows the screen with nothing to connect.
- A network with `open: false` is listed but cannot be connected yet.
- A network may also carry `ready: false`: it is offered, but its login is
  not set up yet. It is shown the same way. Left out, it counts as ready.
- `ready: false`, or a `problem` sentence, marks an account that must be
  signed in again.
- `url` is the account's own page on the network. With it the screens can
  offer "Look on Instagram".
- Network ids: `youtube`, `instagram`, `facebook`, `tiktok`, `threads`, `x`,
  `linkedin`, `linkedin_page`, `pinterest`. An unknown id is shown with a
  plain tile and no built-in rules.

### `GET /posts?before=<cursor>&line=<schedule id>`

```json
{ "posts": [Post], "next": "cursor or null" }
```

A `Post`:

```json
{
  "id": "p1",
  "text": "The words",
  "title": null,
  "link": null,
  "files": [File],
  "document": null,
  "targets": [
    {
      "account": { "id": "a1", "network": "instagram", "name": "Example Studio" },
      "status": "queued",
      "options": {},
      "url": null,
      "error": null,
      "nextTryAt": null
    }
  ],
  "publishAt": "2026-06-12T10:00:00.000Z",
  "line": { "id": "s1" },
  "order": 0,
  "createdAt": "2026-06-10T08:00:00.000Z",
  "results": { "likes": 12, "comments": 3, "views": null }
}
```

`status` of a target:

| Value | Meaning |
| --- | --- |
| `queued` | waiting for its time |
| `working` | being sent now |
| `checking` | sent; the network is still working on it |
| `published` | up. `url` is its address on the network. |
| `failed` | did not go out. `error` says why; `nextTryAt` is set while the server will try again by itself. |
| `unsure` | sent, and no answer came back. It may be up. Never send it again by yourself. |
| `cancelled` | taken back |
| `paused` | its schedule is paused |

### `POST /posts`

```json
{
  "requestId": "one id per draft",
  "text": "The words",
  "title": "?",
  "link": "?",
  "files": [{ "id": "f1" }],
  "document": "f9 ?",
  "to": [{ "account": "a1", "options": {} }],
  "at": "2026-06-12T10:00:00.000Z ?",
  "line": "s1 ?"
}
```

Answers `{ "post": Post, "repeated": false }`.

- **`requestId` must make the call safe to repeat.** A second call with the
  same id answers the post already made, with `repeated: true`. The client
  repeats this call after a lost connection, and a person may press twice.
- When the answer is `repeated: true` and the post you hold differs from
  what was sent, the screen says the post was already made and opens it for
  editing. It never sends it a second time.
- Without `at` and without `line` the post goes out now. With `line` it
  takes the next free time of that schedule. The screens send `line` only
  for that first free time; a post for a later free time carries its own
  `at` and no `line`.
- `document` is the id of the one file that is a document, such as a PDF.
  It is sent apart from `files` wherever the file came from: an upload, a
  draft, the list of files, or another post.
- `options` per account: `privacy` (`public`, `unlisted`, `private`) and
  `madeForKids` for YouTube; `board` for Pinterest; `audience`, `comments`,
  `duet`, `stitch`, `promotes` and `aiMade` for TikTok.

## Optional calls that are always tried

The client has these methods whether or not your server serves them. A
server that does not should answer 404; the screens then say the action was
refused. To hide a control completely, write your own client object without
that method.

| Call | Body | Answer |
| --- | --- | --- |
| `POST /connect` | `{ network, returnTo }` | `{ url }`, the network's login page |
| `DELETE /accounts/:id` | | |
| `GET /accounts/:id/boards` | | `{ boards: [{ id, name }] }` |
| `GET /accounts/:id/rules` | | `{ rules: { audiences, comments, duet, stitch, maxSeconds } }` |
| `GET /accounts/:id/page?after=` | | `{ profile, posts, next, note }` |
| `POST /files` | `{ name, mime, size, width?, height?, seconds?, pages? }` | `{ file: File, uploadUrl }` |
| `POST /files/:id` | `{}` | `{ file: File }`, once the bytes are up |
| `GET /files/:id` | | `{ file: File }` with a fresh address |
| `DELETE /posts/:id` | | |
| `GET /lines` | | `{ lines: [Schedule] }` |
| `POST /lines` | Schedule fields | `{ line: Schedule }` |
| `PUT /lines/:id` | the changed fields | `{ line: Schedule }` |
| `DELETE /lines/:id` | | `{ cancelled: 3 }`, the waiting posts taken back |
| `POST /lines/:id/order` | `{ posts: [ids] }` | |

### Files

A file is sent in three steps: `POST /files` answers a `File` and an
`uploadUrl`; the browser sends the bytes to `uploadUrl` with `PUT` and the
file's `Content-Type`; `POST /files/:id` says they are up.

```json
{
  "id": "f1",
  "name": "wardrobe.jpg",
  "mime": "image/jpeg",
  "size": 482113,
  "preview": "https://example.com/f1.jpg",
  "thumb": "https://example.com/f1-small.jpg",
  "source": null,
  "width": 1080,
  "height": 1350,
  "seconds": null,
  "pages": null
}
```

Addresses must start with `https://` or be on the same site. Others are not
drawn.

### Schedules

```json
{
  "id": "s1",
  "name": "Morning",
  "timeZone": "Europe/London",
  "days": [1, 3, 5],
  "times": ["09:00", "18:30"],
  "paused": false,
  "repeat": false,
  "accountIds": ["a1"],
  "single": false
}
```

- `days` are 1 (Monday) to 7 (Sunday). `times` are on the wall clock of
  `timeZone`.
- `repeat: true` sends its posts again and again in order. `repeat: false`
  sends each once.
- `single: true` marks the schedule that the composer makes for "repeat this
  one post". Keep the flag and `accountIds` and give them back, so the
  screens can show it as a repeating post rather than as a schedule.
- A schedule has no first day. A repeat starts at its next time, and the
  composer says which that is.
- When the post of such a repeat cannot be made, the schedule made for it is
  used again on the next try. It is deleted when you refused the post, or
  when the person changed the repeat or threw the post away.

### The page of an account

```json
{
  "profile": { "name": "Example Studio", "handle": "@example", "picture": null, "bio": null, "followers": 8240, "following": null, "posts": 96, "views": null, "likes": null, "url": "https://example.com/instagram" },
  "posts": [{ "id": "n1", "kind": "photo", "text": "Words", "picture": "https://example.com/n1.jpg", "url": "https://example.com/n1", "at": "2026-06-01T09:00:00.000Z", "likes": 40, "comments": 2, "views": null, "seconds": null }],
  "next": null,
  "note": "A sentence when the network gives no list of posts."
}
```

`kind` is `post`, `photo`, `video`, `short`, `reel` or `pin`.

- `views` and `likes` of the profile are the totals of the whole account,
  for networks that count them. Leave them out otherwise.
- When `posts` is empty and `next` is null, the page lists the posts that
  were sent to this account from here, and shows `note` above them.

## Extras

These are off until you turn them on, because a control for them appears as
soon as the method exists:

```ts
createFetchClient({ baseUrl: '/api/social', extras: { retime: true, edit: true, drafts: true, files: true, activity: true, retry: true, notices: true } });
```

### `retime` and `edit`: `PATCH /posts/:id`

```json
{ "publishAt": "?", "text": "?", "title": "?", "link": "?", "fileIds": ["?"], "targets": [{ "account": "a1", "options": {} }] }
```

Answers `{ "post": Post }`.

- Moving a post sends only `publishAt`.
- An edit sends `text`, `title` and `link`. It sends `fileIds` only when the
  person changed the files, and `targets` only when the person changed the
  accounts or their choices. What is sent replaces what you hold; what is
  left out stays.
- Refuse with 409 and `already_started` or `not_waiting` when it is too
  late.

### `drafts`

| Call | Body | Answer |
| --- | --- | --- |
| `GET /drafts` | | `{ drafts: [Draft] }` |
| `POST /drafts` | `{ text, title, link, fileIds: [ids], accountIds }` | 201 `{ draft: Draft }` |
| `PUT /drafts/:id` | the same | `{ draft: Draft }` |
| `DELETE /drafts/:id` | | |

A `Draft` is `{ id, text, title, link, files: [File], accountIds, updatedAt,
filesKeptUntil }`. If you keep the files of a draft only for a time, set
`filesKeptUntil`; the draft says so in its last five days.

- A draft names its files by id alone, in `fileIds`; the answer carries the
  whole files.
- Refuse a draft that holds no text, no title, no link and no file with 400.
  The screens do not send one.
- A draft that was put on the plan is deleted a few seconds later, once the
  Undo of that has gone: until then Undo takes the post back and the draft
  stays.

### `files`: `GET /files`

`{ files: [File] }`, newest first: files this person already has with you.
The composer offers them beside Upload.

### `activity`

`GET /activity?after=<cursor>&needsLook=1` answers:

```json
{
  "events": [
    {
      "id": "e1",
      "reference": "ABC-123",
      "kind": "retrying",
      "at": "2026-06-10T09:00:05.000Z",
      "network": "pinterest",
      "account": { "id": "a7", "name": "Example Studio" },
      "postId": "p1",
      "sentence": "Tried again. Still busy.",
      "reason": "Pinterest is busy.",
      "nextTryAt": "2026-06-10T09:20:00.000Z",
      "tries": 3,
      "needsLook": true
    }
  ],
  "next": null
}
```

- `kind` is `posted`, `retrying`, `failed`, `unsure` or `reconnect`.
- Each try is an event of its own. The screens join the events of one post
  on one account into one line and show the tries under Details.
- `reason` is the network's own reason while the problem is open.
- `needsLook` turns false once the problem is solved. The bell counts the
  lines that still need a look.
- For `reconnect` the screens show your `sentence` as the heading, because
  only you know why: signed out, or a permission that ends on a known day.
- `needsLook=1` asks only for what still needs a look.

`POST /activity/seen` with `{}` says the person opened the list.

### `retry`: `POST /posts/:id/accounts/:accountId`

```json
{ "action": "retry" }
```

or `{ "action": "is_up" }` when the person looked and the post is there.
Answers `{ "post": Post }`. Refuse with 409 and `not_failed`, `not_unsure`,
`account_disconnected`, `files_removed` or `changed_meanwhile`, and with 429
when a daily limit is reached.

`retry` is only ever sent because a person pressed a button.

### `notices`

`GET /notices` answers `{ "notices": { "failed": true, "posted": false } }`:
whether the person wants an email when a post fails and when one goes out.
`PUT /notices` sends `{ "failed": true, "posted": false }` and answers the
same shape as `GET`.
