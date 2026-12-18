# Radio Song Title Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the song a direct radio is playing (ICY `StreamTitle`) on the radio screen, read by the bundled service because the page cannot read it.

**Architecture:** A new app-only Luna method `fetchStreamTitle` in the service opens the stream with `Icy-MetaData: 1`, reads to the first metadata block, returns the title, and closes. The app wraps it like `fetchManifestViaService`; `PlayerRadio` polls it every ~20 s while the radio screen shows a direct stream and renders a `radio-song` block above the guide programme.

**Tech Stack:** TypeScript; service is Node.js 0.12.2 ES5/CommonJS; Vitest (jsdom for components); Playwright E2E.

**Spec:** `docs/superpowers/specs/2026-12-18-radio-song-title-design.md`

## Global Constraints

- Service code: ES5/CommonJS for Node.js 0.12.2, newer APIs only through `bundled-service/src/compat.ts`, logs through `createLogger`, and `npm run service:smoke` passes. Read `bundled-service/AGENTS.md` and `docs/lan-service.md` first.
- New Luna method registers with `appMethod` (`bundled-service/src/luna-reply.ts`), app-only, beside `fetchManifest` in `bundled-service/src/fetch/service.ts`.
- Request `{ url, headers, timeoutMs? }`; success `{ returnValue: true, title: string }` (title may be empty); failures through `lunaFailure` with `errorCode` one of `bad_url`, `denied`, `timeout`, `network`, `too_many_redirects`, `no_icy`, `http_NNN`.
- Reads at most about 40 KB, timeout about 5 s, then aborts the request.
- Render with `morph()` + `html`; the title is untrusted text and reaches the DOM only through `html`. The `radio-song` block carries a stable `data-key`.
- The label is the existing `player.now` string. No new user-visible strings.
- Log lines carry no URL, header, or title text. One diag event: `event=player.radio.title` with `outcome=ok|none|failed` and `reason=<code>`, on the first poll of a radio session and when the outcome changes.
- Tests and docs use synthetic identifiers (`http://host/a`, `ch1`, `Track 1`).
- CONFIG constants, not magic numbers: `PLAYER.RADIO_TITLE_POLL_MS = 20000`, `PLAYER.RADIO_TITLE_MAX_FAILURES = 3`, `PLAYER.RADIO_TITLE_MAX_CHARS = 120`.
- Do not commit: this repo commits only when the user asks, through the `commit` skill with an approved message. Plan steps stop at "tests pass".
- `npm run typecheck`, `npm run typecheck:tests`, `npm run lint` pass.

## Review Focus

- A late reply after a zap (or after the screen hides) must never show the previous station's title: a test where the reply resolves after `beginLoad` of another channel.
- A server that ignores `Icy-MetaData` and streams forever, or sends no `icy-metaint`, or `icy-metaint=0`, non-numeric, or huge: the service must fail with `no_icy` or abort at the byte cap, never hang or buffer unbounded.
- A metadata block split across several chunks, or whose length byte lands on a chunk boundary: the parser must still return the title.
- Hostile or odd titles: markup (`<img src=x onerror=...>`), control characters, a 10,000-character title, invalid UTF-8 (Latin-1 bytes), a title equal to the channel name: all rendered as plain bounded text or treated as no title.
- A station that never answers: the poller stops after 3 consecutive failures for that channel and the screen is unchanged, with no timer left running after `stop()`.

---

### Task 1: Service `fetchStreamTitle`

**Files:**
- Create: `bundled-service/src/fetch/stream-title.ts`
- Create: `bundled-service/src/fetch/stream-title.test.ts`
- Modify: `bundled-service/src/fetch/service.ts` (register the method)
- Modify: `bundled-service/AGENTS.md`, `docs/lan-service.md` (list the new app-only method)

