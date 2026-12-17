# Radio Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a static radio screen (logo, name, programme on now) instead of a black rectangle when a live stream is audio-only, full screen and in the Channels live preview.

**Architecture:** A new `PlayerRadio` class decides when the screen is shown (channel flag as a hint, then the media's own size after a grace period) and renders into a new `#radio-screen` element that sits just above `#video-player`. `PlayerPresentation` gives that element the same rectangle as the video, so the preview slot and full screen share one mechanism. `Player` feeds it load, metadata, resize, and stop events the way it already feeds `PlayerAspect`.

**Tech Stack:** Vanilla TypeScript, `morph()` + `html`, esbuild (chrome53 target), Vitest (jsdom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-radio-screen-design.md`

## Global Constraints

- Chromium 53 must keep working: no modern selector in a legacy rule; no new browser API without feature detection (`AGENTS.md`, `legacy-engine` skill).
- Render with `morph()` and the `html` template, never `innerHTML =`. Channel names, programme titles and logo URLs come from untrusted M3U/XMLTV and go only through `html` (logo through an `<img src>` interpolation, as `player-osd.ts` does).
- CSS uses only tokens from `css/main.css` `:root`; it must look right in every theme in `css/themes.css`, including the three light ones. Write plain `font-size: NNpx`. No transitions or animation.
- Nothing is focusable: no `data-focusable`, no focus scope, no navigation sweep entry.
- No new user-visible strings: reuse `player.now` ("NOW") and `player.next`.
- One diag event, exactly `event=player.radio.shown` with `reason=flag` or `reason=media`; no URLs or playlist text; asserted in a test.
- Tests use synthetic identifiers only (`ch1`, `Alpha`, `http://host/a`, `Program 1`).
- American English in code, comments, tests, docs. Comments sparse (one-line `//` for a non-obvious why).
- Each commit goes through the `commit` skill (the user approves the exact message; no trailers; lines of at most 72 columns). Run the scoped tests first.
- Out of scope: song titles, parser changes for the playlist's `is-radio` token, animation, covers.

## Review Focus

1. A video channel whose size arrives a moment after `loadedmetadata`: the radio screen must not flash (Task 1).
2. Zapping during the grace period: the previous load's timer must not show the screen over the new channel (Task 1).
3. A channel flagged as radio that does play video: the screen must hide as soon as the element reports a size (Task 1).
4. A channel name or programme title containing markup renders as text, and a logo that fails to load falls back to the initial (Task 2).
5. The screen must not outlive its stream: after stop, leaving the preview, or a load that fails to start it is hidden, and its box returns to full screen with the video (Tasks 3 and 4).

---

## File Structure

- Create `src/components/player-radio.ts`: `PlayerRadio`, the show/hide state machine and diag event; owns the refresh timer.
- Create `src/components/player-radio-view.ts`: `radioScreenHtml(...)`, the pure renderer for the screen's content.
- Create `css/radio-screen.css`: styling for `#radio-screen`.
- Modify `src/components/player-presentation.ts`: optional companion element that follows the video's rectangle.
- Modify `src/components/player.ts`: own a `PlayerRadio`, call its hooks, expose `getRadioElement()`.
- Modify `src/components/live-preview.ts`: pass the companion getter to `PlayerPresentation`.
- Modify `src/config.ts`: two constants. Modify `index.html`: the element and the stylesheet link.
- Tests: `player-radio.test.ts`, `player-radio-view.test.ts`, additions to `player-presentation.test.ts`, new `e2e/radio-screen.spec.ts`.

---

### Task 1: Detection state machine

**Files:**
- Create: `src/components/player-radio.ts`
- Modify: `src/config.ts` (inside `CONFIG.PLAYER`: `RADIO_GRACE_MS: 1500`, `RADIO_REFRESH_MS: 30000`)
- Test: `src/components/player-radio.test.ts` (first line `// @vitest-environment jsdom`; fake timers)

**Interfaces:**
- Produces:
  ```ts
  export interface PlayerRadioOptions {
    getVideo: () => HTMLVideoElement | null;
    getElement: () => HTMLElement | null;      // #radio-screen
    getSnapshot: () => PlayerOsdSnapshot;      // from './player-osd'
  }
  export function hasPicture(video: HTMLVideoElement): boolean;
  export class PlayerRadio {
    constructor(options: PlayerRadioOptions);
    beginLoad(channel: Channel | null): void;  // live loads only; null clears
    mediaReady(): void;                        // loadedmetadata
    resized(): void;                           // resize event
    stop(): void;
    isShown(): boolean;
    refresh(): void;                           // repaint with current snapshot
  }
  ```
- `hasPicture` is true when `videoWidth > 0 || videoHeight > 0`, or `videoTracks?.length > 0`.
- Rendering is Task 2; here `refresh()` calls `radioScreenHtml` only once Task 2 exists, so this task's tests use a stub element and assert `hidden` class and `isShown()`.

- [ ] **Step 1: Write failing tests** in `player-radio.test.ts`, one `it` per behavior, with a video whose `videoWidth/videoHeight/videoTracks` are settable:
  - `shows at once for a flagged channel and logs reason=flag` (logger spy asserts `event=player.radio.shown` and `reason=flag`).
  - `shows after the grace period when metadata reports no picture, logging reason=media`.
  - `does not show when a picture arrives within the grace period` (Review Focus 1).
  - `a previous load's grace timer never shows the next load` (call `beginLoad` twice; Review Focus 2).
  - `hides when the element reports a size while shown` (flagged channel, then `resized()` with `videoWidth = 1280`; Review Focus 3).
  - `stop hides and clears the timers`.
  - `logs the event once per load` (a second `resized()` while shown logs nothing more).
- [ ] **Step 2: Run** `npx vitest run src/components/player-radio.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** `PlayerRadio` and `hasPicture` in `src/components/player-radio.ts`. Keep a per-load token incremented by `beginLoad` and `stop`; the grace timer captures it and ignores a stale one. The element toggles with `show`/`hide` from `src/utils/dom.ts`. Use `createLogger('PlayerRadio')`.
- [ ] **Step 4: Run** the same command — expect PASS.
- [ ] **Step 5: Commit** with the `commit` skill after `npm run typecheck`, `npm run typecheck:tests`, `npm run lint`.

---

### Task 2: Screen content

**Files:**
- Create: `src/components/player-radio-view.ts`, `css/radio-screen.css`
- Modify: `src/components/player-radio.ts` (`refresh()` morphs the element; a 30 s timer, `CONFIG.PLAYER.RADIO_REFRESH_MS`, runs only while shown and is cleared on hide), `index.html` (link `css/radio-screen.css` after `live-preview.css`)
- Test: `src/components/player-radio-view.test.ts` (jsdom)

**Interfaces:**
- Consumes: `PlayerOsdSnapshot` (`channel`, `nowPlaying`, `upcoming`), `formatTime`, `getProgress` from `src/utils/time.ts`, `t('player.now')`, `t('player.next')`.
- Produces: `radioScreenHtml(snapshot: PlayerOsdSnapshot, now?: number): Safe`.

Layout (full screen, centered column on `var(--bg-primary)`): logo box 240x240 (`var(--radius)`, initial of the name when no logo or on load error), channel name 56px, then when `nowPlaying` exists: the `player.now` label, title (clamped to two lines), `formatTime` start - stop, and a progress bar; then, when `upcoming` exists, one line `player.next` + title. Without a guide only logo and name show. In `#radio-screen[data-preview]` (set by Task 3) only logo and name show, scaled to the box.

- [ ] **Step 1: Write failing tests:**
  - `renders logo, name, now, time range and progress for a programme` (progress width from `getProgress` at a fixed `now`).
  - `omits programme blocks without a guide`.
  - `shows the initial when the channel has no logo`.
  - `interpolates markup in a name or title as text` (name `<img src=x onerror=1>` yields no `img` with that source, text equals the string; Review Focus 4).
  - `a logo that fails to load is replaced by the initial` (dispatch `error` on the `<img>`; implemented as one delegated capture listener on the element in `PlayerRadio`, added once).
- [ ] **Step 2: Run** `npx vitest run src/components/player-radio-view.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `radioScreenHtml`, wire `refresh()` and its timer in `PlayerRadio`, add the CSS. Per `ui-design`: sketch the wireframe as ASCII on the 1920x1080 canvas first, use only tokens, 80px gutters, nothing under 18px.
- [ ] **Step 4: Run** the view test and `player-radio.test.ts` — expect PASS.
- [ ] **Step 5: Commit** via the `commit` skill.

---

### Task 3: Companion element in PlayerPresentation

**Files:**
- Modify: `src/components/player-presentation.ts`
- Test: `src/components/player-presentation.test.ts`

**Interfaces:**
- Consumes: existing constructor `(getVideo, getSlot, onLayout?, getAspect?, emulateAspect?)`.
- Produces: a sixth optional constructor parameter `getCompanion: () => HTMLElement | null = () => null`. In preview, the companion gets the same `left/top/width/height` and `border-radius` as the preview rectangle (the slot's box, never the aspect-emulated box) and `data-preview=""`; in full screen both are cleared. The companion is cleared whenever the video's styles are.

- [ ] **Step 1: Write failing tests:** `places the companion in the preview rectangle with data-preview`; `clears the companion and data-preview on showFullscreen` (Review Focus 5); `keeps the companion on the slot box when 16:9 emulation resizes the video`; `a missing slot leaves the companion where it was` (matches the video's fallback); `no companion is fine` (existing tests keep passing).
- [ ] **Step 2: Run** `npx vitest run src/components/player-presentation.test.ts` — expect the new tests FAIL.
- [ ] **Step 3: Implement** by extending `place`/`clearStyles` paths; the companion's `style.zIndex` stays untouched (CSS sets it).
- [ ] **Step 4: Run** the file — expect PASS.
- [ ] **Step 5: Commit** via the `commit` skill.

---

### Task 4: Wire into Player and the page

**Files:**
- Modify: `index.html` (`<div id="radio-screen" class="radio-screen hidden"></div>` right after `#video-player`), `css/radio-screen.css` (`#radio-screen`: `position: fixed; top: 0; left: 0; width: 1920px; height: 1080px; z-index: 2; background: var(--bg-primary);`), `src/components/player.ts`, `src/components/live-preview.ts`
- Test: no new unit test; the wiring is covered by the E2E tests in Task 5.

**Interfaces:**
- Consumes: Task 1 `PlayerRadio`, Task 3 sixth constructor parameter.
- Produces: `Player.getRadioElement(): HTMLElement | null`.

- [ ] **Step 1:** In `Player`, add `private readonly radio = new PlayerRadio({ getVideo: () => this.videoEl, getElement: () => this.getRadioElement(), getSnapshot: () => this.osdSnapshot() })`.
- [ ] **Step 2:** Hooks, each next to its `PlayerAspect` counterpart: in `loadStream` after `this.aspect.beginLoad(...)` call `this.radio.beginLoad(!this.vod && !this.catchupInfo && !this.movieFile ? this.currentChannel : null)`; in the `loadedmetadata` listener call `this.radio.mediaReady()`; in the `resize` listener call `this.radio.resized()`; in `stop()` call `this.radio.stop()` beside `this.aspect.stop()`; programme changes reach the screen through its own 30 s timer, so no other call is needed.
- [ ] **Step 3:** `getRadioElement()` returns `document.getElementById('radio-screen')`. In `LivePreview`'s `new PlayerPresentation(...)` call, pass `() => options.player.getRadioElement()` as the sixth argument.
- [ ] **Step 4:** Run `npm run typecheck`, `npm run typecheck:tests`, `npm run lint`, `npx vitest run src/components` — expect PASS.
- [ ] **Step 5: Commit** via the `commit` skill.

---

### Task 5: End-to-end and device verification

**Files:**
- Create: `e2e/radio-screen.spec.ts`

**Interfaces:** consumes `routePlaylist`, `seedPlaylist`, `liveLoaded`, `neuterVideo`, `routeLiveManifest` from `e2e/helpers.ts`.

- [ ] **Step 1: Write the E2E tests** with a playlist of one flagged channel (`radio="true"`) and one plain channel, a neutered video whose `videoWidth`/`videoHeight` are overridden per test:
  - `a flagged channel shows the radio screen over the video` (visible; its box equals `#video-player`'s box; the OSD still draws above it).
  - `an untagged audio-only stream shows it after the grace period` (use the pinned/held clock helpers already used by the live-preview specs to cross `RADIO_GRACE_MS`).
  - `a stream with a picture never shows it`.
  - `the live preview shows logo and name only, in the slot` (the screen's box equals `.live-preview-slot`; no programme text).
  - `leaving to full screen and back keeps one consistent box` and `stopping the player hides it` (Review Focus 5).
  - Every E2E already fails on two focus rings, which covers "nothing focusable".
- [ ] **Step 2: Run** `npm run test:e2e -- e2e/radio-screen.spec.ts` (both projects) — expect PASS. Then `npm run lint`, `npm run typecheck:all`.
- [ ] **Step 3: Screenshot check** (`ui-design` skill): full screen and preview in a dark and a light theme, long channel name, long programme title, no logo, no guide, text size 150; remove one element that is not earning its place.
- [ ] **Step 4: Device check** (`webos-device` skill, cold restart with `build.sh --install`): on the TV, tune a direct radio, an HLS radio and a DASH radio, and read `videoWidth`/`videoHeight`/`videoTracks` with `TV_DEVICE=tv scripts/tv.sh eval`; confirm the screen appears for each and not for a video channel. If an HLS or DASH radio reports a size, record it in the spec's Risks section and rely on the flag for it. Tune the grace value if untagged radios stay black too long.
- [ ] **Step 5:** Run the `feature-review` skill, then commit via the `commit` skill.
