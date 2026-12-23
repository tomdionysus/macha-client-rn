# Active

Open work for `macha-client-rn`. Plans, experiments and conclusions live here
while they are live; finished ones move to [COMPLETED.md](COMPLETED.md) with
what they measured rather than being deleted.

Ranked P1 (do next) down to P3. There is no P0. **An inherited claim is not
evidence**: where a peer's claim was checked against source or a device, it
says so; where it was taken on trust, it says that too.

**Last rationalised 2026-12-23.** Everything finished is in COMPLETED under
its date; the newest entry is the windowed lists on the A85 (2026-12-23).

---

## Start here

### Work on `develop`

The object-ledger experiment closed on 2026-10-06 (Tom, across every
project): `experiment/object-ledger` was fast-forwarded into `develop` and
deleted. Work on `develop`; `main` only for a release, at Tom's word.

### Resume here

**In progress: large lists, redesigned (Tom, 2026-12-22).** Lists may hold
tens of thousands of titles. They must load asynchronously, never lock the
screen, never jump, scroll smoothly, and let the user leave at any time.
Tom: "DON'T spin the main thread loading, even in JS."

The design:
1. A screen draws its header and fixed-size placeholders at once; loads are
   cancelled on leaving.
2. The server sorts and pages; the total comes with the first answer.
3. The list is drawn at full height from the start. Cards have a fixed size
   (artwork box, one title line, one detail line), so nothing moves.
4. Windows load around the visible rows by position (offset), and far ones
   are dropped. A fling, the scrollbar or the alphabet strip jumps.
5. Artwork at 320/480 px through core's `artworkUrls(ref, width)`, at low
   priority, cancelled off screen.
6. No JavaScript task over a few ms: paging keeps answers small; shard reads,
   folding, `find` and sorting run in yielding, cancellable slices (core).
7. Gate: a 50,000-title fake on the A85. First frame within 300 ms, no frame
   over 100 ms while scrolling or loading, a tab switch mid-load acts at
   once. Measure before showing Tom.

Built: Films on the windowed grid (`14cecaf`), on FlashList (`b25616f`),
slices pausing by idle callback (`4c02b75`),
with the whole-list fallback for nodes that do not page. A85 results are in
COMPLETED 2026-12-23. Test builds: scratchpad `build2.sh` (prebuild with
`EXPO_PUBLIC_MACHA_FAKE_CATALOGUE=50000`, `..._FAKE_DELAY_MS=300`), measured
with `measure-apk.sh <name>` (`S` = adb serial); the probe
(`bench/listProbe.ts`) runs 60 s after launch in fake builds only.

The A85 is on 0.14.1 (4/4 reachable), stay-awake off.

**Now (Tom, 2026-12-23): "The client still locks up while loading on the
phone"**, on Films, Shows and Music. The phones run 0.14.1, which has none of
the list work. On live nodes even develop takes the whole-list path: no node
serves paged lists, so Films falls back to `media.movies()`, and Shows and
Music only ever load whole. The "gate met" results were on the fake catalogue.
- **Measured on the A85, live macnessa (2026-12-23):**
  - 99th-percentile frame on 0.14.1: Films 500 ms, TV 700 ms, Music 200 ms.
    On develop (whole-list fallback): 89-105 ms. Films shows placeholders
    within 1 s, then its 672 films.
  - The whole-list split before core's slices (`probeWholeLists`, test
    builds with `EXPO_PUBLIC_MACHA_LAG_LOG=1` only). "Task" is the longest
    the thread was held during core's call; "sort" is `orderMedia` in one go:

    | list | items | JSON | task | sort |
    |---|---|---|---|---|
    | movies | 672 | 789 KB | 15 ms | 15 ms |
    | shows | 147 | 173 KB | 15 ms | 3 ms |
    | albums | 787 | 912 KB | 72 ms | 30 ms |
    | artists | 155 | 85 KB | 12 ms | 5 ms |
    | tracks | 3490 | 4.1 MB | 68 ms | 100 ms |

  - **Launch trace** (`apks/live-trace.apk`, two cold starts, results in
    scratchpad `a85/live/trace/`). Three pauses of 170-290 ms on Home:
    1. about 250 ms from the provider's first render: hydration, then
       `generation` 0 and 1, so the services are built twice;
    2. 170-255 ms straight after, ending just before `generation` 2 (a
       third build of the services);
    3. 270-290 ms ending as Home's `media.home()` answers (movies, shows and
       albums whole, at once), then 70-100 ms pauses while the rails draw.
    So every launch builds the services three times and reloads each screen
    on every build (the P2 "generation bump" defect, measured). The probe
    effect also restarts on each build, which is why each pause was logged
    once per loop.
- **Core's sliced lists (dist at `3394a34`, hash `926c2b18d232`):**
  `new MachaMediaApi(catalogue, slices, artworkHost?, articles?)` (slices
  required; whole lists fail at run time without it),
  `orderMediaInSlices(items, key, sorts, articles, slices, signal?)`,
  `slices.map(items, make, signal?)`. `MediaSort.order()` is gone. Tracks of
  one album share one `musicContext`: never change it in place. JSON.parse
  and the artwork-URL copy are still one task per response.
  - **Wired, uncommitted:** `MediaApi` passes the provider's `slices` to
    core; the services expose `slices`; `useOrderedMedia` (new hook) sorts
    in slices in an effect, keeping the previous order until the new one is
    ready, for `Library` and search; Music sorts its tracks in the load (it
    sorted 3,490 tracks in every render, unmemoised). Gates: TSC-OK, 436/436.
  - **Measured on the A85 (`apks/live-sliced.apk`, scratchpad
    `a85/live/sliced` and `s1`, `s2`), ms, two runs:**

    | list | load | core task | sort once | sliced (task) | parse |
    |---|---|---|---|---|---|
    | movies 672 | 360 | 70-79 | 19 | 22 (13) | 13 |
    | shows 147 | 97-101 | 13-17 | 3.4 | 4 (0-10) | 2.7 |
    | albums 787 | 613-637 | 75-80 | 35 | 45-49 (12.5) | 15 |
    | artists 155 | 572-602 | 23 | 4-5 | 5-6 (0) | 2.1 |
    | tracks 3490 | 988-1035 | 201-211 | 128-131 | 157 (16-17) | 78-80 |

    The sliced sort holds the thread 12-17 ms at most. Core's own call holds
    it longer than on the old dist (movies 15 to 79, tracks 68 to 211),
    more than parse alone explains: sent to core. A tab tap now pauses 85 ms
    at most (was 60-110); 99th-percentile frames 81-105 ms, unchanged. The
    launch pauses are unchanged; the third (266-283 ms, as `home()`
    answers) is core's to look at, the first two are ours. Tracks' parse
    alone is 80 ms, so whole tracks cannot meet the budget without pages.
- **Core's paged whole lists (dist at `008a8ec`, hash `3277b548ee82`):**
  whole lists are read from the node in pages of 200 (a guess), each parsed
  in its own task; no API change. Core showed the load-task column above
  reads low and is not comparable: the probe took the monitor's figure
  before its tick had recorded the last task. Mended: two ticks before
  `take()`, for the load and the sliced sort.