**Interfaces:**
- Produces: `export interface StreamTitleRequest { url?: unknown; headers?: unknown; timeoutMs?: unknown }`, `export type StreamTitleResult = { returnValue: true; title: string } | ManifestFetchFailure`, `export function fetchStreamTitle(input: StreamTitleRequest, done: (result: StreamTitleResult) => void): void`, `export function parseStreamTitle(block: Buffer): string` (the text of `StreamTitle='...';`, UTF-8 with Latin-1 fallback, `''` when absent). Constants `STREAM_TITLE_MAX_BYTES = 40 * 1024`, `STREAM_TITLE_TIMEOUT_MS = 5000`.
- Consumes: `sanitizeHeaders` and `manifestFetchFailure` from `./manifest-fetch`; `httpUrl`, `nextHop`, `isRedirect`, `requestHeaders`, `transport`, `upstreamOptions` from `../upstream`.

- [ ] **Step 1: Write the failing tests** in `stream-title.test.ts`, with a local `http` server like `manifest-fetch.test.ts` and synthetic buffers:
  - `parseStreamTitle` returns `Artist 1 - Track 1` from `StreamTitle='Artist 1 - Track 1';StreamUrl='';`, `''` when the key is absent or the block is empty, and decodes invalid UTF-8 bytes as Latin-1 (`Caf\xe9` gives `Café`).
  - `fetchStreamTitle` against a server that sends `icy-metaint: 16` and a body of 16 audio bytes, a length byte, and the padded block returns `{ returnValue: true, title }`; the server saw the request header `Icy-MetaData: 1`.
  - The same server writing the body in 1-byte chunks gives the same title.
  - An empty first block (`0` length byte) followed by a block with a title returns the title; two empty blocks return `title: ''`.
  - No `icy-metaint` header gives `errorCode: 'no_icy'`; `icy-metaint: 0`, `abc`, and `99999999` also give `no_icy`.
  - A server that streams audio bytes forever with `icy-metaint` larger than the cap fails (`no_icy`) and the server sees the connection closed (abort at the cap).
  - A hanging server gives `timeout`; a 404 gives `http_404`; a redirect is followed; a non-http URL gives `bad_url`; headers pass through `sanitizeHeaders` (a `Referer` reaches the server, `Host` does not).
  - `registerManifestFetchService` registers `fetchStreamTitle` as app-only: a non-app caller gets `denied` (mirror the existing `fetchManifest` registration test in `manifest-fetch.test.ts`).

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run bundled-service/src/fetch/stream-title.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `fetchStreamTitle` and `parseStreamTitle` in `stream-title.ts`** in ES5 style as `manifest-fetch.ts` is. Same hop/redirect/timeout structure as `fetchManifest`, but: send `icy-metadata: 1`; ask for no compression (override `accept-encoding` to `identity`); on a 2xx response read `icy-metaint` (positive integer at most the byte cap, else `no_icy`); then consume the body as a stream state machine (skip `metaint` audio bytes, read the length byte, read `length * 16` bytes, which may span chunks); on a non-empty block call `parseStreamTitle` and finish; on an empty block continue to the next, at most 2 blocks; abort the request once the cap is reached or the title is found.

- [ ] **Step 4: Register the method in `service.ts`** with `appMethod(service, appId, 'fetchStreamTitle', log, ...)`, logging only `fetchStreamTitle outcome=ok|failed reason=<code>`; update the contract lists in `bundled-service/AGENTS.md` and `docs/lan-service.md`.

- [ ] **Step 5: Run the tests and the service gates**

Run: `npx vitest run bundled-service/src/fetch && npm run typecheck:all && npm run lint && npm run service:smoke`
Expected: all PASS (`service:smoke` runs the compiled service on Node.js 0.12.2; the container must be able to download it, and if it cannot, report that as blocked, not passed).

### Task 2: App service wrapper and text cleanup

**Files:**
- Create: `src/services/stream-title-service.ts`
- Create: `src/services/stream-title-service.test.ts`
- Modify: `src/config.ts` (the three `RADIO_TITLE_*` constants in `PLAYER`)

