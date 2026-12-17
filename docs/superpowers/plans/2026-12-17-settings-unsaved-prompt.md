# Settings Unsaved-Edits Prompt Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Back, or a tab-bar switch, from Settings with unsaved edits asks "Save Changes / Discard / Keep editing" instead of dropping the edits in silence.

**Architecture:** `Settings` keeps an event-driven `dirty` flag and owns the prompt (it already owns a `ConfirmationPrompt` on scope `prompt.settings`). `ConfirmationPrompt` gains an optional third action. `App` routes its two Settings exits (Back; `switchSection`) through `Settings.confirmLeave`.

**Tech Stack:** Vanilla TypeScript, vitest (jsdom), Playwright E2E, i18n tables in `src/i18n/*.ts`.

**Spec:** `docs/superpowers/specs/2026-12-17-settings-unsaved-prompt-design.md`

## Global Constraints

- Chromium 53 / webOS 4: no flex `gap` reliance without the existing `html.q-no-flex-gap .confirmation-buttons` fallback; no modern selector sharing a rule with a legacy one.
- Render only through `morph()` + `html`; bind listeners once, delegated.
- All new user-visible strings go through the `ui-copy` skill: glossary approved by the user before any translation; every locale (en, de, es, fr, it, pl, pt-BR, ru, tr, uk, zh-CN) in the same change; American English.
- Reuse the `prompt.settings` focus scope; no new scope id or tier.
- Every test fails without the change it covers; synthetic identifiers only.
- Commit only when asked, through the `commit` skill. This plan has no commit steps.
- Done = `npm run typecheck`, `typecheck:tests`, `lint`, relevant vitest and E2E (both projects) pass.

## Review Focus

- Longest locales (de, fr, ru) and text size 150: three buttons must not overflow the dialog.
- Save refused from the prompt (duplicate EPG URL): the existing error shows, Settings stays open, the flag stays set, no second prompt appears.
- Tab-bar Left/Right preview path (`onSwitch` → `switchSection`): Keep editing restores the Settings tab highlight and focus; Discard continues to the target section.
- Back while a dropdown is open closes the dropdown first and shows no prompt.
- Flag leaks: edit, Save, reopen shows no prompt; edit, *Cancel* button, reopen shows no prompt.

---

### Task 1: Copy (ui-copy gate)

**Files:**
- Modify: `src/i18n/en.ts`, `de.ts`, `es.ts`, `fr.ts`, `it.ts`, `pl.ts`, `pt-BR.ts`, `ru.ts`, `tr.ts`, `uk.ts`, `zh-CN.ts`
- Modify: `.agents/skills/ui-copy/terms.md`
- Test: `src/i18n/index.test.ts` (existing parity checks)

**Interfaces:**
- Produces keys: `settings.unsavedTitle`, `settings.unsavedMessage`, `settings.keepEditing`, and, only if the glossary rejects reusing `theme.discard`, `settings.discard`. Reused as is: `settings.saveApply`.

- [ ] **Step 1: Present the glossary to the user** per `ui-copy` (concepts: unsaved changes, keep editing, discard; check `terms.md` and existing `theme.discard*` first; evidence per language). Weak existing wordings to weigh: `theme.discard` is "Отменить"/"Скасувати" (cancel) in ru/uk, "Sil" (delete) in tr, "Annulla modifiche" in it; next to *Keep editing* they must not read as Cancel. English proposal: "Unsaved changes", "You have changes that haven't been saved.", "Keep editing". **Stop here until the user approves the terms.** This is the one expected stop of the plan.
- [ ] **Step 2: Add the approved keys** to `en.ts` first (it defines the key types), then every locale; add settled rows to `terms.md`.
- [ ] **Step 3: Verify.** Run `npx vitest run src/i18n`. Expected: PASS (no empty strings, placeholders match).

### Task 2: Third action on `ConfirmationPrompt`

**Files:**
- Modify: `src/components/confirmation-prompt.ts`, `css/main.css`
- Test: `src/components/confirmation-prompt.test.ts`

