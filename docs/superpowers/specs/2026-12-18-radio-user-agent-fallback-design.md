# Radio User-Agent fallback — design

## Intent

Some direct audio streams (a radio network's MP3 endpoints) play for about
two seconds and then end, so the player shows "Reconnecting" and gives up
after three reloads. Measured from a computer, the server sends exactly
32768 bytes and closes the connection when the request carries the TV's
web User-Agent (`...Web0S...WebAppManager`). With a `curl/8` or a `VLC/3`
User-Agent it streams without limit. The `Icy-MetaData` header makes no
difference, and the bytes are valid MP3 frames.

The app cannot change the User-Agent of a stream the `<video>` element
plays, and Media service plays only HLS and MPEG-DASH, so a direct MP3 can
only get a different User-Agent through the bundled service's loopback
proxy.

## Goals

- A direct audio stream that ends early plays on its next load, with no
  setting changed and no playlist edited.
- The fix applies only to a stream that failed that way, and it is
  remembered, so later loads start on it.

## Non-goals

- Streams that fail for another reason (a dead URL, a geo block, a wrong
  type) keep the current error and recovery behavior.
- No User-Agent setting, no per-channel override UI, and no change to
  channels that already carry headers.
- No change for HLS, DASH, MPEG-TS, or video channels.

## Anti-goals

Sending the proxy's overhead to every radio, or looping reloads when the
fallback also fails.

## Constraints

- webOS 4+ app code (Chromium 53) and the Node.js 0.12.2 service; the
  existing proxy contract in `docs/lan-service.md` stays as it is.
- Diagnostics log no URL, header, or channel name.
- A bug fix ships a test that fails without it.

## Approaches

1. **Force the proxy for this rescue (chosen).** After an early end, the
   channel reloads through the loopback proxy with a media-player
   User-Agent, whatever the *HTTP headers* setting says. Costs the proxy's
   CPU and memory for that channel only.
2. Respect the setting: retry only when *HTTP headers* is *Local proxy*.
   More conservative, but with the default setting the radios keep
   failing.
3. Route every direct audio stream through the proxy up front. Fixes the
   case without a failure first, but spends memory on streams that
   already work on a TV with little free memory.

## Design

**Trigger.** A live stream that is direct (not `.m3u8` or `.mpd`), whose
type is audio, with no User-Agent of its own, and that ends or errors
within `CONFIG.PLAYER.AUDIO_EARLY_END_MS` (10 s) of starting to play.
This replaces its first recovery reload.

**Action.** Reload that route through the proxy step with the header
`User-Agent: VLC/3.0.20 LibVLC/3.0.20` (a constant in `CONFIG`). The proxy
step is forced for this route key; the other steps do not run for it.

**Memory.** The route key is remembered in two states: tried and worked
(started on the proxy from then on, kept with the stream-type cache so a
cold start does not repeat the failure) and tried and failed (no second
attempt in the session). A fallback that also ends early marks the route
failed and shows the usual error. Clearing the stream-type cache forgets
both.

**Related request.** The radio screen's song-title request for a route on
the fallback sends the same User-Agent, since the same server may cut the
other one.

**Diagnostics.** One event when the fallback is taken and one when it is
judged: `event=playback.audio.ua_fallback outcome=started|worked|failed`.
No URL or header values.

## Unverified until built

- The loopback proxy passes an endless MP3 to the TV's element and the
  element plays it.
- The User-Agent the TV's native pipeline sends for a plain stream is the
  web one; the 32768-byte cut matches the TV's behavior, but it was not
  measured on the wire.

If the proxy cannot play it, the design stops here and the result goes to
the user instead of a workaround.

## Tests

- Unit: the trigger (direct audio, early end, no own User-Agent) and its
  exclusions (manifest, video, header channel, late end); the remembered
  states; no second attempt.
- Pipeline: a forced proxy step is planned with the fallback header while
  the setting is *Media service*.
- E2E against the test proxy: a stream that cuts at the browser
  User-Agent and plays with the media-player one.
- Service smoke on Node.js 0.12.2 is unchanged unless the proxy changes.

## Left to the builder

The exact names, where the early-end signal is read (`onLiveEnded` and the
error path in `player.ts`), and how the forced step is expressed in
`planChain` (`player-pipeline.ts`).
