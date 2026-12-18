# Radio screen: show the song that is playing

## Intent

The radio screen shows the station name, logo, and the guide's programme,
but not the song. Direct radios (Icecast/Shoutcast, `.mp3`/`.aac`) publish
the current song inside the stream (ICY `StreamTitle`). The page cannot
read it: the media element does not expose it and a `fetch` of the stream
is blocked by CORS. The bundled service can read it, as it already does for
manifests with channel headers.

## Goals

- On the radio screen of a direct (non-HLS, non-DASH) stream, show the
  current song title, labeled with the existing `player.now` string, above
  the guide programme.
- No title, or an unreadable stream: the screen stays exactly as today.
- Titles are shown as the station sends them ("Artist - Title"), as plain
  text.

## Non-goals

- HLS and DASH radios: their ID3/timed metadata is unmeasured and the
  playback path differs. A separate step, after measuring on the TV.
- Stations that publish no title (7 of the 12 direct radios measured): no
  method fixes that; they keep the guide programme.
- No lookup of artist, album art, or lyrics, and no third-party service.
- No title in the desktop preview, which has no bundled service.
- No change to how radios play: the title connection is separate.

## Anti-goals

- Hammering a station: the extra connection must be brief and infrequent,
  and must stop on a station that never answers.
- Stale or wrong text on screen: a title from the previous station must
  never show after a zap.
- Untrusted text reaching the DOM unescaped or at unbounded length.

## Constraints

- The service runs on Node.js 0.12.2: ES5/CommonJS, newer APIs through
  `compat.ts`, `npm run service:smoke` after any change, and
  `bundled-service/AGENTS.md` / `docs/lan-service.md` read first.
- A new app-only Luna method registers with `appMethod`
  (`src/luna-reply.ts`) next to `fetchManifest`; the app side mirrors
  `src/services/manifest-service.ts` and updates its colocated tests.
- Log lines carry no URL, header, or title text.
- Tests and docs use synthetic identifiers only.
- A new `tv.sh diag` event only for a state the report could not otherwise
  show (see Design).

## Approaches

1. **One short request per poll (chosen).** `fetchStreamTitle` opens the
   stream with `Icy-MetaData: 1`, reads to the first metadata block (about
   16 KB, around a second of audio), returns the title, and closes. The app
   asks every ~20 s while the radio screen is shown. Stateless like
   `fetchManifest`; costs a brief extra listener per poll.
2. **A persistent connection per listening session**, with the service
   pushing changes through `serviceEvents`. Fits the "nothing polls"
   rule, but holds a second full-bitrate stream open for as long as the
   radio plays and adds lifecycle state to clean up. Rejected: more
   bandwidth and failure modes for a text line.
3. **Play the radio through the Local proxy and strip ICY in line.** One
   connection and exact timing, but it rewrites the playback path of radios
   that already work. Rejected: too much risk for the gain.
4. **Server status pages** (`status-json.xsl`, `7.html`). Fixed paths that
   differ per server software and are often disabled. Rejected as fragile.

## Design

- `bundled-service/src/fetch/stream-title.ts`: `fetchStreamTitle(request,
  done)`. Reuses `upstream.ts` (redirects, header sanitizing as
  `manifest-fetch.ts` does), adds `Icy-MetaData: 1`. Reads the
  `icy-metaint` response header; if absent, fails with `no_icy`. After
  `metaint` audio bytes reads one length byte (x16 bytes of metadata) and
  parses `StreamTitle='...';`. An empty block is tried once more, then
  returns no title. Timeout about 5 s, at most about 40 KB read, then the
  request is aborted. Returns `{ returnValue: true, title }` (possibly
  empty) or the usual `lunaFailure` codes.
- `bundled-service/src/fetch/service.ts`: registers `fetchStreamTitle` with
  `appMethod`.
- App: `src/services/stream-title-service.ts` (Luna wrapper, like
  `manifest-service.ts`, never rejects) and a small poller owned by
  `PlayerRadio`: starts when the radio screen shows for a direct stream,
  stops on hide/zap, ignores a reply whose channel is no longer current,
  and backs off after repeated failures (stops for that channel after 3
  failed polls in a row).
- Text handling: decode UTF-8, falling back to Latin-1 for invalid bytes;
  strip control characters, collapse whitespace, cap at 120 characters;
  empty or equal to the channel name (case-insensitive) counts as no title.
  It reaches the DOM only through `html` in `player-radio-view.ts`.
- View: a `radio-song` block (`data-key`, so `morph()` pairs it) with the
  `player.now` label and the title, above the guide programme; when it
  shows, the guide programme keeps its own block below. No new copy.
- `tv.sh diag`: one event, `event=player.radio.title` with `outcome=ok|none|failed`
  and `reason=<code>`, on the first poll of a radio session and when the
  outcome changes. Never the title or URL.
- Tests: service unit tests with synthetic byte buffers (metadata after
  `metaint`, empty block, no `icy-metaint`, split chunks, oversize, Latin-1
  bytes), app-service tests, `PlayerRadio` poller tests (zap discards a
  late reply, back-off), view tests (escaping, long title), an E2E check
  that the radio screen shows a title from a stubbed service, and
  `service:smoke` on Node 0.12.2.

## Left to the builder

- Exact poll interval inside 15 to 30 s, and the `radio-song` styling in
  the existing radio screen CSS.
- Whether a title containing only punctuation counts as empty.

## Verification

Unit, E2E, typecheck, lint, `service:smoke`. On the TV: `git pull`, `./build.sh
--install tv`, cold restart, play a direct radio that carries titles (5 of
the 12 measured) and check the line updates as songs change, and that a
station without titles looks exactly like before.
