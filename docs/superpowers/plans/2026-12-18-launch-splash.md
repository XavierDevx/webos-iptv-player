# Launch Splash Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the app icon and name on the webOS launch screen by declaring a 1920x1080 `splashBackground` PNG in `appinfo.json`.

**Architecture:** A Playwright script renders `assets/icon.svg` plus the app title onto `#0a0a0f` and writes `assets/splash.png` (committed, like the launcher icons). The esbuild config copies it into `dist/`, and `appinfo.json` references it.

**Tech Stack:** Node ESM script, `@playwright/test` (already a devDependency), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-launch-splash-design.md`

## Global Constraints

- Image is PNG, exactly 1920x1080, referenced relative to `appinfo.json` as `splash.png`.
- Background `#0a0a0f` (Midnight `--bg-primary`); icon from `assets/icon.svg`; title text "webOS IPTV Player" in white.
- Never hand-edit `version` in `appinfo.json`; add only the `splashBackground` key.
- Tests and docs use synthetic identifiers; the image uses only the app's own icon and title.
- Do not commit: this repo commits only when the user asks, through the `commit` skill with an approved message. Plan steps stop at "tests pass".
- `npm run typecheck`, `npm run typecheck:tests`, `npm run lint` must pass.

## Review Focus

- A PNG that is not exactly 1920x1080 (e.g. device scale factor 2 renders 3840x2160): the test reads the PNG header and fails on any other size.
- The title or icon clipped or off-center in the render: check the image by eye, not only by size.
- `dist/` missing the PNG while `appinfo.json` names it: `ares-package` would ship a dangling reference; verify with a real `npm run build`.
- `appinfo.json` version or other keys disturbed: the test pins the existing keys.
- Generator not re-runnable (depends on cwd): run it from the repo root and from `/` .

---

### Task 1: Splash generator and PNG

**Files:**
- Create: `assets/build-splash.mjs`
- Create: `assets/splash.png` (generated output)
- Test: `scripts/launch-splash.test.mjs`

**Interfaces:**
- Consumes: `assets/icon.svg`.
- Produces: `assets/splash.png`, a 1920x1080 PNG, which Task 2 copies and references.

- [ ] **Step 1: Write the failing test** in `scripts/launch-splash.test.mjs` (Vitest, node environment):
  - `it('ships assets/splash.png as a 1920x1080 PNG')`: read `assets/splash.png`, assert the first 8 bytes equal the PNG signature `89 50 4E 47 0D 0A 1A 0A`, and that the big-endian uint32 at byte offset 16 equals `1920` and at offset 20 equals `1080` (IHDR width/height).
  - Resolve paths from `new URL('../assets/splash.png', import.meta.url)` so the test does not depend on cwd.

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run scripts/launch-splash.test.mjs`
Expected: FAIL (ENOENT, `assets/splash.png` does not exist).

- [ ] **Step 3: Implement `assets/build-splash.mjs`.** It resolves repo paths from `import.meta.url`, launches `chromium` from `@playwright/test`, opens a page with viewport 1920x1080 and `deviceScaleFactor: 1`, sets content to an HTML page (body margin 0, background `#0a0a0f`, flex-centered column) holding the icon (`icon.svg` inlined as a `data:image/svg+xml;base64` `<img>`, 360x360, `border-radius: 72px`, soft purple glow) above the title "webOS IPTV Player" (white, sans-serif, about 64 px), screenshots to `assets/splash.png`, and closes the browser. Print `Splash generated: assets/splash.png (1920x1080)` like `build-icons.sh`.

- [ ] **Step 4: Generate the image**

Run: `node assets/build-splash.mjs`
Expected: prints the success line and creates `assets/splash.png`.

- [ ] **Step 5: Look at the image.** Read `assets/splash.png` and confirm: dark background, icon and title centered, nothing clipped. Adjust sizes in the script and regenerate until it looks right.

- [ ] **Step 6: Run the test to see it pass; confirm the script is cwd-independent**

Run: `npx vitest run scripts/launch-splash.test.mjs && (cd / && node /home/user/webos-iptv-player/assets/build-splash.mjs)`
Expected: test PASS; second command succeeds and leaves the PNG unchanged in size.

### Task 2: Ship it in the build and declare it in appinfo

**Files:**
- Modify: `appinfo.json` (add `"splashBackground": "splash.png"` after `largeIcon`)
- Modify: `esbuild.config.mjs` (copy `assets/splash.png` to `dist/splash.png` beside the icon copies)
- Test: `scripts/launch-splash.test.mjs`

**Interfaces:**
- Consumes: `assets/splash.png` from Task 1.
- Produces: `dist/splash.png` and the `splashBackground` field.

- [ ] **Step 1: Add failing tests** to `scripts/launch-splash.test.mjs`:
  - `it('declares splashBackground in appinfo.json')`: parse `appinfo.json`; assert `splashBackground === 'splash.png'`, and that `icon`, `largeIcon`, `iconColor` still equal `icon.png`, `largeIcon.png`, `#241e52`.
  - `it('copies the splash into dist in the build')`: read `esbuild.config.mjs` as text and assert it contains `cpSync('assets/splash.png', 'dist/splash.png')`.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run scripts/launch-splash.test.mjs`
Expected: the two new tests FAIL; the Task 1 test still passes.

- [ ] **Step 3: Implement.** Add the `splashBackground` key to `appinfo.json` without touching `version`, and the `cpSync('assets/splash.png', 'dist/splash.png');` line right after the `largeIcon.png` copy in `esbuild.config.mjs`.

- [ ] **Step 4: Run the test, then the gates**

Run: `npx vitest run scripts/launch-splash.test.mjs && npm run typecheck && npm run typecheck:tests && npm run lint`
Expected: all PASS, lint clean.

- [ ] **Step 5: Verify the real build ships it**

Run: `npm run build && ls -l dist/splash.png && node -e "console.log(require('./dist/appinfo.json').splashBackground)"`
Expected: `dist/splash.png` exists, prints `splash.png`.

- [ ] **Step 6: Full unit run to catch collateral failures**

Run: `npm test 2>&1 | tail -15`
Expected: only the two known `bundled-service/src/lan/credentials.test.ts` failures (container runs as root); report anything else by name.
