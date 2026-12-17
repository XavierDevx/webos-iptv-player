# Settings: prompt before unsaved edits are lost

## Intent

With the D-pad, *Save Changes* sits about 36 key presses below the theme
grid, and Back leaves Settings and drops every edit without a word. A user who
picks a theme, or changes anything, and presses Back loses it and cannot
tell why. The fix is a prompt on the two ways out that discard silently, with
Save one press away.

Measured in the desktop preview (Midnight theme, one M3U playlist): from the
theme grid, Down passes through every later category before it reaches
*Cancel*; Back goes straight to Live and the theme returns to the saved one.

## Goals

- Back, or a tab-bar switch, from Settings with edits shows a prompt with
  three choices: **Save Changes**, **Discard**, **Keep editing**.
- Save is the default focus, so Back then Enter saves.
- Without edits, Back and tab switches behave as today (no prompt).
- Covers every setting Save writes, not only the theme.

## Non-goals

- No shortcut key, no auto-apply, no reordering of the page.
- The *Cancel* button stays an explicit discard, without a prompt.
- Exits that do not go through Back or the tab bar (a phone command, a
  reminder launch) keep today's behavior.
- No exact diff against saved values (see Approaches).

## Anti-goals

- A prompt that appears when nothing was edited.
- Any path that loses an edit without the prompt having appeared, other than
  the non-goal exits above.

## Approaches

1. **Mark edits by event** (chosen by the user). A delegated `input`/`change`
   listener and the control activations that edit a value set a
   `hasUnsavedEdits` flag. Few touch points. Editing a value back to its
   original still asks: a harmless false positive, since *Keep editing* and
   *Discard* are one press away.
2. **Compare a snapshot of the form.** Exact, but Save reads about 25 kinds of
   control, and a missed one is a silent loss, the problem being fixed.
3. **Theme only.** Smallest, leaves the same silent loss for every other
   setting.

## Design

- `Settings` keeps `private dirty = false` and exposes
  `hasUnsavedEdits(): boolean`. It is cleared when Settings renders or
  reopens and after a successful Save.
- An edit is: typing in a field; choosing a dropdown option; a toggle,
  segmented choice or source toggle; a theme swatch; adding or removing a
  row, source, account, or EPG source; an EPG offset step; a Live-category
  picker or theme-editor result kept. Focus moves, hover previews, category
  jumps, opening a dropdown without choosing, and actions that persist at once
  (Refresh data, Clear cache, Reset app) are not edits. A test lists every
  `data-key` control in Settings and classifies it, so a new control cannot
  skip the decision.
- `App` guards the two exits: Back in the settings view, and a section switch
  that leaves Settings. If `settings.hasUnsavedEdits()`, it shows the prompt;
  otherwise it proceeds as today.
- The prompt reuses `ConfirmationPrompt` and its `prompt.settings` focus
  scope (my call: no new scope or tier). `ConfirmationPrompt` gains an
  optional third action, ordered **Save Changes · Discard · Keep editing**;
  Back on the prompt means *Keep editing*. Without the third action it
  renders and behaves exactly as now.
- *Save Changes* runs the same path as the button. If Save refuses (for
  example a duplicate EPG URL), the existing error shows and Settings stays
  open. After a successful Save the app lands where Save lands today, not on
  the tab the user aimed at (my call: re-aiming after an async Save adds
  state for little).
- *Discard* proceeds with the exit; the existing re-assert of the saved theme
  reverts the preview.

## Copy (to go through `ui-copy`; English proposal)

- `settings.unsavedTitle`: "Unsaved changes"
- `settings.unsavedMessage`: "You have changes that haven't been saved."
- `settings.keepEditing`: "Keep editing"
- Reuse `settings.saveApply` ("Save Changes") and the existing Discard string.

Every locale gets all new keys; the English wording and the glossary terms
are approved by the user before any translation.

## Tests

- Unit (`settings.test.ts`): each class of edit sets the flag; an untouched
  form, focus moves and a hover preview do not; Save and a fresh render clear
  it; the control classification test above.
- Unit (`confirmation-prompt`): the optional third action renders, activates,
  and ranks in the left/right order; the two-button form is unchanged.
- E2E: pick a theme, press Back, see the prompt with Save focused, Enter
  saves and the theme persists; the same with Discard (theme reverts) and
  Keep editing (stays); Back with no edits leaves at once; a tab switch with
  edits shows the prompt. The ring audit and the focus sweeps cover the new
  button.

## Left to the builder

Exact edit-event hook points per control, layout of three buttons at
1920x1080 and at text size 150, and the `Tier`/sweep entries if the third
button needs any.