**Interfaces:**
- Consumes: `isLunaAvailable`, `lunaRequest`, `LunaResponse` from `./luna`; the method and response shape from Task 1.
- Produces: `export type StreamTitleResult = { ok: true; title: string } | { ok: false; reason: string }`, `export function fetchStreamTitleViaService(url: string, headers: Record<string, string>, options: { timeoutMs: number; graceMs: number; signal?: AbortSignal }): Promise<StreamTitleResult>` (never rejects; mirrors `fetchManifestViaService`: `unavailable` without Luna, `aborted`, `timeout`, `invalid`, or the service's string `errorCode`), `export function cleanSongTitle(raw: string, channelName: string): string` (strips control characters, collapses whitespace, trims, caps at `CONFIG.PLAYER.RADIO_TITLE_MAX_CHARS` characters, and returns `''` when empty, only punctuation, or equal to `channelName` ignoring case), `export function isDirectStreamUrl(url: string): boolean` (false for `.m3u8` and `.mpd` by `extFromUrl`, true otherwise).

- [ ] **Step 1: Write the failing tests** in `stream-title-service.test.ts` (jsdom; stub `./luna` as `manifest-service.test.ts` does): success maps to `{ ok: true, title }`; a non-string title gives `invalid`; failure code `no_icy` is kept; a numeric Luna code gives `unavailable`; no bridge gives `unavailable`; an aborted signal gives `aborted`; no reply gives `timeout` after `timeoutMs + graceMs` (fake timers) and cancels the request. `cleanSongTitle` cases: `'  Artist 1 \n- Track 1  '` becomes `Artist 1 - Track 1`; control characters removed; 10,000 characters capped to the CONFIG limit; `'alpha radio'` against channel `Alpha Radio` gives `''`; `'---'` gives `''`; markup stays text (`<b>x</b>` returned unchanged, escaping is the view's job). `isDirectStreamUrl`: `http://host/a.mp3`, `http://host/a`, `http://host/a;stream` true; `http://host/a.m3u8?x=1` and `http://host/a.mpd` false.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/services/stream-title-service.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement the three functions and add the CONFIG constants.** Model `fetchStreamTitleViaService` on `fetchManifestViaService` in `src/services/manifest-service.ts` (call `luna://${CONFIG.SERVICE_ID}` method `fetchStreamTitle`, parameters `{ url, headers, timeoutMs }`).

- [ ] **Step 4: Run tests and typechecks**

Run: `npx vitest run src/services/stream-title-service.test.ts && npm run typecheck && npm run typecheck:tests && npm run lint`
Expected: PASS.

### Task 3: `PlayerRadio` poller and `radio-song` view

**Files:**
- Modify: `src/components/player-radio.ts`, `src/components/player-radio-view.ts`, `src/components/player.ts` (pass the request inputs in the `PlayerRadio` options)
- Modify: `css/radio-screen.css` (style `.radio-song`), `css/legacy-webos-base.css` only if the build regenerates it
- Test: `src/components/player-radio.test.ts`, `src/components/player-radio-view.test.ts`

**Interfaces:**
- Consumes: `fetchStreamTitleViaService`, `cleanSongTitle`, `isDirectStreamUrl` from Task 2; the stream URL and headers the Luna manifest path already builds (see `player-pipeline.ts` around the `fetchManifestViaService(serviceRequestUrl(url), withDefaultUserAgent(headers), ...)` call and `channelHttpHeaders` in `src/utils/channel-identity.ts`).
- Produces: `PlayerRadioOptions.getTitleRequest: () => { url: string; headers: Record<string, string> } | null` (null when there is no direct stream to ask); `radioScreenHtml(snapshot, { ..., song?: string })` renders `<div class="radio-song" data-key="radio-song">` with a `radio-now-label` (`t('player.now')`) and `radio-song-title` (the song through `html`) above the programme block.

- [ ] **Step 1: Write the failing view tests** (`player-radio-view.test.ts`): with `song: 'Artist 1 - Track 1'` the markup has a `.radio-song` with that text and the `player.now` label; without `song` there is no `.radio-song` (output otherwise equal to today's); a `song` of `<img src=x onerror=alert(1)>` renders as text with no `<img>` in the element.

- [ ] **Step 2: Write the failing poller tests** (`player-radio.test.ts`, fake timers, mocked `fetchStreamTitleViaService`):
  - Showing the radio screen for a direct stream polls at once and then every `RADIO_TITLE_POLL_MS`, and the title appears in the element.
  - A non-direct stream (`.m3u8`) or `getTitleRequest() === null` never polls.
  - A reply that resolves after `beginLoad(otherChannel)` or `stop()` is discarded (the old title is not shown).
  - Three consecutive failures stop polling for that channel; one success resets the count; `stop()` leaves no pending timers.
  - An empty cleaned title removes the song block.
  - Diag: logs `event=player.radio.title outcome=ok` on first success, again only when the outcome changes (`ok` to `none` to `failed`), and no title, URL, or header text appears in any log line.

- [ ] **Step 3: Run to see them fail**

Run: `npx vitest run src/components/player-radio-view.test.ts src/components/player-radio.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement.** Extend `radioScreenHtml` with the `song` option and the `radio-song` block. In `PlayerRadio`, add the title poller: started from `showScreen` when `getTitleRequest()` is non-null, restarted on a zap (`beginLoad` with a new channel clears the title and the failure count first), cancelled by `hideScreen` and `stop` (abort an in-flight request with an `AbortController`), applying a reply only if the request's channel id is still current; call `refresh()` after a title change. Wire `getTitleRequest` in `player.ts` from `this.currentChannel` and the same URL and headers the Luna path uses, returning null when `isDirectStreamUrl` is false. Style `.radio-song` in `css/radio-screen.css` consistent with the programme block (px sizes plain, no modern selector in legacy rules; follow the `ui-design` and `legacy-engine` skills).

- [ ] **Step 5: Run tests, gates, and the build**

Run: `npx vitest run src/components/player-radio-view.test.ts src/components/player-radio.test.ts && npm run typecheck && npm run typecheck:tests && npm run lint && npm run build`
Expected: PASS; build regenerates `css/legacy-webos-base.css` only if the stylesheet change requires it, and any such diff is committed with the feature.

### Task 4: E2E and full verification

**Files:**
- Modify: `e2e/radio-screen.spec.ts` (add a title scenario)
- Modify: `e2e/sweep/*` radio scenario only if the existing radio-screen sweep needs the new block in its expectations (follow `ui-design` for the sweep)

**Interfaces:**
- Consumes: everything from Tasks 1 to 3.

- [ ] **Step 1: Write the failing E2E test**: in `radio-screen.spec.ts`, with a stub `window.PalmServiceBridge` (as `e2e/luna-playback.spec.ts` does) that answers `luna://com.lennylxx.iptv.service/fetchStreamTitle` with `{ returnValue: true, title: 'Artist 1 - Track 1' }`, a radio channel with a direct URL (`http://host/ch1.mp3`) shows `#radio-screen .radio-song-title` with that text and one focus ring at most; with the stub answering `no_icy`, the screen has no `.radio-song` and looks as before; a title of markup stays text.
  Expected before implementing: FAIL.

- [ ] **Step 2: Run the radio E2E (both projects) and the sweeps that cover the radio screen**

Run: `npx playwright test e2e/radio-screen.spec.ts --trace off`
Expected: PASS on `chromium` and `chromium-53-simulation`.

- [ ] **Step 3: Full gates**

Run: `npm run typecheck:all && npm run lint && npm test 2>&1 | tail -15 && npm run service:smoke`
Expected: typecheck and lint clean; unit tests pass apart from the two known `bundled-service/src/lan/credentials.test.ts` failures (container runs as root); `service:smoke` passes on Node.js 0.12.2. Report any other failure by name.
