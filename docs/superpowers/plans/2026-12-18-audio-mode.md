# Audio Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A viewer turns on *Audio Only* from the player menu and the radio screen stays over a live stream even when it has a picture; a channel tagged radio keeps its screen when a picture shows.

**Architecture:** `PlayerRadio` gets a session-only `audioMode` flag and remembers whether the loaded channel is tagged radio; a picture hides its screen only when neither holds. `Player` exposes `getAudioMode()`/`toggleAudioMode()`; `PlayerMenu` renders a toggle row from two trailing constructor callbacks that `App` wires.

**Tech Stack:** TypeScript, Vitest (`jsdom`), Playwright E2E, the `ui-copy` skill for the string.

**Spec:** `docs/superpowers/specs/2026-12-18-audio-mode-design.md`

## Global Constraints

- The row label key is `player.audioOnly`; the value reuses `common.on` and `common.off`. The only new string, in all 11 locales, from a glossary the user approves before any translation (`ui-copy` skill).
- The mode is session-only: it survives zapping and is off for a new `PlayerRadio`. No persistence, no setting.
- The row shows only while a live channel plays: not VOD, catch-up, or a movie file. Selecting it toggles in place and keeps the menu open.
- A picture hides the radio screen only when the channel is not tagged radio and audio mode is off. No reload, no quality change, no change to what is downloaded.
- The logged reason of `player.radio.shown` gains `mode`; no new diagnostic event.
- Chromium 53 compatible code; `morph()`/`html` rendering; American English; synthetic identifiers only in tests and docs; every behavior change ships with a test that fails without it. No commits.

## Review Focus

- A zap with the mode on shows the screen for the new channel at once, with or without a picture, and a zap away from a channel with the mode off does not.
- Turning the mode off on a channel with a picture returns to the video; on one without a picture the radio screen stays.
- A tagged radio channel whose stream carries a picture keeps its screen with the mode off, and a non-tagged one with a picture shows no screen with the mode off.
- VOD, catch-up, a movie file, and no playing channel never show the row, and a toggle with no active load does nothing.
- The row keeps the menu open, updates its value, and has a `data-key` so the focus ring stays on it after the re-render.

---

### Task 1: The string and its translations

**Files:**
- Modify: `src/i18n/en.ts`, the ten other locale files in `src/i18n/`, `.agents/skills/ui-copy/terms.md` (the settled term)
- Test: `src/i18n` suite

**Interfaces:**
- Consumes: `common.on`, `common.off` (existing).
- Produces: the key `player.audioOnly`, typed by `en.ts`, present in every locale.

- [ ] **Step 1: Glossary.** Follow the `ui-copy` skill: look up "audio mode" in `terms.md`, research how TV and streaming UIs name listening without the picture in each locale, and present the glossary table (concept, en, zh-CN, other locales, evidence, avoid). **Stop and wait for the user to approve it.** Do not translate before.
- [ ] **Step 2: Write the string** `player.audioOnly` in `en.ts` and the ten locales from the approved terms, next to the other `player.*` menu labels, and record the term in `terms.md`.
- [ ] **Step 3: Run** `npx vitest run src/i18n`. Expected: PASS (no empty strings, same keys in every locale).

### Task 2: `PlayerRadio` keeps its screen

**Files:**
- Modify: `src/components/player-radio.ts`
- Test: `src/components/player-radio.test.ts` (a new `describe('PlayerRadio audio mode')`)

**Interfaces:**
- Consumes: the existing `PlayerRadio` options and `hasPicture`.
- Produces: `setAudioMode(on: boolean): void` and `audioModeOn(): boolean` on `PlayerRadio`; `RadioReason` gains `'mode'`.