**Interfaces:**
- Produces: `ConfirmationOptions` gains `alternateLabel?: string` and `onAlternate?: () => void` (both or neither). Button order and D-pad order: `confirm` · `alternate` · `cancel`. Alternate carries the `danger` class. Without `alternateLabel` the prompt renders and behaves exactly as before.

- [ ] **Step 1: Write failing tests** (jsdom, existing file setup): `renders a third button between confirm and cancel when alternateLabel is given` (data-key order `confirm, alternate, cancel`); `left and right walk all three actions` (from cancel: left → alternate → confirm, right back); `select on the alternate hides the prompt and calls onAlternate, not onConfirm or onCancel`; `back on a three-action prompt cancels`; `hovering the alternate focuses it and clicking activates it`; `a prompt without alternateLabel renders two buttons` and the existing two-button tests stay untouched.
- [ ] **Step 2: Run** `npx vitest run src/components/confirmation-prompt.test.ts`. Expected: the new tests FAIL (no alternate button).
- [ ] **Step 3: Implement** in `confirmation-prompt.ts`: widen the focus type to `'confirm' | 'alternate' | 'cancel'`; `moveTo`, `handleAction` left/right, hover and click map through the available actions in order; render the third button only when `alternateLabel` is set. Default focus rules unchanged.
- [ ] **Step 4: CSS.** `.confirmation-buttons` gets `flex-wrap: wrap` (as `.catchup-resume-buttons` does) so a long label takes its button to the next line instead of overflowing; confirm the existing `html.q-no-flex-gap` fallback still spaces wrapped buttons.
- [ ] **Step 5: Run** the same test file plus `npm run typecheck`. Expected: PASS.

### Task 3: Edit tracking in `Settings`

**Files:**
- Modify: `src/components/settings.ts`
- Test: `src/components/settings.test.ts`

**Interfaces:**
- Produces: `hasUnsavedEdits(): boolean` (public); private `markEdited(): void`. The flag is cleared at the end of `render()` and just before `save()` calls `this.onSave(...)`.

