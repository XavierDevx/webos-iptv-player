# Radio User-Agent Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A direct audio stream that ends within 10 s of starting reloads once through the loopback proxy with a media-player User-Agent, and the app remembers that it worked.

**Architecture:** A pure decision function and a small memory class decide and remember. `PlayerPipeline` gets a `forceProxy` load option that plans a proxy-only chain regardless of the HTTP headers setting. `Player` detects the early end in its live-ended and error paths and routes every live load through one options helper that adds the fallback User-Agent and `forceProxy` for a remembered route.

**Tech Stack:** TypeScript, Vitest (`jsdom` for DOM tests), Playwright E2E, `fake-indexeddb`.

**Spec:** `docs/superpowers/specs/2026-12-18-radio-user-agent-fallback-design.md`

## Global Constraints

- Early end: `currentTime > 0` and under `CONFIG.PLAYER.AUDIO_EARLY_END_MS` = `10000` ms. A stream that never started is the existing start-failure chain's, not this one's.
- Fallback header: `CONFIG.PLAYER.AUDIO_FALLBACK_USER_AGENT` = `VLC/3.0.20 LibVLC/3.0.20`; never sent when the channel sets a User-Agent of its own.
- Applies only to a direct stream (`isDirectStreamUrl`, so not `.m3u8`/`.mpd`), a live channel (not vod, catch-up, or movie file) with no picture (`!hasPicture(video)`).
- One attempt per route key per session; a second early end marks it failed and the usual reconnect and error follow.
- The diagnostic event is `playback.audio.ua_fallback` with `outcome=started|worked|failed`; no URL, header value, or channel name.
- Persistence lives in the stream-type store, so `clearCachedStreamMimes()` forgets it.
- Synthetic identifiers only in tests and docs: `http://host/radio`, `ch1`. Chromium 53 compatible code. American English. No commits.

## Review Focus

- A channel with its own User-Agent, a manifest stream, a video stream, and a catch-up or movie file never trigger the fallback.
- An `ended` or error from a stream that played longer than 10 s keeps the normal reconnect.
- A fallback that also ends early marks the route failed and does not loop; later loads of that route use the normal path again.
- One route key covers every station on that host and first path segment, so one worked fallback starts its neighbors on the proxy; a failed one stops neighbors from trying.
- Zapping away during the fallback load leaves no state that applies to the next channel.
- The radio song-title request for a route on the fallback sends the fallback User-Agent.

---

### Task 1: Config and the early-end decision

**Files:**
- Modify: `src/config.ts` (`PLAYER`)
- Create: `src/utils/audio-fallback.ts`
- Test: `src/utils/audio-fallback.test.ts`

**Interfaces:**
- Produces: `CONFIG.PLAYER.AUDIO_EARLY_END_MS`, `CONFIG.PLAYER.AUDIO_FALLBACK_USER_AGENT`;
  `export interface EarlyEndInput { direct: boolean; live: boolean; noPicture: boolean; ownUserAgent: boolean; playedSecs: number; }`;
  `export function isEarlyAudioEnd(input: EarlyEndInput): boolean`;
  `export function hasOwnUserAgent(headers: Record<string, string>): boolean` (case-insensitive name match).

- [ ] **Step 1: Write the failing test.** `isEarlyAudioEnd` is true for `{direct, live, noPicture: true, ownUserAgent: false, playedSecs: 1.5}`. Each of `direct: false`, `live: false`, `noPicture: false`, `ownUserAgent: true` makes it false. `playedSecs: 0` is false (never started), `playedSecs: 10` is false (not under the limit), `playedSecs: 9.99` is true. `hasOwnUserAgent({ 'user-agent': 'x' })` and `{ 'User-Agent': 'x' }` are true, `{ Referer: 'x' }` and `{}` are false.
- [ ] **Step 2: Run it.** `npx vitest run src/utils/audio-fallback.test.ts`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement** both functions and add the two constants to `CONFIG.PLAYER` with one-line comments.
- [ ] **Step 4: Run it.** Expected: PASS.

### Task 2: Memory and persistence

**Files:**
- Modify: `src/services/idb-cache.ts`
- Create: `src/services/audio-fallback.ts`
- Test: `src/services/audio-fallback.test.ts` (and one case in `src/services/idb-cache.test.ts`)

**Interfaces:**
- Consumes: the stream-type store helpers in `idb-cache.ts` (`readRaw`, `putRaw`, `clearStore`, `STREAM_MIME_STORE`).
- Produces: in `idb-cache.ts`, `export async function setCachedAudioFallback(routeKey: string): Promise<void>` and `export async function listCachedAudioFallbacks(): Promise<string[]>`, stored in `STREAM_MIME_STORE` under the key `ua:` + routeKey with the same TTL; `clearCachedStreamMimes()` clears them. In `audio-fallback.ts`:
  `export type FallbackState = 'none' | 'trying' | 'worked' | 'failed';`
  `export class AudioFallbackMemory { hydrate(): Promise<void>; state(routeKey: string): FallbackState; start(routeKey: string): boolean; worked(routeKey: string): void; failed(routeKey: string): void; }`
  `start` returns true only from `none` and moves it to `trying`; `worked` persists through `setCachedAudioFallback`; `hydrate` loads the persisted keys as `worked`.