- [ ] **Step 1: Write the failing tests** with the file's existing helpers (`channel(true)` is tagged, `setSize` gives a picture):
  - a tagged channel with a picture keeps `isShown()` true; a non-tagged channel with a picture shows no screen;
  - `setAudioMode(true)` on a playing non-tagged channel with a picture shows the screen at once and logs `reason=mode`; `setAudioMode(false)` hides it, and with no picture it stays shown;
  - with the mode on, `beginLoad` of a non-tagged channel shows the screen at once (the zap case), picture or not, and the mode is off for a new `PlayerRadio`;
  - `setAudioMode(true)` with no active load shows nothing.
- [ ] **Step 2: Run them.** `npx vitest run src/components/player-radio.test.ts -t "audio mode"`. Expected: FAIL.
- [ ] **Step 3: Implement.** Store `tagged` from `beginLoad`'s channel; `evaluate()` hides on a picture only when `!tagged && !audioMode`; `beginLoad` shows with reason `mode` when the mode is on and the channel is not tagged; `setAudioMode` shows (when `active` and not shown) or re-evaluates.
- [ ] **Step 4: Run** `npx vitest run src/components/player-radio.test.ts src/components/player-radio-view.test.ts src/components/player-radio-translation.test.ts`. Expected: PASS, including the older picture-hides tests that use an untagged channel.

### Task 3: The menu row and its wiring

**Files:**
- Modify: `src/components/player-menu.ts`, `src/components/player.ts`, `src/app.ts`
- Test: `src/components/player-menu.test.ts`, `src/components/player.test.ts`, `e2e/radio-screen.spec.ts`

**Interfaces:**
- Consumes: `PlayerRadio.setAudioMode`/`audioModeOn` (Task 2), `player.audioOnly` (Task 1).
- Produces: in `Player`, `getAudioMode(): boolean | null` (null unless `playingLive()` with a current channel) and `toggleAudioMode(): void`; in `PlayerMenu`, two trailing constructor parameters `getAudioMode: () => boolean | null = () => null` (null hides the row) and `toggleAudioMode: () => void = () => {}`, and the row `data-menu-action="__audio_mode__"`.

- [ ] **Step 1: Write the failing tests.**
  - `player-menu.test.ts`: the row is absent when `getAudioMode` returns null, shows `Off` or `On` from it, and selecting it calls `toggleAudioMode` once, keeps the menu visible, and re-renders the new value.
  - `player.test.ts`: `getAudioMode()` is `false` for a playing live channel and null for VOD, a catch-up, a movie file, and with no channel; `toggleAudioMode()` flips it and drives the radio screen (visible with a picture, hidden after the second toggle).
  - `e2e/radio-screen.spec.ts`: with a picture on a non-tagged channel, opening the player menu and selecting the row shows `#radio-screen`, a second selection hides it, and no key press leaves two rings.
- [ ] **Step 2: Run them.** `npx vitest run src/components/player-menu.test.ts src/components/player.test.ts -t "audio mode"`. Expected: FAIL.
- [ ] **Step 3: Implement** the `Player` methods (the toggle also refreshes the menu through the existing refresh path), the row after *Aspect Ratio* with the `menu-item-value` pattern of the other rows (no icon unless one existing icon fits), the sentinel in `selectItem`, and the two arguments in `app.ts`.
- [ ] **Step 4: Run them, then** `npx vitest run src/components` and `npm run typecheck && npm run typecheck:tests`. Expected: PASS.
- [ ] **Step 5: Run the E2E** with the container config described in the repo notes: `npx playwright test -c playwright.container.config.ts e2e/radio-screen.spec.ts --trace off`, then delete the throwaway config. Expected: PASS on both projects.

### Task 4: README and final verification

**Files:**
- Modify: `README.md`, `README.zh-CN.md`

- [ ] **Step 1: Document** *Audio Only* as one bullet next to the *Aspect ratio* bullet (`README.md` line 90) and its counterpart in `README.zh-CN.md`, using the approved term: a player menu toggle for live channels that keeps the radio screen over the picture, off after a restart, and a radio-tagged channel always keeps its screen. Say that the video still loads underneath.
- [ ] **Step 2: Verify.** `npm run typecheck:all`, `npm run lint`, `npm test`. Expected: all pass.
