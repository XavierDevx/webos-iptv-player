# Radio screen for audio-only channels

Status: design, awaiting approval. Size: small project (one new component,
one detection rule, one placement hook, tests).

## Intent

A radio channel plays sound but the player shows a black rectangle: the
`<video>` has no picture and nothing else fills its box. Viewers read that as
a broken channel. Show a calm, static screen instead: the station's logo and
name, and the programme the guide says is on now.

## Goals

- An audio-only stream shows a radio screen instead of black, full screen and
  in the Channels live preview.
- Works for any playlist: it must not depend on the playlist tagging radios.
- Shows the same programme data the OSD already has (`nowPlaying`), kept
  current as programmes change.
- Looks right in every theme and both overlay styles; nothing new to focus.

## Non-goals

- Song titles ("now playing" from stream metadata). Measured and rejected:
  of 12 direct radio streams, 5 sent a title at connect, 6 sent empty
  metadata blocks and 1 a slogan; HLS/DASH carry none. It would need a new
  service module for about 1% of channels. Not in this design.
- Cover art, audio visualizers, fingerprinting (no Web Audio on the media
  element on webOS), animation of any kind.
- A mosaic or a new section. Radio-only lists are not special-cased.

## Anti-goals

- A flash of the radio screen on video channels during startup.
- A stuck radio screen over a stream that does have video.
- Changing playback, recovery, or the OSD.

## Device measurements (LG webOS 25, Chromium 132, native element)

| Stream | videoWidth x videoHeight | videoTracks | audioTracks |
| --- | --- | --- | --- |
| Direct AAC radio | 0 x 0 | 0 | 1 |
| Video channel | 1280 x 720 | 1 | 2 |

`webkitDecodedFrameCount` is 0 for both, so it is useless as a signal.
Earlier probes showed 640x360 for video through Shaka (MSE). Not yet
measured: an HLS-only radio and a DASH radio. Verify both on the device
before relying on it (see Risks).

## Approaches considered

1. **Flag only.** Show the screen when `channel.radio` is set. Predictable but
   depends on the playlist; the parser only reads `radio="true"|"1"`, and
   mixed groups hold both radios and video channels. Rejected as the sole
   rule.
2. **Detect audio-only from the media.** Works with any list and any protocol
   that reports size. Risk: a size of 0 also occurs before the first frame.
3. **Both (chosen).** The flag is a hint that shows the screen at once; the
   media decides afterwards.

Placement: the screen is a sibling of `#video-player`, positioned by
`PlayerPresentation` into the same rectangle as the video (full screen or the
live preview slot), above the video and below `#view-player`. A
fullscreen-only variant was rejected because the preview would stay black.

## Design

**When it shows.** The stream is audio-only when metadata has loaded and the
element reports `videoWidth === 0` and `videoHeight === 0` (and no video
track where `videoTracks` exists). To avoid flashing on video startup, that
condition must hold for a short grace period after `loadedmetadata`
(builder's call, start near 1.5 s) before showing. With `channel.radio` set,
it shows immediately on tune-in. It hides the moment the element reports a
non-zero size (`resize`/`loadedmetadata`), on channel change, and on stop.
Both conditions reset per load, so a replaced stream never inherits the
previous state.

**What it shows.**

- Full screen: a centered column on the theme background token: logo
  (initial of the name when there is no logo), channel name, the `player.now`
  label with the current programme title and its time range and progress
  bar, and the next programme as a quiet single line. Same facts and wording
  as the OSD; no new copy.
- Live preview slot: logo and name only; text at preview scale is unreadable.
- Programme text refreshes when the programme changes (same trigger the OSD
  uses). If the guide has nothing, only logo and name.
- Stays visible while the OSD is open or closed; the OSD draws above it.

**Rules it follows.** Rendered with `morph()` and `html`, untrusted names and
titles only through `html`, logo URLs through `cssUrl()` or an `<img>` as the
OSD does. Colors only from tokens; works on light themes. No focusable
elements, so no focus scope or sweep entry. No transitions. Chromium 53
rules apply (no modern selector in a legacy rule).

**Telemetry.** One diag event when the screen is shown, with the reason
(`flag` or `media`), so a "black screen" report can be explained:
`event=player.radio.shown reason=<flag|media>`. No URLs.

## Constraints

- webOS 4 (Chromium 53) must keep working; the screen is plain DOM and CSS.
- The video plane is native on the TV; the screen must be opaque so it fully
  covers it, including during aspect-ratio box changes.
- Tests and docs use synthetic identifiers only.

## Risks and open measurements

- HLS-only and DASH radios must report 0 x 0 on the TV, same as the direct
  one. If one reports a size, that case relies on the flag only.
- The grace period trades a short black gap on untagged radios against flashes
  on slow-starting video; tune on the device.
- The viewer's playlist tags radios with a malformed token that the parser does
  not read, so for that playlist the screen appears after the grace period,
  not immediately. Teaching the parser that token is optional and separate.

## Left to the builder

CSS details and exact sizes within the tokens above, the class and file names
(a new `player-radio` component beside `player-presentation.ts` is the
natural home), the exact grace value, and the test split (unit for the
detection state machine, E2E for placement, the preview slot, and "never two
rings").