- [ ] **Step 1: Write failing tests** (reuse the file's Settings render helper): `a fresh render has no unsaved edits`; one test per edit class, each asserting the flag turns true: typing in a playlist/Xtream/EPG URL or name field, in the AI and subtitle-credential fields; choosing a dropdown option; a toggle option (incl. the program-genres toggle only after its confirmation); a theme swatch; an EPG offset step; adding and removing a playlist row, Xtream account, or manual EPG source, and moving one; a source toggle; a kept theme-editor result; a kept Live-category picker result. Non-edits, each asserting the flag stays false: typing in `#os-language-search`; moving focus; a swatch hover preview; jumping to a category; opening a dropdown without choosing; Refresh data / Clear cache prompts opened and canceled; a removal canceled at the PIN or confirmation. Leak tests: `save clears the flag` and `render clears the flag`. Classification test: `every focusable control kind is classified`: render Settings, derive each `[data-focusable]` control's kind (id, else class, else `data-key` prefix with digits stripped) and assert it appears in the test's `EDIT_KINDS` or `NON_EDIT_KINDS` table, so a new control cannot skip the decision.
- [ ] **Step 2: Run** `npx vitest run src/components/settings.test.ts -t "unsaved"`. Expected: FAIL (no `hasUnsavedEdits`).
- [ ] **Step 3: Implement** `hasUnsavedEdits()` and `markEdited()`; call `markEdited()` from the delegated `input` handler (except `#os-language-search`), `selectDropdownOption`, the toggle branches of `activate()`, `selectThemeSwatch`, `adjustEpgOffset`/`setEpgOffset`, the add/remove/move/toggle source and EPG-source methods (after authorization, not before), the theme editor's `onSave` and the Live-category picker's result handler. Marking happens where the value changes, not where the key is pressed.
- [ ] **Step 4: Run** the settings tests and `npm run typecheck:tests`. Expected: PASS.

### Task 4: `confirmLeave` and the `App` guards

**Files:**
- Modify: `src/components/settings.ts`, `src/app.ts`
- Test: `src/components/settings.test.ts`

**Interfaces:**
- Consumes: Task 1 keys, Task 2 `alternateLabel`/`onAlternate`, Task 3 `hasUnsavedEdits()`.
- Produces: `Settings.confirmLeave(proceed: () => void, stay?: () => void): boolean` — returns `false` and does nothing when there are no edits; otherwise shows the prompt (title `settings.unsavedTitle`, message `settings.unsavedMessage`, confirm = `settings.saveApply` with `danger: false` so Save has default focus, alternate = Discard, cancel = `settings.keepEditing`) and returns `true`. Confirm runs `save()` (its own flow leaves Settings; `proceed` is not called). Alternate calls `proceed`. Cancel and Back call `stay`.
- Produces: `App.leaveSettings(proceed: () => void, stay?: () => void): void` — `if (this.isCurrentView('settings') && this.settings.confirmLeave(proceed, stay)) return; proceed();`

- [ ] **Step 1: Write failing tests** (settings.test.ts): `confirmLeave without edits returns false and shows no prompt`; `with edits it shows the prompt with the three labels and Save focused`; `Enter saves through the same path as the Save button` (onSave called with `apply`, `proceed` not called); `Discard calls proceed and not onSave`; `Keep editing and Back call stay and leave Settings open`; `a refused Save (duplicate EPG URL) keeps Settings open and the flag set`.
- [ ] **Step 2: Run** `npx vitest run src/components/settings.test.ts -t "confirmLeave"`. Expected: FAIL.
- [ ] **Step 3: Implement** `confirmLeave` in `settings.ts`. In `app.ts`: wrap the Back branch for `settings` (the `dismissDropdown()` early return stays first, so Back on an open dropdown shows no prompt) with `leaveSettings`; give `switchSection(section, skipGuard = false)` a guard for `section !== 'settings'` whose `proceed` re-calls it with `skipGuard = true` and whose `stay` is `this.tabBar.setActive('settings')`.
- [ ] **Step 4: Run** settings tests, `npm run typecheck`, `npm run typecheck:tests`, `npm run lint`. Expected: PASS.

### Task 5: E2E and sweep coverage

**Files:**
- Modify: `e2e/settings.spec.ts`, `e2e/sweep/settings.ts`

**Interfaces:**
- Consumes: Tasks 1–4. Navigation from the tab bar: four Down presses reach Appearance, Enter enters it, Right reaches the first theme tile (as measured in the desktop preview).

- [ ] **Step 1: Write E2E tests** (`Settings unsaved edits` describe): `Back after picking a theme asks, with Save focused, and Enter saves it` (stored theme equals the picked id, view is channels); `Discard leaves with the saved theme restored and storage unchanged`; `Keep editing stays in Settings with the picked theme still previewed`; `Back without edits leaves at once, no prompt`; `Left on the tab bar with edits asks, and Keep editing restores the Settings tab highlight`; `the prompt fits at text size 150 in a long locale` (assert the three buttons stay inside the dialog box). Add a sweep scenario `Unsaved changes prompt` (scope `prompt.settings`, following the "AI program genres prompt" entry) that picks a swatch and presses Back.
- [ ] **Step 2: Run** `npx playwright test -c <local config> e2e/settings.spec.ts e2e/sweep --trace off -g "unsaved|Unsaved"` (the scratchpad `pw.local.config.ts` uses `/opt/pw-browsers/chromium`). Expected: PASS in both projects, with no ring-audit failure.
- [ ] **Step 3: Full checks.** `npm run typecheck:all`, `npm run lint`, `npx vitest run` (the two `bundled-service/.../credentials.test.ts` failures are a known root-permission artifact of this container), `e2e/settings.spec.ts` and `e2e/focus-owner.spec.ts` in both projects. Expected: PASS apart from the known failures.
- [ ] **Step 4: Run the `feature-review` skill**, as AGENTS.md requires for a finished feature.