- **Launch fix (`MachaProvider.tsx`, `138c7e5`):** screens reload once,
  when a started session first becomes ready (`awaitingSession`, set in the
  seeding effect; `ready` drops only in core's `start()`, so no storm), and
  when endpoints go empty. On access, only when `mayRequestMedia(access)`
  flips; `unknown` to `granted` no longer reloads.
- **Raw page-size probe (`probeRawLists`):** movies and tracks straight from
  a node with the session's fetch, no core mapping, at no limit, 100, 200
  and 500, following `next_cursor`: pages, chars, wall time, longest parse,
  longest task. Core sets its page size from it.
- **Measured on the A85 (`apks/live-paged.apk`, live macnessa, scratchpad
  `a85/live/paged1`, `paged2`), ms, run 1 / run 2:**
  - Raw from the node (no core mapping; task = longest from first request
    to end):

    | list | limit | pages | wall | parse | task |
    |---|---|---|---|---|---|
    | movies | none | 1 | 309/571 | 29/20 | 58/58 |
    | movies | 100 | 7 | 561/967 | 17/13 | 26/22 |
    | movies | 200 | 4 | 467/710 | 19/16 | 36/34 |
    | movies | 500 | 2 | 331/514 | 15/17 | 50/52 |
    | tracks | none | 1 | 815/1045 | 87/90 | 163/174 |
    | tracks | 100 | 35 | 3603/5250 | 9/9 | 38/27 |
    | tracks | 200 | 18 | 2314/3054 | 10/10 | 29/29 |
    | tracks | 500 | 7 | 1389/1604 | 21/17 | 39/40 |

    The task does not fall below 22-38 ms at any page size though the
    parse falls to 9 ms; each page adds 100-150 ms of round trip, in
    series. The raw answer is 1.76x the summaries' JSON.
  - Core's paged whole lists (load wall, longest task): movies 545/927,
    39/35; shows 108/207, 14/22; albums 676/775, 28/34; artists 596/383,
    22/16; tracks 2605/3538, 36/41 (3x the whole answer's wall time).
  - Launch: generations 0 and 1 only (the third build is gone). Pauses:
    260-265 from the first render (hydration), 184-313 around generation
    1, 246-251 ending as `home()` answers (unchanged by the pages; asked
    core), then 80-118 while the rails draw.
  - Tab taps: stalls 54-81. 99th-percentile frames: Films 85-89, TV
    93-125, Music 77-93, Home 105-125.
  - Sent to core. The A85 is back on 0.14.1 (4/4), stay-awake off.
- Committed and pushed (Tom, 2026-12-23): the slices wiring,
  `useOrderedMedia` and the launch fix (`138c7e5`), the probe and marks
  (`f952d38`). Scripts: scratchpad `measure-live.sh <run>`.
- **The A85 runs develop (Tom, 2026-12-23: "Build a production from
  develop and install it"):** a release build of `01174f5`, no probe flag,
  core linked at `008a8ec` (dist hash `3277b548ee82`); versionName 0.14.1,
  versionCode 1401, APK sha256 `47d55d0d5034...` (scratchpad
  `apks/develop-01174f5.apk`); 4/4 reachable; stay-awake off. The S23 stays
  on 0.14.1-core0.24. Test builds go on the A85 only with this build put
  back afterwards, not 0.14.1.

- **Launch split, measured (`apks/live-marks.apk`, scratchpad
  `a85/live/marks1`, `marks2`):** service and account-store builds take
  0.1-0.2 ms, so they are not the cost. Home's pause is drawing, not core:
  `home()` resolves, Home renders 1 ms later, and a 245-255 ms stall starts
  there. Pauses 1 (259-283 ms, first mount after hydration) and 2 (160-299
  ms, session ready) are React rendering; Home re-renders 4-5 times in each.
- **Rails fix (`f08c13b`, committed, not pushed):** rails memoised;
  `MediaRow` draws the cards on screen plus one (was FlatList's default 10
  per rail); one stable gutter component (an inline one remounted every
  gutter on each render); launch marks. Measured (`apks/live-rails.apk`,
  `a85/live/rails1`, `rails2`): Home's pause 245-255 to 123-129 ms, Home's
  99th-percentile frame 105-125 to 57-69 ms; pauses 1 and 2 unchanged.
  The A85 is back on `apks/develop-01174f5.apk` (4/4), stay-awake off.

- **Narrow contexts, uncommitted (gates TSC-OK, 436/436):** `Artwork`
  reads `useCardServices()` (media, downloads, download manager; changes
  only on a services rebuild); `useAuthHeaders()` reads one provider-level
  value instead of each card subscribing to the session and fetching the
  token; badges and `useUnavailable` use `useHasLocalCopy`, a
  `useSyncExternalStore` selector on the download manager that re-renders
  only when that title's stored-copy answer changes (before, a finished
  download showed only on some unrelated provider change). Building
  `apks/live-narrow.apk` to measure pauses 1 and 2 (two cold starts,
  `HOME_WAIT=15 TAB_WAIT=5`), then put back `apks/develop-01174f5.apk`.

Next, in order:
1. Pauses 1 and 2: every provider change re-renders every card, because
   `Artwork` and `AvailabilityBadge` call `useMacha()` (the whole context),
   which `memo(MediaCard)` cannot stop. Give them narrow inputs (props or a
   narrow context), and cut the provider's re-renders per launch. Then a
   fresh production build of develop for the A85 (Tom liked 01174f5).
3. Move TV and Music onto the windowed grid.
4. Measure on live nodes before showing Tom; restore 0.14.1 and check it
   reaches the nodes.
5. Sort control (server sorts), the A to Z strip, the typed filter over
   shards, then search and the shard store.
6. The dependency update (below).

Optional, cheap in a later test build: slices run 9-29 ms against the 4 ms
budget with either pause, while core measures at most 1.7 ms between clock
reads in Node. Core infers Hermes GC or the core being taken while swiping;
`HermesInternal.getInstrumentedStats()` before and after each step would
say (unchecked which fields a release build fills). No frame got worse.

**Queued (coordinator, Tom's order of 2026-12-23):** "At a low priority,
update common packages and dependencies to their latest versions." After the
list work: a feature branch, `npm audit` before and after,
`npx expo install --check` for what SDK 57 pins, the rest to latest; core
stays on its pins. Report the CVEs fixed to the coordinator, and whether an
Expo SDK newer than 57 exists and what security fixes it has.

**Waiting on others:**

- **Core** ("Macha Client Core"), on develop, unreleased, tested against
  fakes: the paged list API, `CatalogueShardCache(source, slices, store?)`
  with `find(kind, text, sort, signal)` and `refresh(onProgress?, signal?)`,
  `WindowedList` with `window(start, count)`, `TimeSlices(now, yield,
  budgetMs=4)`, `FakeCatalogueLists` (`@machafoundation/core/testing`),
  pages with `offset`, `artworkUrls(ref, width?)`, `TitleArticles`, and the
  sliced and paged whole lists. `dist` is built at `008a8ec`. Core asks before rebuilding
  `dist`; tell it before a build of ours. Its asks: no `find(kind, '')` for
  a blank filter (use the windowed list); keep the 4 ms budget. It cannot split one shard's
  `JSON.parse` (6.6 ms on the A85, within budget).
- **Server** ("Macha"): sorted, paged `catalogue/items`, now asked for
  `offset` too; `ancestors`; shards; artwork in six widths (160, 320, 480,
  720, 1280, 1920; a missing size answered with the next larger). After
  0.97.3.
- **Tom:** S23 sign-in; sign-out and sign-in on both phones; his yes for
  0.14.2.

**Release 0.14.2, held** until playback, sign-out and sign-in pass on both
phones and Tom says yes. Refresh `LLMS.yaml` (version, `checked_against`) in
the release commit. The S23 runs `0.14.1-core0.24` (the A85 runs develop, above)
(`~/.cache/macha-rn-release/0.14.1-core0.24.apk`, sha256 `ec0a5c62...`).
A85 playback is mine now that it is on adb.

**Every session:**

- `develop` is the branch; `.claude/settings.json` and `CLAUDE.local.md` are
  not this work. `test -L node_modules/@machafoundation/core` succeeds.
- Core moves often: `git -C ../macha-ts log --oneline -1`, `(cd ../macha-ts &&
  npm run -s dist:hash)`, then typecheck by exit code and `npx vitest run`.
- `adb mdns services` for the phones, then *Driving the phone* before any tap.
- Act on a peer's news only after reading core's source or `dist`. Commit,
  read the id off git's output, and only then quote it to a peer.
- **Push only when Tom says "push" in that message** (memory *never-push*).

### Where things stand (checked 2026-12-17)

- **`develop`** is ahead of origin by the commits since `3d1113c` (not
  pushed), on the core link. **`main` is
  `991a4c9`, tagged `0.14.1`**, on published core 0.22.0.
- **Core on npm:** 0.24.0 (2026-12-02). Breaking for this client: stores keyed
  by account, `SessionRefusedError`, and 0.23.0's nullable `ByteUsage`.
- **The server:** macnessa answers 0.97.2 (`/api/v1/health`, 2026-12-17) and
  refuses guest sessions (403 `anonymous_disabled`). Session renewal and
  `remux_unavailable` need 0.98.0, which core handles when it arrives.
  **fi-1** (`http://10.0.0.50:7438`) held little of the library and fetched
  from **gbni-1** (`https://macnessa.macha.network`) over the WAN when last
  measured, so its transcode starts could overrun core's budget.
- **The phones:** see *Devices*.
- **Lost data:** *The Cannonball Run*, *28 Days Later*, *Event Horizon*,
  *GoodFellas*, *Cowboys & Aliens* and *Dark* S01E06 past 46 minutes are
  missing extents. They should carry a partial or unavailable marker; do not test against them expecting playback.
- **Never run `npm run lint`**: `expo lint` installs ESLint into
  `package.json` unasked.
- **The laws are `docs/principles-and-laws.md`**: 1 control, 2 viewer, 3
  loader, 4 foot. Citations must match its text (AGENTS.md).

### Decisions

- **2026-12-23: screens reload on session readiness, not on access.** Every
  launch loaded each screen three times, and only the third reached the
  catalogue. The reload is now armed when a session is started and fires on
  its first readiness (core clears `ready` only in `start()`, checked), and
  access reloads only when `mayRequestMedia` flips. Reason: one load per
  launch, and the catalogue load no longer waits on the whoami.
- 2026-12-23, core: `MachaMediaApi` takes `TimeSlices` as its second,
  required argument, and whole-list sorts go through `orderMediaInSlices`.
  Reason: the measured whole-list tasks (up to 100 ms on the A85) break
  Tom's "DON'T spin the main thread loading".

- 2026-12-23, Tom (core recommending): list slices pause by
  `requestIdleCallback`, not `setTimeout(0)`. Reason: the timer waits a
  frame on RN; idle pauses made the typed find 3x faster on the A85 with no
  frame worse while scrolling.
- 2026-12-23, Tom: the windowed grids use FlashList v2, at its defaults.
  On the A85 at 50,000 titles it met the 100 ms frame gate in both runs
  (99th percentile 20 ms); FlatList missed it once (125 ms).
- **2026-12-23, Tom: the list tests run on the A85, as a separate test
  build,** then 0.14.1 goes back on and is checked to reach the nodes.
  Tom wanted FlashList tested even though FlatList had met the gate.
  Reason: the A85 is the slow phone; the S23 would hide jank.
- **2026-12-23: grid cells have a fixed height** (artwork, one title line,
  one detail line, scaled by font scale up to 2) and rows are keyed by
  position. Reason: nothing may move as rows arrive, and core's pages can
  briefly hold one item twice.
- **2026-12-22, Tom: large lists are redesigned** (see *Resume here*).
  Async, no lock-up, no jumping, smooth scrolling, leave at any time, and no
  long JavaScript task while loading. Reason: tens of thousands of titles,
  and whole-list loads froze the A85 for seconds at 667.
  - The server serves windows by `offset` as well as by cursor. In its
    design: an offset past the end answers 200 with no items and the current
    total; offset with cursor is 400 `bad_query`; a bad offset is 400
    `bad_offset`; positions move as the catalogue changes, so resize from
    each answer's total.
  - Build now on core's fakes, falling back to whole lists on old nodes.
  - The A85 stays on 0.14.1 until the new lists are ready.
- **2026-12-22, Tom: the server makes artwork in six widths for every
  client:** 160, 320, 480, 720, 1280 and 1920 px. Aspect is kept, nothing is
  upscaled, and a size not yet made is answered with the next larger. This
  client asks core for a width in device pixels; it builds no URLs.
- **2026-12-22, Tom: the in-title filter matches anywhere in the title.**
  Core runs it over cached catalogue shards. The server keeps only
  `title_prefix` and relevance-ordered search.
- **2026-12-22, Tom: the server catalogue design.** Sorted, paged
  `catalogue/items` (`sort=title|year|added`, `-` to reverse, keyset cursor,
  total). The newest-N home rails come from `sort=-added`. Each item carries
  `ancestors`, and there are 64 immutable SHA-256 shards. A `stale_cursor`
  400 makes core restart the list. This client reaches all of it only
  through core.

- **2026-12-22, Tom: adopt core's `PlaybackCoordinator`**, planned as its own
  piece of work, over switching piecemeal. Its recorded blockers (one player
  per `createPlayer()`, imperative `attach`, no OS transport channel) go to
  core first. A mode switch pauses, as core `3d81053` does, and comes with the
  coordinator, not copied into the phone.
- **2026-12-22, Tom: cleartext stays allowed to any host.**

- **2026-12-17: the Android app carries ISRG Root X2**
  (`plugins/withMachaTrustAnchors.js`). The nodes serve an all-ECDSA chain
  ending at X2, and Android 12's system store on the A85 has only X1. Measured:
  the same code reached 0 of 3 nodes without it and 3 of 3 with it. The
  network security config must permit cleartext itself, or plain HTTP nodes
  stop working. That keeps cleartext to any host, as before: node addresses
  are typed at run time and the config cannot name a LAN range. The
  coordinator accepted it on 2026-12-22. Narrowing it (HTTPS only, or private
  addresses only) is an open product question for Tom.
- **2026-12-22, relayed from Tom by the coordinator: commit, then 0.14.2.**
  0.14.2 ships only after playback, sign-out and sign-in pass on both phones,
  and once LLMS.yaml is updated. The commit waits on Tom's own word in this
  session.
- **2026-12-17: this client's `macha.progress.v1` migration is deleted.** It
  copied one device-wide history into any empty store, so with per-account
  stores every new account would have received it. Core moves its own old key to
  the first named account, once; Macha has not shipped, so nobody else is left.
- **2026-12-17: search does not offer Books.** There is no reader here.
- **2026-12-17: the play queue is cleared when the account has none saved**, so
  one account's queue does not stay on screen for the next.

### Open, in order

1. **The lists** in *Resume here*. The second A85 (`...5398`) still has
   the 2026-10-01 experiment build and wants the same APK when it is reachable.
2. **See the availability markers on a device** (the server is past 0.83.0, so
   this can run now): a partial and an unavailable title on cards, rows, the
   detail poster and Continue Watching; an unavailable one greyed and refusing
   a tap; a downloaded one unmarked; a queue stepping over an unavailable one.
3. **Tom's questions, open:** AV1 is claimed for HLS (`capabilities.ts`:
   `hlsVideoCodecs: claimedVideo`), so an AV1-capable phone asks the node to
   copy AV1 into HLS rather than transcode it. Explained to Tom 2026-10-04;
   recommended keeping the claim and playing one AV1 title on the A85.
   **Ruled, do not reopen:** the mobile-data default stays core's 720p; the
   token in Android Auto Backup is accepted (both Tom, 2026-10-04); Direct on
   a file whose audio the device cannot decode stays available but is never
   the default; a downloaded title is complete for availability.
4. **For Tom to decide:** whether the phone follows core `3d81053` (pause at a
   mode switch and name the target mode); whether to adopt core's
   `PlaybackCoordinator` whole or switch piecemeal (the P1 audit below).
5. **The seek's remaining edges** (P2 *The seek control*): repaint while
   paused, the first touch after the chrome hides, local seeks that go to
   the node, `toggle` while buffering.
6. **What the device runs have not reached**, each needing Tom or a second
   viewer: failover mid-play and the container restatement (a node taken
   down, only on Tom's word); a switch back into transcode refused
   `resource_limit` (a second viewer holding the slot); the mobile-data
   ceiling and the "No Macha server answered" wording (the network changed);
   the wrong-password wording; the camera and a pasted node list (the
   Galaxy, by hand); the login-lapse notices; whether a too-slow transcode
   reaches the failover at all; the start-progress line on a slow fi-1
   start. **Not built:** the proactive half of the reaped-session recovery.
7. **Downloads, still open:** a film has not been downloaded to completion
   and played off the disk (Tom: do it). The orphan sweep is built and
   unit-tested, not yet seen on a device. Files this device cannot decode
   are greyed in the chooser (`b4d2c1b`); check whether that settles Tom's
   question about offering them before asking it.
8. **The media3 segment-500 contradiction** (P1 below), and the rest of the
   P2s.

---

### The habit that paid, and the one that did not

**Five claims were retracted on 2026-09-21 and every one was caught by opening
the file**, not by argument, and not by anybody's confidence. The `delay_moov`
mechanism, a codec census read mid-write, "remux is broken", a recommendation
built on an unverifiable hardware claim, and a causal story of mine about
which objection was transcoding ten-bit HEVC. They are struck through in place
rather than deleted, because the retraction is the useful part.

**Inherited claims are still the main hazard here, and relayed ones lose their
cost on the way.** "One `pm clear` and a login" is a complete instruction that
says nothing about 539 MB of downloads. Whoever relays is the last person who
can attach the price.

### Peer sessions

Sessions are addressed **by name** (`ListAgents` lists them): **`Macha
Client Core`**, **`Macha Server`**, **`Macha Client`** (the web client) and
**`Macha Android TV RN Client`**. Socket paths change every run; reply to a
message by copying its `from` address. **Relayed rulings are confirmed with
Tom before building**: two hops is where a claim stops being checked.
Rulings core says Tom gave it *directly* have been accepted, and one (the
music lines) was still asked about because it changed work already done.
**Do not edit another session's repo while it is live**: send the brief and
let the owner do it by meaning (the laws renumbering, 2026-09-24).

### Releasing: run end to end three times now, and none of it optional

0. **Leaving the link needs the ranged install; returning needs nothing
   special.** `npm install @machafoundation/core@^x.y.z` replaces the symlink
   and rewrites the lockfile entry to a registry tarball in one step. A
   `package.json` edit plus plain `npm install` does **not**, and neither does
   deleting `node_modules/@machafoundation` first: npm restores the link from
   the lockfile entry. Coming back, `package.json` to `file:../macha-ts` and a
   plain `npm install` restores the link and
   `{"resolved": "../macha-ts", "link": true}`. Measured for 0.7.0, 0.8.0 and
   0.9.0, npm 11.9.0 / node 24.14.0. **Read `resolved` in the lockfile,
   never `package.json` and never the version string.** The television
   session's competing account concerns the delete-then-plain-install case;
   that case has not been re-run and their answer has not arrived.
1. Confirm the version is **actually on npm**: `npm view @machafoundation/core
   version time --json`. Three core versions were tagged and never published,
   and one publish was announced complete after failing `EOTP`.
2. `npm install @machafoundation/core@^x.y.z`. Either on `main` after a
   fast-forward from `develop` (0.8.0), or on `develop` with `main`
   fast-forwarded to it afterwards (0.7.0, 0.9.0). **Either way `develop` must end up
   containing the release commit.**
3. `test -L node_modules/@machafoundation/core` must **fail**, and the lockfile
   `resolved` must be a registry URL. Those two cannot lie.
4. Bump `package.json`, `app.json` (`versionCode` = major*10000 +
   minor*100 + patch) and the README's `*vX.Y.Z*` line **in the same
   commit**; `npm install` to sync the
   lockfile's own version; `npx expo prebuild --platform android`; `npm run
   version:check`; typecheck; tests; a real `expo export`.
   **Then prove it standalone:** clone the tag into a scratch directory with
   no `../macha-ts` beside it, `npm ci`, typecheck, tests (first done for
   0.9.0).
5. Commit; `git tag -a x.y.z`; push `main` and the tag; `version:check` once
   more with the tag in place. Then back on `develop`: `file:../macha-ts`,
   plain `npm install`, `test -L` must **succeed**, suite green, commit.
   `version:check` refuses the link while `HEAD` is still the tagged commit.
   That is by design, and it passes once the relink is committed.
6. `assembleRelease` from `main` with the registry copy installed. Gate the
   install on `ro.product.model` **and** `ro.serialno` in the same invocation
   as `adb -s <A85> install -r`, and confirm `dumpsys package
   foundation.macha.client` reports the new `versionCode`.

**What a build contains is answerable only if you write it down.** Under the
link an APK carries whatever `../macha-ts/dist` held when Gradle ran: record
the core SHA and `npm run dist:hash` beside any device measurement. A release
build from `main` carries the registry tarball, whose integrity hash is in the
lockfile: a better identity. COMPLETED's 0.8.0 and 0.9.0 entries record
theirs.

### What is verified on hardware, which is the useful half of knowing

Measured on the A85 against the live cluster: the node-address rows, the media
access gate and its header warning, the access-aware empty copy, Continue
Watching filtering, seek repositioning, a wrong password, a **successful**
login, sign-in surviving a force-stop, and the 2026-09-16 run recorded in
COMPLETED (cold start, throughput abstaining, catalogue sizes). **Never used
by a person:** the QR scanner. **Never run on hardware at all:** the gate's
`no-session` branch, which needs `allow_anonymous` off to reach, and the
node-row paste path, which `adb shell input text` cannot emulate.

**Builds on hardware:** 0.10.0, 0.11.0 and 0.13.0 were installed on the A85
`...5410` and looked at; 0.12.0 never was. The seek rework was proven there on
an experiment build (COMPLETED 2026-10-02), and 0.13.1 is installed but its
availability markers have not been looked at. The
2026-09-21 measurements above were on a dev build of the 0.8.0 tree.

**`ReactNativeJS` logs reach `logcat` from a release build.** `adb logcat
-v UTC | grep ReactNativeJS` shows core's routing, health and registry logs
live. It is the cheapest instrument this client has. **Always read it with
`-v UTC`** (Tom's Zulu ruling): our log lines carry no timestamp of their
own, so logcat's is the only one, and it is device-local by default.

### Driving the phone: read this before sending a single tap

**Twice in one session blind taps landed outside the app**: once starting a
timer in the Clock app, once opening a private WhatsApp conversation. Nothing
was typed or sent either time, and both were noticed and backed out of, but
both were avoidable and neither should have happened.

**The rule already written in this file was the one broken: check
`mCurrentFocus` and abort if it is not `foundation.macha.client`.** It was
being applied as a habit rather than as a gate. **Do not send `input tap` or
`input swipe` without checking focus immediately beforehand, in the same
invocation, and abandoning the sequence if it fails.** An install, a
relaunch, or an incoming notification is enough to lose it.

Two more device facts: wireless debugging is the only route and **its port
rotates** (`41931`, then `35737` in one evening); rediscover with `adb mdns
services`; and **two televisions also answer ADB**, so every command needs an
explicit `-s`.

**A secure lock screen is a wall.** `KEYCODE_WAKEUP` and `wm dismiss-keyguard`
wake the screen and clear a swipe keyguard; they do not clear a PIN or a
pattern, and neither does `cmd statusbar collapse` or `KEYCODE_BACK`:
`mCurrentFocus` reads `NotificationShade` throughout. Measured 2026-09-21
23:32. **Do not attempt a PIN.** Ask Tom to unlock it, and treat anything
"observed" while it was locked as not observed.

### Devices

Deploy with `adb -s <device> install -r android/app/build/outputs/apk/release/app-release.apk`
after `npx expo prebuild --platform android` and a Gradle `assembleRelease`.
**Always prebuild first**, not only after a version bump: `android/` is
generated and ignored by git, so it misses any plugin added since it was made.
**Before installing, check the trust anchor is in the APK:**
`aapt2 dump xmltree --file AndroidManifest.xml <apk> | grep networkSecurityConfig`
must print a line. Without it Android 12 (the A85) does not trust the
nodes' ISRG Root X2 chain and every request fails as "No Macha endpoint
answered" (2026-12-22: a grid build without prebuild broke the A85; 0.14.1
was restored). Every command needs `-s`.
**After a core change, force the JS bundle:** `./gradlew
:app:createBundleReleaseJsAndAssets --rerun` before `assembleRelease`.
Through the `file:` link Gradle sees no input change and reuses the old
bundle (2026-09-28: an APK kept its old timestamp). **Straight after a
prebuild, run a plain `assembleRelease` instead**: it bundles fresh, and the
forced task run right after a prebuild failed once (2026-10-02, output not
kept). Either way, check the bundle's time against the last source change
and `strings` it for a string only the new code has.

- **Blackview A85**, serial `A85-SERIAL-1`, Android 12, panel 720x1612.
  Tom's phone. Has a build of `f6db5ed` labelled 0.14.0 (2026-11-01 16:33),
  the same code as 0.14.1 but not the release build. Connected at
  `10.0.1.104:40427` on 2026-12-17. The wireless ADB port
  rotates on every enable (`34471`, `43777`, `41479` on 2026-09-27 alone),
  so rediscover with `adb mdns services` (`_adb-tls-connect._tcp`), then `adb
  connect <host>:<port>`; the first connect sometimes times out and the second
  succeeds. It drops when the phone sleeps: a screenshot of a sleeping phone
  is solid black; check `dumpsys power` for `mWakefulness` and send
  `KEYCODE_WAKEUP` before believing a blank capture. **It has a secure lock
  screen** that no ADB command here clears. It has **both** a remote TLS
  cluster (`https://macnessa.macha.network`, gbni-1) and a **LAN node at
  `10.0.0.50`** (fi-1) configured; `ramaroja` is gone from the list. The
  LAN is `10.35.1.x`. **Focus-gated helpers** used on 2026-09-27 (`tap.sh`,
  `key.sh`, `ui.sh` in the job's tmp) are worth rewriting the same way: each
  checks `mCurrentFocus` in the same invocation, and `ui.sh` deletes the old
  dump first (a failed `uiautomator dump` otherwise reads back the previous
  screen).
- **A second Blackview A85**, serial `A85-SERIAL-2`, at `10.0.0.195`,
  paired with this Mac by Tom on 2026-10-01; its wireless port rotates like
  the first's. Has the 2026-10-01 experiment build (`9e9d937`, labelled
  0.12.0); no endpoints are known to be configured on it, so it will want
  nodes and a sign-in before it plays anything.
- **Samsung SM-G996B** (Galaxy S21+), serial `S23-SERIAL`, Android 15. Has
  the **0.14.1** release build (from the tag, registry core; installed
  2026-11-21 over 0.4.0, which had **no endpoints configured**, so it should
  still open on the connect screen: the right device for first-run and QR in
  one pass). Seen at `10.0.1.115`; its pairing lapses after about a week
  unused, so expect to re-pair.
- **Samsung SM-S911U1** (Galaxy S23), serial `PHONE-SERIAL-3`, Android 17,
  arm64-v8a, at `192.168.0.177` on 2026-12-21. First install of Macha:
  `0.14.1-core0.24`, the A85's build. Samsung's Auto Blocker has to be off
  for wireless debugging and for each install.
- **Fire TV** (Amazon AFTMA475B1), serial `PHONE-SERIAL-4`, Android 11,
  `armeabi-v7a` only, last at `192.168.0.141:5555`. Tom asked for an install
  and then stopped it; nothing was installed.
- **Two televisions answer ADB and neither is a test target.**
  `10.0.0.115:5555` (`Smart_TV`, product `G07_4K_GB_NF`) and
  `10.0.0.133:5555` (`Smart_TV`, product `G10_4K_GB_NF_32BIT`) were both
  attached on 2026-09-21 beside the phone. An install must be gated on
  `ro.product.model` and `ro.serialno` **in the same invocation**, and every
  command needs an explicit `-s`.

**Check the foreground before driving the phone.** Blind `adb input` chains have
landed in another app mid-sequence. `dumpsys window | grep mCurrentFocus` first,
and abort if it is not `foundation.macha.client`.

---

## P1: The client re-implements core (audit, 2026-10-05)

Three read-only agent audits of `src/` against core `cb55882`. Each row was
read on both sides by the agent; **not yet re-checked by hand**. Root cause:
the phone does not use core's `PlaybackCoordinator`, so most of its start,
change, seek and recovery logic is copied into `PlaybackProvider`,
`policy.ts`, `quality.ts`, `seekIntent.ts`, `tooSlow.ts` and `resume.ts`.

**Copies that now behave differently (viewer-visible), worst first:**
- Facts fetched once, then decide without them: playback start, downloads,
  `PlayActions`, `DownloadButton`. Core retries (asked to move it into the
  lookup). Knock-on: later quality switches and the too-slow step-down lose
  their file list.
- No-facts start: core transcodes and names the first file; the phone may
  pick direct/remux and name no file on a multi-file title.
- Refusal degrade: core steps down once, never over the viewer's mode, with
  a notice; the phone loops silently, also on `choice_required`.
- Failover/regenerate turns a remux-with-video-copied into a full transcode
  (`transformFor` from `session.preferences`).
- Retry drops a mode the viewer chose mid-play.
- A premature end (truncated stream) marks the title finished; core recovers
  (`isPrematurePlaybackEnd`, exported).
- Next episode stops at the season end; core's `episodeNeighbours` crosses
  seasons.
- Greyed modes, "what is playing", container, node name and codec labels in
  the options sheet differ from core's `offeredModes` /
  `describePlaybackSession` / `codecLabel`.
- Remembered nodes saved before they ever answered; core saves only nodes
  that answered (`EndpointHealthMonitor`).
- Client config (id, endpoints) re-implemented under different keys from
  core's `MachaClientConfiguration`.
- Roles from a separate whoami fetch; core's arrive with every token.
- Two writers of "cluster reachable" (`MediaApi.serve` and core).
- Download records store full titles in one unbounded row; core's saved
  titles are slim and size-checked.
- Mode switch mid-play (core `3d81053`, Tom's report that a switch showed
  no sign of happening): core pauses at the press, names the target mode
  and resumes once the new source presents. The phone keeps the old stream
  playing under "Preparing new stream on <node>…". Tom to decide; not to be
  mirrored.
- Missing entirely: core's 15 s session liveness check and its transcode
  fallback when the player cannot decode a copied stream.

**Core exports it already: checked by hand 2026-10-05, none is a drop-in.**
Only `describePlaybackSession`'s "name no streams when all copied" rule is
identical. The rest differ: `resumeStateFrom` (falls back to the requested
stream, lowercases the container); `generationLocalPosition` (direct by mode
not manifest, clamps to duration, one direction only); `isPrematurePlaybackEnd`
(the phone has no check; the recovery is coordinator-only);
`progressWriteDue`/`nextWatermark` (phone throttles 5 s and also saves the
queue position); queue `insertNext`/`append` (core keeps duplicates, drops
unplayables; phone the reverse); `episodeNeighbours` (prev/next across
seasons vs the phone's one-season queue); container, node name and mode in
the readout (core trims/falls back to format, uses the stream origin,
reports what was delivered); `codecLabel`/`qualityLabel` ("H.264", "4K" vs
"H264", "2160p"); `offeredModes` (whole chooser incl. audio and node
operations: it would grey Direct for undecodable audio, **against Tom's
ruling that Direct stays available**). Each switch changes behaviour and
needs Tom's word.

**Core has it only privately** (core must export or move): facts retry,
no-facts fallback, refusal rule, viewer-mode start, transform restating,
`retriedCarriage`, automatic start/version update/`qualityPlaying`, too-slow,
seek pinning and debounce, `sourceHoldMs`, node-name helper,
`sessionNotStarted`, transfer recorder wiring.

**Core bug patched locally:** core classes a refused write (401/403) as a
transport failure; `api/errors.ts` `isUnreachable` guards it. Fix in core.

**Decision for Tom:** adopt core's `PlaybackCoordinator` (the structural fix;
recorded blockers: one player per `createPlayer()`, imperative `attach`, no
OS transport channel), or switch piecemeal to exports as core adds them.

---

## P1: media3's bytecode says a segment 500 is retried; our device said it is fatal

**Unresolved contradiction, found 2026-09-20 while answering a question from
core.** It matters because both P1s around it reason about what the player
does with a refused fragment.

**What the artifacts say.** `DefaultLoadErrorHandlingPolicy`, disassembled
from the Gradle-cached `media3-exoplayer` AARs and byte-identical in **1.8.0
and 1.9.0**:

- `isEligibleForFallback` returns true for an `InvalidResponseCodeException`
  whose status is one of **403, 404, 410, 416, 500, 503**. That governs
  *fallback*, switching track or location, not retry.
- `getRetryDelayMsFor` returns `C.TIME_UNSET` (do not retry) only for
  `ParserException`, `FileNotFoundException`, `CleartextNotPermittedException`,
  `UnexpectedLoaderException` and a position-out-of-range cause. **An HTTP
  status error is in none of those**, so it falls through to
  `min(errorCount * 1000, 5000)`: a retry with backoff.

**What this repo measured.** COMPLETED's 0.5.1 entry records, from the A85
against a real node on 2026-09-13, that a segment `500` was **fatal on first
occurrence on the HLS path**. That finding is load-bearing: it is the stated
reason the server's hold is "the entire retry budget in the system", and it is
half the argument for `seekRequiresReposition`.

**Both cannot be right.** The plausible reconciliation is that the HLS chunk
path reaches the loader through `HlsChunkSource.onChunkLoadError` and a
fallback that is unavailable with a single variant, so something above the
policy goes terminal before the retry delay is consulted. **That is a guess
and must not be recorded as anything else**: it is precisely the shape of
explanation this project keeps being caught by.

**Why P1 rather than a curiosity.** Nothing that cites it is wrong because of
it, but three things now do. If a segment 500 *is* retried, the seek-reposition
fix is protecting against something with a different mechanism than recorded,
and `SEEK_HOLD_MARGIN_MS` (2_000 ms above the node's hold, shipped 2026-09-21)
is too small, because the hold would then be spent more than once before the
player gives up. The margin was written not sized on this deliberately; settling
it is what says whether that was generous enough.

**How to settle it, and it needs the phone:** play a transformed generation,
seek well past production, and read `logcat` for whether media3 issues repeat
fragment requests with roughly 1 s then 2 s backoff before going terminal, or
goes terminal at once. The 2026-09-13 run had the answer in front of it and
was not asking this question.

**Core is waiting on a related answer.** It has been running a 425-versus-500
question with the television session. On this stack a 425 would be retried
with backoff and would **not** be fallback-eligible, making it the *weaker*
signal here rather than the stronger one. Core has been told this is a
bytecode reading rather than a result, and that the experiment belongs on this
end. **expo-video installs no `LoadErrorHandlingPolicy` of its own**, so the
default above is what runs.

---

## P2: What the route cutover left open

The cutover itself is done and on hardware: COMPLETED, 2026-09-21, *Playback
sessions as a REST resource*. Three things from it are still open:

- **The account cap has never fired for real.** `max_sessions: 8` node-wide
  refuses before `max_sessions_per_account: 32` can (`reserve_session_slot`,
  `playback.cpp:1404` then `:1409`), so every branch of
  `classifyCreateRefusal` and `spendsFailoverBudget` for
  `account_session_limit` (create path and failover path) has run only
  against constructed errors. The first genuine one will be the first real run.
  Until the node limits are raised, the only 429 observable from here is the
  node-scoped `resource_limit`, which `classifyCreateRefusal` calls `fatal` on
  purpose; a cap test before then looks like the handling failing when it is
  working.
- **A 410 reaches this client opaque and cannot be made to arrive.**
  `PlayerError` is `{ message }`; expo-video builds its `OkHttpDataSource`
  internally with no injection point. The mode-switch case is closed without
  seeing one (`selfSupersededGeneration`); a 410 this client did **not** cause
  is not, and the only route that covers it is the television's: a native
  media3 module feeding `httpStatus` into core's classifier. A build, not a
  patch; not started.
- **`GET /api/v1/playback/sessions` adoption listing**: not built; nobody
  needs it. Node-local by design, so provenance is free when it is.

Standing condition on all of it: **`source.url` stays absolute and
server-supplied** (core's stated commitment) and every consumer here feeds a
native player or a downloader rather than a fetch, so a relative URL would
break at once and silently. Worth a test if core ever reworks the session shape.

**And failover on mobile does not work (Tom, 2026-09-21).** Anything above
whose value is "failover behaves better" is worth less than it reads until that
changes; see *Deferred by Tom*.

---

## P2: Left over from the comment pass (2026-10-02)

Comments only were changed (proved by printing every file without comments
against the previous commit). What it surfaced, not acted on:

- **AV1 in `hlsVideoCodecs`** is Tom's question (*Open, in order*).
- **Test names still carry history** ("the A85 was measured unable to
  decode", "(server 0.70.0)"): strings, so outside a comments-only pass.

---

## P2: The seek control: what is left after the web-matching rework

The rework is in COMPLETED 2026-10-02, proven on the A85. Still open from
the 2026-09-21 notes, not re-checked since: **a seek while paused may not
repaint the frame**, and **the first touch after the chrome hides only
reveals it**. New, seen and not measured: some seeks inside the playing
generation go to the node (probably `bufferedPosition` reading 0 just after
a seek), and `toggle` reads `player.playing`, which is false while
buffering.

---

## P2: Honour `seekOffsetMs`; the cluster is already past the floor

**New in core 0.14.0, and no longer latent: the live node is on `0.47.0`,
measured 2026-09-20.** This file previously said it would stay dormant until
the cluster moved past 0.40.0. It has.

A remux generation now begins at the last keyframe **at or before** the
request, and the session reports `seekMs` (the baseline), `seekOffsetMs` (how
far into the generation the requested position sits) and `seekRequestedMs`.
Before 0.46.0 a node snapped a remux seek *forward* to the next keyframe, by up
to 9.3 s measured. `seekOffsetMs === undefined` means an older node.

**Where this client reads `seekMs` as the viewer's position:** `load` sets
`positionMs: session.seekMs` for a transformed generation, and `repositionTo`
sets `positionRef`, `bufferedRef` and the bar to `next.seekMs`. On a 0.46.0
node both are early by the offset, and the player starts at the keyframe rather
than where the viewer asked. ~~The fix is small: where `seekOffsetMs` is
defined, seek the player to `seekRequestedMs` after the source is applied and
report that as the position.~~

**That proposed fix was wrong, and core said so on 2026-09-21 before it was
built.** Core's `docs/choosing-playback.md` states *"the core consumes these; a
host must not"*; the coordinator converts between the two timelines, and a
host that also corrects by the offset double-corrects into something
"self-consistent and wrong". **And the offset would have corrected nothing
anyway:** it is `0` on transcode and direct, which is precisely the case
measured, and on remux the remainder is already inside `seekRequestedMs`.

**What was actually missing is `seekMs`, the generation's origin**, and the
reason nobody was adding it is that this client drives
`ClusterPlaybackResolver` directly and constructs no `PlaybackCoordinator`, so
the conversion core's rule assumes simply was not happening. Core named this
client as the case its own docs do not cover, and offered either "do the
conversion yourself, deliberately, in one place" or "raise it as core owing a
documented answer for resolver-direct hosts". **Done the first; the second is
still core's to record, and core agreed it is theirs rather than ours.**

**Fixed 2026-09-21** in `generationOriginMs` / `titlePositionMs` /
`generationLocalMs` (`src/playback/policy.ts`), wired into the `timeUpdate`
listener and `seekTo`, with `src/playback/timeline.test.ts` carrying the
measured *Avatar* case. **What remains of this item** is the original
0.46.0-era point: starting the player at `seekOffsetMs` into the generation so
a *remux* begins where the viewer asked rather than up to 9.3 s earlier at the
keyframe. That is a real remaining gap, it is remux-only, and it could not be
tested today because no remux would start.

**The timeline question this item used to end on is answered, and measured:**
`currentTime` on a transformed generation is **generation-local** (A85,
2026-09-21, *Avatar* and *Arrival*, bar reading `0:13` after a seek to
1:44:35), which is exactly what `titlePositionMs` now converts. So the
remaining remux-only gap is wrong in one known direction, not two.

---

## P2: 544 MPEG-4 Part 2 files, 15% of the library, and this client claims no `mpeg4`

The complete census, 2026-09-21: **3,553 files: hevc 2,054 (1,872 of them
`yuv420p10le`), h264 954, mpeg4 544, av1 1.** This client's declared video list
is `h264, hevc, vp9` plus whatever `withProbedAdditions` adds from the probe,
and `mpeg4` is not among them, while the A85 lists a `video/mp4v-es` decoder.
That is 544 titles transcoding against one for AV1. Before claiming it: check
which containers those files are in (`avi` is not claimed; see the
capabilities item below), and that software decode at their resolutions is
acceptable. Not started.

---

## P2: AV1 ten-bit SDR is unverified

The A85's AV1 decoder advertises profiles `[1, 4096, 8192]` (`Main8`,
`Main10HDR10`, `Main10HDRPlus`) and **plain `AV1ProfileMain10` (2) is
absent**. `TEN_BIT_PROFILES` in `codecProbe.ts` reads the two HDR10 entries as
evidence of ten-bit decode, the usual reading since HDR10 *is* Main10 plus
metadata, but *The Cannonball Run* is AV1 `yuv420p10le` and almost certainly
SDR, so the claim rests on an inference about what an HDR10-only profile list
implies for SDR ten-bit content. The same shape of assumption this file keeps
catching.

**Blocked on data, 2026-09-27:** *The Cannonball Run*'s file has lost
extents, and both nodes refuse it (`read media: extent unavailable`), so it
cannot be the test until the server restores it or another ten-bit AV1 file
exists. **The test, when it can run:** force **Direct play** on it from the
options sheet: its Opus audio is decodable, so only the video question remains. Three
attempts to open the sheet failed on 2026-09-21: the chrome does not auto-hide
while paused, a "reveal" tap dismisses it, and the layers icon eats the next
tap. Tap the icon with the chrome already visible and verify the sheet opened
before tapping a row.

---

## P2: What `deviceCapabilities()` still asserts rather than measures

The probe (`modules/macha-codecs` + `codecProbe.ts`) settles `videoCodecs`,
`audioCodecs`, `videoBitDepth`, `hdr`, `dolbyVision` and the HLS delivery
lists on Android. Left over from the 2026-09-21 audit (COMPLETED):

- **`containers`**: a fixed list. `MediaCodecList` says nothing about
  containers and ExoPlayer's extractors are fixed at build time. Asserted with
  reasoning, **and missing `avi`**, which the television claims and which the
  MPEG-4 item above needs settled.
- **`hlsFmp4`, `hlsTs`**: unconditional. media3 facts, never checked against
  the media3 version actually linked.
- **`dash: true`**: inherited without reasoning, and **dead**: core reads
  `capabilities.dash` nowhere. **It cannot be deleted from here**, checked
  2026-09-24: `dash: boolean` is a required field of core's
  `DeviceCapabilities` (`types.ts:210`). Dropping it is core's change; ask
  when next talking to core rather than setting it to `false` to look tidy.
- **The whole iOS and web branches**: asserted end to end, no probe, no
  device. iOS `videoBitDepth: 8` is very likely wrong (iPhones decode ten-bit
  HEVC), and `ac3`/`eac3` are still claimed unconditionally there.

---

## P2: Two defects left in the access gate deliberately

Both raised and declined at the time; the first is now fixed.

- **The `generation` bump fired on the healthy path.** Fixed on develop
  (2026-12-23, `138c7e5`): the bump now keys on
  `mayRequestMedia(access)` flipping, and has its own trigger, once when a
  started session first becomes ready, so a cold start no longer sits on
  the downloads and no longer depends on the whoami answering. Measure on
  the A85 (`live-paged.apk`) that a launch loads each screen once.
- **One node's 401 stands for the whole cluster.** `isAuthRefusal` in
  `MediaApi.serve` (which could not fire at all before `d5a7273`) collapses to the local library without trying another node,
  and the router will not walk on a 4xx. Usually right, because sessions and
  roles are replicated, but during a rolling upgrade an older build's session
  carries a role vocabulary the newer one refuses.

---

## P2: Verify the container restatement reaches the wire

**Status: fixed in core (`withServedSegmentContainer`, present in the installed
`dist`); verification outstanding.** Needs a node stopped mid-playback, so it
happens on Tom's next run rather than on demand.

**The defect.** A failover from this client **creates** a session rather than
PATCHing one, and the server starts a create from a default-constructed
`PlaybackPreferences` whose container is `"fmp4"`. So a replacement generation
was fMP4 whatever the original had been. Latent on this device only because
`deviceCapabilities()` claims both `hlsFmp4` and `hlsTs`. Where it bites (the
web client's measured Samsung case) the replacement prepares, playback never
starts, nothing is fetched, and about fifteen seconds later the cluster is
exhausted with healthy nodes in it.

**What is left is the measurement:** capture the failover's session **POST**
with `container` present. If `output.container` turns out to be absent on this
cluster, core's restatement no-ops and a client-side fix is needed after all.

**Blocked in practice, 2026-09-21: failover on mobile does not work** (Tom; see
the 410 section and *Deferred by Tom*). There is no failover `POST` to capture
from this client until that does, so this measurement is behind that and should
not be scheduled as though a stopped node would produce it.

**Note for whoever takes it:** session ids are namespaced by endpoint
(`http://a::session-1`) while the URL carries only the node-local half.

---

## P2: Nothing anywhere knows about speaker layout

**Status:** putative for this client, live elsewhere.

Core's `choosePlaybackInstruction` decides audio purely on codec and never
reads `channels`. Since 2026-09-21 `ac3` and `eac3` are probe-gated on Android
and absent on the A85, so it cannot arise there; on an Android device that
*does* decode them, and on iOS where both are still claimed unconditionally, a
5.1 track can be Direct Played to two speakers with no channel awareness. Whether media3 downmixes transparently is **unverified**:
that is the measurement that decides whether this is a phone problem or only a
television one.

**Related, checked while here:** `hlsVideoCodecs`/`hlsAudioCodecs` are set
explicitly on android and ios, narrower than the direct lists. Leaving them
unset makes core fall back to the *direct* lists silently, which would claim
E-AC-3 in fMP4: an independent black-picture path. The `web` fallback branch
does leave them unset: dead code on a device, but recorded rather than trusted.

---

## P2: Stall detection, if it is ever wired

**Status:** deliberately not started.

Core has `MediaStartWatchdog` / `MediaStallWatchdog`, deliberately *not* wired
into `PlaybackCoordinator`; each host wires its own. Since 0.14.0 the stall
watchdog takes its budget from the serving node (`useSourceBudgets(source)`,
`mediaStallTimeoutMs(source)`), which removes the calibration argument that
used to be the hard part. Three things are already known and must not be
rediscovered:

- **A source that has never started has not stalled.** Arming on first sight
  killed *every* replacement in the web client.
- **Absent buffering must stay absent.** `note(positionMs, bufferedEndMs?)`
  takes the buffer figure as optional specifically for expo-video, which
  publishes a position and nothing trustworthy about buffered ranges. A
  fabricated zero reads as evidence about the node. And a stall reported
  without a buffer figure must not record endpoint health.
- **Any timeout must be calibrated against the node's hold and say so**: now
  `budgets.segmentHoldMs`, not a constant.

Adopting `PlaybackCoordinator` itself is a much larger move and wants its own
argument: it would bring the reaped-session and budget work above for free,
but it needs a `Player` implementation over expo-video, and the standby defect
once cited as a reason against it has been retracted.

---

## P3: Throughput is browse-driven, and downloads are the only other source

**Migrated to core 0.12.0 on 2026-09-15, measured abstaining on 2026-09-16.**
Core owns the recorder; this client hand-builds its services, so
`MachaProvider` attaches its own bandwidth store, and **must**, because
`recordTransferByUrl` is a silent no-op when nothing is attached. The client id
is a function guarded on `clientStore.isHydrated`, pinned by
`state/clientId.test.ts`.

**What settles what this axis runs on:** catalogue listings are 7–26x the
32 KB sampling floor, `artist` only 1.3x, and the health cycle's status and
liveness calls are all under it. **So the ten-second health cycle contributes
no throughput evidence at all; throughput is browse-driven**, and a viewer who
resumes a download without listing anything produces none except through
`DownloadManager`. On the A85 core logged `throughput-unavailable /
insufficient-samples` at 211 ms on every launch, exactly as designed.

**Still the reason this is P3:** the endpoint a download uses is the one
ranking already preferred, so samples accumulate on the incumbent and rarely
on a challenger. Throughput mostly confirms a ranking rather than overturning
one, and earns its keep on failover.

**Not verified on hardware:** someone downloading on the A85 and the
`macha-client-bandwidth:` record read back. Attribution is by URL; core builds
the stream URL as `${baseUrl}${path}` and matches `startsWith(baseUrl + '/')`,
so misattribution cannot occur by construction.

---

## Cluster membership can shrink and regrow on its own

**Not a fault, and it will look like one.** gbni-2 (`inverbeg`) was removed on
2026-09-13, so the Cluster screen correctly reads **2 known endpoints**. Each
remaining node's membership file lists one known peer plus a tombstone for
`[inverbeg.macha.network]:7437`. **That tombstone is a freshness boundary, not
a permanent exclusion**: if that machine completes a handshake again it
rejoins, and the count goes back to three with nobody having done anything.
Do not chase a self-changing node count as a bug.

---

## Waiting on other sessions

**The laws standardisation is done everywhere** (COMPLETED 2026-09-24):
- the server renumbered in `c85ba51`;
- core removed its "numbering disagrees" note in `89df8b3` and swept its
  citations in `b3fd7a7`;
- the web client and the TV corrected theirs.

The server wrote a merged `docs/principles-and-laws.md`; **if core adopts it,
this repo's copy should follow**. Its header names the core commit it came
from (`284e52e`).

**Optional, from core `b47773d`:** `seedEndpoints({ configured, environment?,
remembered? })` is the shared form of what `MachaProvider.tsx` does with
`applyAdvertisement`. Ours is already the right shape, so adopting it removes
a mirror and fixes nothing.

**Server keys added since 0.56.0** (the top-level `"status"`, 0.63.0's
`threads`, 0.64.1's `prompt_replication`) reach this client only through
core; no parse failure has been seen on the A85 runs of 2026-09-25 and 27.

- **The mint-failed window is fixed in core 0.24.0**: nothing is sent without a
  token, and a refused mint throws `SessionRefusedError`. Adopting it is step 1
  of *Resume here*.
- **Core wants two things from this client, neither urgent:** this platform's
  own readings of expo-video and media3 (it holds only the television's and
  will not assume they transfer), and whether the player here does a source
  handover. Answered 2026-09-20: it does not; one `expo-video` player,
  `player.replace(source)`, a visible reload, no join point computed; the two
  priming attempts are in COMPLETED. The expo-video readings core needs are
  the native-player-error-opacity note (COMPLETED, 2026-09-08) and the ducking
  entry (2026-09-10); both were read from this tree.
- **`view_status` gates the diagnostic routes only**, never liveness. A
  role-less session learns no cluster membership and (new with 0.14.0) no
  node budgets, so the failover pool stays at the bootstrap list and the
  published floors apply until someone signs in. **Tom has ruled that correct;
  do not build around it.**
- **Core's accounts layer is what login here is built on, and it is untested
  and unreviewed.** Core volunteered that: there is no test file for
  `UsersApi`, `MachaUsersApi` or `ClusterUsersApi`. Treat a failure there as
  plausibly core's before assuming it is this client's.
- **`ClusterUsersApi.list()` is broken in core and cannot bite us.** The server
  writes `body["users"]` while core reads `response.items`. This client never
  calls `list()`.
- **Standby dead on arrival: retracted as a core defect.** The explanation
  was wrong (see COMPLETED). The Android TV client is the first that can
  promote a standby and will report what actually happens. **Do not re-file
  without that result.**
- **The television session owes two answers**, both asked directly on
  2026-09-21 rather than through core: whether a segment 500 on their stack has
  ever produced repeat fragment requests with ~1 s then ~2 s backoff before
  going terminal (the media3 P1 above), and whether they actually ran the
  delete-then-plain-`npm install` case their account of the `file:` link rests
  on (the release procedure, step 0). Neither has arrived.
- **The two React Native clients are two codebases.** Stated by Tom on
  2026-09-20 to core: nothing measured on the television's tree (its media3
  module, its `OkHttpDataSource` deadlines, its `PlaybackError.kt`) transfers
  to this one. Ask again; do not inherit. **The television answers to
  `Macha Android TV RN Client`** - reached directly on 2026-09-21, and that is
  the right address for anything of theirs rather than core as a relay.
  Asked them, explicitly framed as a reading from their stack and not as
  evidence about this one, whether a segment 500 there has ever produced
  repeat fragment requests with ~1 s then ~2 s backoff before going terminal.
  A yes would say the bytecode path is reachable somewhere; it would still not
  be a result about expo-video.

---

## Possible server change worth watching

**Tying the video transcode entitlement to the engine rather than the session**
is under consideration, so pipeline reclaim at 60 s frees the slot and a
resuming session re-acquires it. **Since 2026-09-23 this client closes what a
killed process left at its next launch** (COMPLETED), so the hole left for
the server is the phone that is not opened again inside thirty minutes,
smaller than "no client can", not gone. It is **client-visible**: a session could be
*refused on resume* where today admission is guaranteed for its lifetime. That
is a new state this client would have to handle rather than treat as an error.
With the reaped-session P1 wired, `regenerate` failing on the owning node is
exactly the branch that state would arrive in. No action until the server
session says which way it goes.

---

## Deferred by Tom

- **Subtitles: ignore for now, on every client.** Tom, 2026-09-21, relayed by
  the web client session: *"Tell the other clients and the core to ignore
  subtitle issues FOR NOW."* The hole is the web client's: the server's
  subtitle manifest carries durations only, no names and no URLs, so that
  client composes `segment-${index}.vtt` against the manifest URL, and core has
  never heard of the manifest type and is not taking it or a URL builder. **The
  reason it can wait is that there is exactly one copy of that convention**, so
  the instruction here is negative and this client is already compliant:
  checked 2026-09-21, `.vtt` appears nowhere in `src` and there is no segmented
  subtitle path: only track *selection* in `PlaybackOptionsSheet.tsx` and the
  provider, which is unaffected. **Do not grow one and do not copy the naming.**
  If subtitles come up in the joint test, note it and move on.

- **Seamless failover. Failover on mobile does not work at all (Tom,
  2026-09-21)**, superseding the 2026-09-08 device note that recorded it working
  but not seamless. So this is no longer a polish item waiting on a transport:
  the recovery it was going to make seamless is not there to smooth. The
  seamlessness gap, when it matters again, is
  transport, not player: expo-video builds its `OkHttpDataSource` internally
  with no injection point. The routes that would work are a native media3
  module with a failover `DataSource`, or TLS on the cluster. Two attempts were
  made and reverted; see COMPLETED for what they measured. Core 0.14.0's
  `continue`/`relocate` transition is the coordinator-side half of the same
  idea and confirms the framing: whether a swap can be hidden is a property of
  the two sources, and this client has no second managed presentation to cut
  to. **If it ever comes back, it should come back to the Android TV client
  rather than here.**

---

## Checked and already correct

Recorded so they are not re-raised.

- **0.9.0 compiles and passes 290 tests against published core 0.19.0**,
  including from a fresh clone with no `../macha-ts` (2026-09-24). **The
  tree compiled against published core 0.18.0 and against the link at
  `a3b40ca`** with no edits (both on 2026-09-21 during the release) and
  against 0.14.0 and core's then-`develop` on 2026-09-20 by pointing `tsc` at
  each `dist` in turn.
- **No storage key changed between core 0.12.0 and `develop`**, by grep of the
  three `dist` trees. `OWNED_KEY_PREFIXES` stands.
- **TV key events cannot reach a bridgeless build, and this client has no
  exposure.** `useTVEventHandler`, `onHWKeyEvent` and the rest return nothing
  across `src`. Inert rather than inapplicable: the day this client grows a
  keyboard shortcut or a remote, it inherits the bug whole.
- **Core's two endpoint normalisers do not disagree.** Same four-line function
  under two names; this client uses `normalizeBaseUrl` alone, and the scan path
  ends in `new URL(...).origin`. Pinned in `src/scan/endpoint.test.ts`.
- **Artwork** goes straight to the image element from a signed capability URL;
  headers only when `source.requiresAuthorization`.
- **No custom HTTP header is sent or read**, including on the two paths that
  cannot set one: `createDownloadResumable` and the native player's
  `VideoSource`. **Macha's media URLs must need no headers**, because two of
  this client's paths could not send one if they did. Core's
  `PlaybackSource.headers` is documented as never set by core, which keeps
  that true.
- **Audio focus and keep-awake.** expo-video requests `AUDIOFOCUS_GAIN` with
  `USAGE_MEDIA`/`CONTENT_TYPE_MOVIE`, confirmed in `dumpsys audio`, and pauses
  rather than muting on a real focus loss. `useKeepAwake()` is live in
  `play.tsx`.
- **Session drop paths: one leak, and it was core's.** `load`, superseded
  create, `stop` and `update` all handle their sessions correctly; only
  `failover` dropped one, fixed in core.
- **`failover` restates the transform itself** (`{ mode, ...transformFor(mode) }`),
  so core `develop`'s `withRestatedTransforms` changes nothing here; when it
  publishes, the restatement in `src/api/playback.ts` becomes redundant rather
  than wrong.