- [ ] **Step 1: Write the failing tests** (`// @vitest-environment jsdom`, `fake-indexeddb` as `idb-cache.test.ts` does): `start` is true once, then false for `trying`, `worked`, and `failed`; `failed` blocks `start`; after `worked('k')`, a new `AudioFallbackMemory` that `hydrate()`s reports `worked`; after `clearCachedStreamMimes()` a fresh one reports `none`; an empty route key never starts.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the idb functions and the class. `listCachedAudioFallbacks` returns route keys without the `ua:` prefix and skips expired entries.
- [ ] **Step 4: Run them.** Expected: PASS; also `npx vitest run src/services/idb-cache.test.ts`.

### Task 3: The `forceProxy` load option

**Files:**
- Modify: `src/components/player-pipeline.ts`
- Test: `src/components/player-pipeline.test.ts`

**Interfaces:**
- Consumes: `PipelineLoadOptions`, `planChain`, `openProxy`, `withDefaultUserAgent`.
- Produces: `PipelineLoadOptions.forceProxy?: boolean`. With it, `planChain` returns a chain whose `steps` is `['proxy']` and whose `step` is `'proxy'`, whatever `callbacks.headerPlayback()` returns and whatever `chainWinners` remembers; the proxy session opens with `opts.headers`.

- [ ] **Step 1: Write the failing test** next to the existing chain tests: with `headerPlayback` returning `'media'`, a load of `http://host/radio` with `{ headers: { 'User-Agent': 'Agent 1' }, forceProxy: true }` opens a proxy session with that User-Agent and never creates a Luna or element step first; without `forceProxy` the same load plans the usual steps.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement** the branch at the top of `planChain`, after `opts?.direct`. Leave `chainWon`'s remembered-winner logic alone for a forced chain (it must not store a winner for it).
- [ ] **Step 4: Run it, then** `npx vitest run src/components/player-pipeline.test.ts src/components/player-pipeline-webos.test.ts`. Expected: PASS.

### Task 4: Player wiring

**Files:**
- Modify: `src/components/player.ts`, `src/services/stream-title-service.ts` only if its signature needs it
- Test: `src/components/player.test.ts` (new `describe('audio User-Agent fallback')`)

**Interfaces:**
- Consumes: `isEarlyAudioEnd`, `hasOwnUserAgent`, `AudioFallbackMemory`, `streamRouteKey`, `isDirectStreamUrl`, `hasPicture`, `PipelineLoadOptions.forceProxy`.
- Produces: in `Player`, `private audioFallback = new AudioFallbackMemory()` hydrated at construction; `private liveLoadOptions(channel: Channel, extra?: PipelineLoadOptions): PipelineLoadOptions` returning `{ headers: channelHttpHeaders(channel), ...extra }`, plus the fallback `User-Agent` and `forceProxy: true` when the route's state is `trying` or `worked`; `private tryAudioFallback(): boolean`.

- [ ] **Step 1: Write the failing tests.** Drive the player the way the neighboring tests do: a live direct audio channel, `loadPlayed` true, `currentTime` 1.5, no picture.
  - `ended` makes it reload once with the fallback header and `forceProxy`, state `trying`, and log `event=playback.audio.ua_fallback outcome=started`.
  - A second early end on that route marks it `failed`, logs `outcome=failed`, and goes to the normal reconnect with the plain headers.
  - Playing past `LIVE_RECONNECT_STABLE_MS` while `trying` marks it `worked` and logs `outcome=worked`.
  - A channel with its own `User-Agent`, an `.m3u8` URL, a vod, a catch-up, a stream with a picture, and a stream that played 11 s never start the fallback.
  - The next load of a `worked` route starts with the fallback options; a neighbor on the same route key does too.
  - `getTitleRequest` for a `worked` route carries the fallback User-Agent.
  - Zapping during `trying` leaves the next channel on its normal options.
- [ ] **Step 2: Run them.** `npx vitest run src/components/player.test.ts -t "audio User-Agent fallback"`. Expected: FAIL.
- [ ] **Step 3: Implement.** Call `tryAudioFallback()` in `onLiveEnded` and in the live branch of `onError`, after `escalateStartup() || reopenProxy()` and before `reconnectLive()`. Replace the live-load `channelHttpHeaders(...)` call sites (`loadStream` in the normal load, the resume and zap loads, and `reloadCurrentStream`, but not the Xtream catch-up endpoint retry) with `liveLoadOptions(...)`. Mark `worked` where the reconnect budget resets on stable playback. Pass the fallback headers into `getTitleRequest`.
- [ ] **Step 4: Run them, then** `npx vitest run src/components` and `npm run typecheck && npm run typecheck:tests`. Expected: PASS.
- [ ] **Step 5: Mutation check.** Remove the `!hasOwnUserAgent` condition, the `failed` guard, and the 10 s limit in turn; each must fail a test above.

### Task 5: End-to-end and docs

**Files:**
- Modify: `docs/http-header-playback.md`, `docs/lan-service.md` only if a contract line changes
- Test: `e2e/local-proxy.spec.ts` (new test)

- [ ] **Step 1: Write the E2E test.** Upstream serves an endless audio body to `User-Agent` `VLC/3.0.20 LibVLC/3.0.20` and closes after 32768 bytes to any other; the channel plays after one automatic reload. If the preview cannot play the stream type, cover the same flow at the pipeline level and say so in the report.
- [ ] **Step 2: Run it** with the container config described in the repo notes. Expected: PASS on both projects.
- [ ] **Step 3: Document** a short "Early-ending audio streams" section in `docs/http-header-playback.md` (trigger, proxy-only rescue, memory, the diagnostic event), with synthetic identifiers.
- [ ] **Step 4: Verify.** `npm run typecheck:all`, `npm run lint`, `npm test`, `npm run service:smoke`.
