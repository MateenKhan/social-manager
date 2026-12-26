# Changelog

All notable changes to `@jugaaadi/social-manager` are written here. The
project follows [semantic versioning](https://semver.org). While the version
starts with 0, a minor version may change the client interface.

## 0.3.0

The whole manager is useful to a person the host does not know yet.

- `connectFirst` now counts wherever an account is connected or signed in
  again, not only in the composer. The list of accounts shows the step
  once, above the networks still to connect, in place of a Connect on each
  of them. "Sign in again" in the list, on the page of an account and under
  a failed post takes the step too.
- When the host takes `connectFirst` away, the manager reads everything
  again, behind what is on screen. A host can so start with a client that
  answers empty lists, and go on with the real one once the person has
  signed in to it.
- A new schedule can be filled in before any account is connected. Its
  button waits, and the form says in one line what is missing.
- A file that waited for an account, and that the host then refuses with a
  sentence of its own (`ClientError.problems`), goes on waiting. The
  sentence is shown, and the file is not marked as failed.

### For the host

- `connectFirst` has a wider meaning, as above. Nothing else changed.

## 0.2.0

The composer is useful before any account is connected.

- A network with no account shows in the composer as a tile in its colour.
  Pressing it shows the post, with the person's own film, picture and words,
  the way that network draws it. Nothing is posted to a tile.
- With no account chosen the first fitting network is shown from the start,
  so the preview is never empty, also while the networks load or could not
  be read.
- Connect from inside the composer no longer leaves the page. The login
  opens in a new tab and the accounts are read again when the person comes
  back. The new account is chosen, with the words, the file and the time
  kept. A host with a `navigate` of its own keeps using that.
- `connectFirst`: a host can put a step of its own, such as "Sign in to
  connect", in place of Connect.
- A network can say `ready: false`: it is offered, but not set up yet. It
  reads "Not open yet" and has no Connect. A missing value means ready.
- A file is measured and shown at once, and uploaded only when an account
  is chosen. Save draft uploads it first, so a draft never loses it.
- Post now and Add to plan say in one line why they cannot be pressed yet.
- The preview no longer cuts a picture or video where the network would not.
  A wide video on YouTube is an ordinary 16:9 video with its title and the
  name under it; a tall or square one is a Short. A reel and a TikTok keep
  the tall screen and show the whole video in it, with dark bands round a
  wide one. The other networks keep the file's own shape, and show a very
  tall one whole in a box that is less tall. One photo keeps its shape too;
  Instagram cuts it only outside 4:5 to 1.91:1, as Instagram does.
- On a phone an eye button in the composer's header brings the preview into
  sight, and the top of the form back when it is pressed again.
- The demo opens with nothing connected at `?start=empty`.
- The code that measures a file and the code that sends it are fetched with
  the first file, not with the form, so the composer entry stays inside its
  size budget.

### For the host

- `SocialNetwork.ready` is new and optional.
- `ManagerStore.connect(network, tab)` takes the tab to open the login in.
- `DraftFile.state` has a new value, `held`.
- `PreviewFile` takes an optional `width` and `height`. Without them the
  size is read from the picture or video once it has loaded.
- `NetworkPreview` takes an optional `peek`: an element outside it where it
  draws the button that brings it into sight.
- `openComposer` answers a handle with `update(next)` beside `close()`. It
  changes what the open composer was given, for example
  `update({ connectFirst: undefined })` once the person has signed in.
- The types `ConnectFirst` and `ComposerHandle` are exported.

## 0.1.0

The first release.

### Screens

- `SocialManager`: the whole manager with a side rail on a desktop and
  bottom tabs on a phone.
- `WeekBoard`: a week of posts by hour. Posts can be dragged, moved with the
  keyboard, or moved by a date field. Free times of schedules can be filled.
  A tray of drafts.
- `Composer`: accounts, photo, video, document or text, a title and a link
  where the network uses them, the choices each network asks for, a live
  count of the room left, and a preview as each network draws the post.
  Post now, add to the plan, or repeat on chosen days.
- `Schedules`: named schedules with days and times, pause, edit, delete and
  the order of their posts.
- `PostsTable`: every post with its state, search, filters and long lists
  that stay smooth.
- `AccountsView` and `AccountPage`: connect and disconnect accounts, and a
  page for each account laid out as its network lays it out.
- `Activity`: what went out, what is being tried again and what needs a
  look, with the steps to take for each problem.
- `NetworkPreview` and `NetworkLogo` for use by themselves.

### For the host

- One typed `SocialClient` interface. Optional methods are optional: a
  control is shown only when its method exists.
- `createFetchClient` for servers that speak the plain HTTP form.
- Entry points to load only the composer, the preview, the client or the
  logic.
- Every colour, radius, size and shadow as a `--sm-*` CSS variable, in light
  and dark. All visible words in one object that can be replaced.
- `onError` hears every error. Each page and panel has its own guard.

### Behaviour

- One request id per draft, so a double press or a retry never posts twice.
- A post that may already be up is never sent again without the person
  choosing it.
- Loading shapes in the place of what comes, a 10 second limit on every
  call, and states for slow, failed and offline with a retry.
- An unfinished post survives a reload and a lost connection. More than one
  is kept, so a post started another way never takes the place of one that
  was not finished. They are kept per browser, so a host with sign-in
  passes a `storageKey` that holds the person's own id.
- A host sets its colours on a class it passes as `className`. The built-in
  colours weigh nothing against it, in both themes. `openComposer` takes
  `className` and `style` too.
- After Post now the screen says the post is being sent. Only its state and
  Activity say it is posted. Signing in again makes an account ready and
  sends nothing: a post that did not go out then offers Send again.
- A delete waits for Undo and still arrives when the page is closed in that
  time. Undo after planning a draft brings the draft back.
- After an answer that came too late, the list is read again.
- A repeat starts at its next time, and the composer says which that is. A
  later free time of a schedule is sent as the time of the post.
- Text from people and networks is drawn as text only. Links only when they
  start with `https://`.
- Keyboard use throughout, focus kept inside open panels, names for screen
  readers, 44 px touch targets on a phone, reduced motion.
