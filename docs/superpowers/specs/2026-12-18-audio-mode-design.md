# Audio mode — design

## Intent

Some channels, and radios that come from a video stream, carry a picture
the viewer does not want to look at. The radio screen (logo, the program
on air, the song title) already replaces the black rectangle of a stream
with no picture, but it gives way the moment the element reports one. The
viewer wants to listen without seeing, by choice.

## Goals

- A viewer can turn on *Audio Only* from the player menu, and the radio
  screen then stays up over a live stream whether or not it has a picture.
- A channel the playlist tags as radio keeps its radio screen even when
  its stream turns out to carry a picture.

## Non-goals

- No change to what is downloaded or decoded: the video keeps loading
  underneath, the radio screen only covers it. No quality pin, no reload.
- No audio-only variant selection, no stripping of video tracks, and no
  way to turn the TV panel off (settingsservice denies the app).
- No change for VOD, catch-up, or movie files.

## Anti-goals

A mode that interrupts playback (a reload or a rebuffer on toggle), or a
radio screen that stays after the viewer turned the mode off on a channel
with a picture.

## Constraints

- webOS 4+ (Chromium 53); render through `morph()` and `html`.
- New UI copy goes through the `ui-copy` glossary and all 11 locales.
- A new menu row follows the focus rules in AGENTS.md (a `data-key`, the
  `player.menu` scope), and a tagged radio screen is not a new surface.
- Every behavior change ships with a test that fails without it.

## Approaches

1. **Keep the radio screen over the picture (chosen).** Cheap, instant,
   no reload. The video still decodes and downloads underneath.
2. Also pin the lowest quality while the mode is on. It saves data and
   decode work, which the viewer said they do not want it for, and it
   reloads the stream on every toggle. Left out; it can be added later on
   the same flag.
3. Strip video tracks in the bundled service. Heavy and fragile for no
   gain over 1 for this goal.

## Design

**State.** `PlayerRadio` gets an `audioMode` flag, session-only: it
survives zapping and is gone after an app restart.

**Screen rule.** For a live stream the screen is up when any of these
hold: the channel is tagged radio, audio mode is on, or the stream has no
picture (today's rule). A picture hides it only when none of the first
two holds. Turning the mode on shows the screen at once on the playing
channel; turning it off re-evaluates, so a channel with a picture goes
back to its video and one without stays on the radio screen. The reason
logged with `player.radio.shown` gains `mode`.

**Menu.** A row after *Video quality* and *Aspect ratio* in the player
menu, shown only while a live channel plays (not VOD, catch-up, or a
movie file): label *Audio Only*, value *On* or *Off* (the existing
`common.on` and `common.off`). Selecting it toggles in place, keeps the
menu open, and re-renders the value. One new string, `player.audioOnly`.

**Title polling.** Unchanged: the song title is asked only of a direct
stream, so a manifest channel shows the logo and the program on air.

## Unverified until built

- On the TV, an opaque page element covers the native video plane of a
  stream with a picture the way it covers the empty plane of an audio
  stream. If it does not, the design stops and the result goes to the
  user.

## Tests

- `PlayerRadio`: a picture hides the screen only when neither the radio
  tag nor the mode holds; toggling on shows it with a picture, toggling
  off hides it, and off keeps it on a stream with no picture; the mode
  survives a zap and is off for a new `PlayerRadio`.
- `PlayerMenu`: the row shows only for a live channel, shows the current
  value, and toggling calls the host and re-renders.
- `Player`: the menu row is wired to `PlayerRadio`, and VOD, catch-up,
  and movie files do not get it.

## Left to the builder

Names, the exact row position, the icon (an existing one or a plain
text row), and the translation wording after the glossary is approved.
