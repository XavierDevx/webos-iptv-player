# Launch splash: logo on the webOS startup screen

## Intent

When the app is launched from the webOS launcher, the TV shows its generic
loading screen until the app draws its first frame. The app has no logo
there. A launch splash gives that moment an identity: the app icon and name.

## Goals

- `appinfo.json` declares `splashBackground`, a 1920x1080 PNG with the app
  icon and name centered on the Midnight background (`#0a0a0f`).
- The PNG is generated from `assets/icon.svg` by a script, like the launcher
  icons, and committed.
- The build copies it into `dist/` so `ares-package` ships it.

## Non-goals

- No theme-aware splash: a static PNG cannot follow the theme chosen in
  Settings.
- No in-app splash or loading animation, no progress text.
- No change to the launcher icons (`icon.png`, `largeIcon.png`).
- No `splashColor`, `bgImage`, or `bgColor`: per LG's docs `splashColor`
  applies only to StanbyME models and the other two only to webOS TV 1.x/2.x.

## Anti-goals

- A splash that webOS rejects and that breaks installation or launch. The
  field is optional and a missing or ignored file only costs the default
  screen, but a wrong size or format must be caught before the TV sees it.

## Constraints

- The image must be PNG, 1920x1080, referenced relative to `appinfo.json`.
- The LG page was not reachable from this environment, so the field's
  version support and whether it replaces the default loading icon are
  unconfirmed. Only the real TV (cold restart after install) can show it;
  the webOS simulator and the desktop preview do not render it.
- `appinfo.json`'s `version` stays untouched (synced from `package.json`).
- No real brands in the image: it uses the app's own icon and title only.

## Approaches

1. **Render the SVG to PNG with Playwright (chosen).** `@playwright/test` is
   already a devDependency and the repo's E2E tooling, so no new
   dependency. The script loads an HTML page with `icon.svg` and the title,
   screenshots it at 1920x1080. Trade-off: text uses a system font in the
   render, fixed once in the committed PNG.
2. **Render with Inkscape**, as `build-icons.sh` does. Not installed in
   this environment and it would add a tool that only one script uses.
3. **Hand-made or externally designed PNG.** Full control over the look, but
   not reproducible from the repo and the user has no logo of their own to
   supply.

## Design

- `assets/build-splash.mjs`: renders `assets/icon.svg` (about 360 px,
  rounded corners so the purple tile reads as an icon on the dark
  background) above "webOS IPTV Player" in white, centered, onto `#0a0a0f`,
  and writes `assets/splash.png`. Run manually, like `build-icons.sh`.
- `esbuild.config.mjs`: `cpSync('assets/splash.png', 'dist/splash.png')`
  next to the icon copies.
- `appinfo.json`: `"splashBackground": "splash.png"`.
- Unit test: `appinfo.json` names `splash.png`, `assets/splash.png` exists
  and its PNG header reads 1920x1080, and the build config copies it.

## Left to the builder

- Exact icon size, title size, and spacing (judged on the rendered image).
- Title font: any sans-serif available in the render environment.

## Verification

Typecheck, lint and the new unit test here. On the TV: `git pull`,
`./build.sh --install tv`, cold restart, launch from the launcher and look
at the startup screen. If the TV still shows the generic screen, the field
is not honored on that webOS version and the change is reverted.
