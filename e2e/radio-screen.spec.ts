import { expect, routeLiveManifest, routePlaylist, test, type Page } from './helpers';

const CHANNELS = [
  '#EXTM3U',
  '#EXTINF:-1 tvg-id="ch1" radio="true" group-title="Group 1",Alpha Radio',
  'http://host/ch1.m3u8',
  '#EXTINF:-1 tvg-id="ch2" group-title="Group 1",Bravo',
  'http://host/ch2.m3u8',
].join('\n');
const DIRECT = [
  '#EXTM3U',
  '#EXTINF:-1 tvg-id="ch1" radio="true" group-title="Group 1",Alpha Radio',
  'http://host/ch1.mp3',
].join('\n');
const TOKENED = DIRECT.replace('ch1.mp3', 'ch1.mp3?t={lutc}');
const ROW = '#channel-browser .channel-main .channel-item';
const RADIO = '#radio-screen';
const SLOT = '#view-channels .live-preview-slot';

// The synthetic stream never decodes, so the element reports no picture
// unless a test gives it one.
// A title answers the bundled service's fetchStreamTitle with that song; a
// fail answers with that service error code. Without either, no bridge exists.
type TitleStub = { title: string } | { fail: string };

async function setup(
  page: Page,
  options: { preview?: boolean; picture?: boolean; channels?: string; rows?: number; stub?: TitleStub } = {},
): Promise<void> {
  await routePlaylist(page, options.channels ?? CHANNELS);
  await routeLiveManifest(page);
  await page.addInitScript(({ preview, picture, stub }) => {
    if (stub) {
      const answer = stub;
      const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
      (window as unknown as { titleCalls: typeof calls }).titleCalls = calls;
      class Bridge {
        onservicecallback: ((message: string) => void) | null = null;
        call(uri: string, payload: string): void {
          const method = uri.slice(uri.lastIndexOf('/') + 1);
          let reply: Record<string, unknown> = { returnValue: false, errorCode: -1, errorText: 'Unmocked service' };
          if (method === 'fetchStreamTitle') {
            calls.push({ method, params: JSON.parse(payload) as Record<string, unknown> });
            reply = 'fail' in answer
              ? { returnValue: false, errorCode: answer.fail, errorText: 'failed' }
              : { returnValue: true, title: answer.title };
          }
          setTimeout(() => this.onservicecallback?.(JSON.stringify(reply)), 0);
        }
        cancel(): void { /* nothing is in flight */ }
      }
      Object.defineProperty(window, 'PalmServiceBridge', { configurable: true, value: Bridge });
    }
    if (!sessionStorage.getItem('radio-seeded')) {
      localStorage.setItem('iptv_playlists', JSON.stringify([
        { id: 'p1', name: 'P1', url: 'http://host/playlist.m3u' },
      ]));
      localStorage.setItem('iptv_live_preview', JSON.stringify(!!preview));
      sessionStorage.setItem('radio-seeded', 'true');
    }
    const proto = HTMLMediaElement.prototype;
    let paused = true;
    proto.load = function () { /* the stream is synthetic */ };
    proto.pause = function () { paused = true; };
    proto.play = function () {
      paused = false;
      Promise.resolve().then(() => {
        this.dispatchEvent(new Event('loadedmetadata'));
        this.dispatchEvent(new Event('playing'));
      });
      return Promise.resolve();
    };
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Web0S Chrome/53.0' });
    Object.defineProperty(proto, 'readyState', { configurable: true, get: () => 4 });
    Object.defineProperty(proto, 'paused', { configurable: true, get: () => paused });
    if (picture) {
      Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 1280 });
      Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 720 });
    }
    document.addEventListener('error', event => {
      if (event.isTrusted && event.target instanceof HTMLMediaElement) event.stopImmediatePropagation();
    }, true);
  }, { preview: options.preview, picture: options.picture, stub: options.stub });
  await page.goto('/');
  await expect(page.locator(ROW)).toHaveCount(options.rows ?? 2);
}

async function box(page: Page, selector: string): Promise<{ x: number; y: number; width: number; height: number }> {
  const rect = await page.locator(selector).boundingBox();
  expect(rect).not.toBeNull();
  return rect!;
}

async function pressBack(page: Page): Promise<void> {
  await page.evaluate(() =>
    document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 461, bubbles: true })));
}

test('a radio-tagged channel shows the radio screen over the video, full screen', async ({ page }) => {
  await setup(page);

  await page.locator(ROW).first().click();

  await expect(page.locator('#view-player')).toBeVisible();
  await expect(page.locator(RADIO)).toBeVisible();
  await expect(page.locator(`${RADIO} .radio-name`)).toHaveText('Alpha Radio');
  expect(await box(page, RADIO)).toEqual(await box(page, '#video-player'));
});

test('an untagged stream with no picture shows it once the grace period passes', async ({ page }) => {
  await setup(page);

  await page.locator(ROW).nth(1).click();

  await expect(page.locator('#view-player')).toBeVisible();
  await expect(page.locator(RADIO)).toBeVisible();
  await expect(page.locator(`${RADIO} .radio-name`)).toHaveText('Bravo');
});

test('an untagged stream that has a picture never shows it', async ({ page }) => {
  await setup(page, { picture: true });

  await page.locator(ROW).nth(1).click();
  await expect(page.locator('#view-player')).toBeVisible();
  await page.waitForTimeout(2500);

  await expect(page.locator(RADIO)).toBeHidden();
});

test('a tagged radio keeps its screen when its stream has a picture', async ({ page }) => {
  await setup(page, { picture: true });

  await page.locator(ROW).first().click();
  await expect(page.locator('#view-player')).toBeVisible();
  await page.waitForTimeout(2500);

  await expect(page.locator(RADIO)).toBeVisible();
});

test('Audio Only in the player menu covers a picture and a second press uncovers it', async ({ page }) => {
  await setup(page, { picture: true });
  await page.locator(ROW).nth(1).click();
  await expect(page.locator('#view-player')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator(RADIO)).toBeHidden();

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#player-menu')).toBeVisible();
  const audioOnly = page.locator('#player-menu [data-menu-action="__audio_only__"]');
  for (let i = 0; i < 12 && !(await audioOnly.evaluate(row => row.classList.contains('focused'))); i++) {
    await page.keyboard.press('ArrowDown');
  }
  await page.keyboard.press('Enter');

  await expect(page.locator(RADIO)).toBeVisible();
  await expect(audioOnly.locator('.menu-item-value')).toHaveText('On');
  await expect(page.locator('#player-menu')).toBeVisible();

  await page.keyboard.press('Enter');

  await expect(page.locator(RADIO)).toBeHidden();
  await expect(audioOnly.locator('.menu-item-value')).toHaveText('Off');
});

test('Back stops the stream and takes the radio screen with it', async ({ page }) => {
  await setup(page);
  await page.locator(ROW).first().click();
  await expect(page.locator(RADIO)).toBeVisible();

  await pressBack(page);

  await expect(page.locator('#view-player')).toBeHidden();
  await expect(page.locator(RADIO)).toBeHidden();
});

test('the live preview shows logo and name in the slot, then full screen takes the whole box', async ({ page }) => {
  await setup(page, { preview: true });

  await page.locator(ROW).first().click();

  await expect(page.locator(RADIO)).toBeVisible();
  await expect(page.locator(RADIO)).toHaveAttribute('data-preview', '');
  await expect(page.locator(`${RADIO} .radio-name`)).toHaveText('Alpha Radio');
  expect(await box(page, RADIO)).toEqual(await box(page, SLOT));

  await page.locator(ROW).first().click();

  await expect(page.locator('#view-player')).toBeVisible();
  await expect(page.locator(RADIO)).not.toHaveAttribute('data-preview', '');
  expect(await box(page, RADIO)).toEqual(await box(page, '#video-player'));
});

async function titleUrls(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { titleCalls: Array<{ params: { url: string } }> })
    .titleCalls.map(call => call.params.url));
}

async function titleCalls(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { titleCalls: unknown[] }).titleCalls.length);
}

test('a direct radio shows the song its stream reports, above the programme', async ({ page }) => {
  await setup(page, { channels: DIRECT, rows: 1, stub: { title: 'Artist 1 - Track 1' } });

  await page.locator(ROW).first().click();

  await expect(page.locator(`${RADIO} .radio-song-title`)).toHaveText('Artist 1 - Track 1');
  await expect(page.locator(`${RADIO} .radio-song .radio-now-label`)).toHaveText('NOW');
  await expect(page.locator(`${RADIO} .radio-name`)).toHaveText('Alpha Radio');
  expect(await titleCalls(page)).toBeGreaterThan(0);
});

test('a direct radio whose stream has no title looks as it did before', async ({ page }) => {
  await setup(page, { channels: DIRECT, rows: 1, stub: { fail: 'no_icy' } });

  await page.locator(ROW).first().click();

  await expect(page.locator(`${RADIO} .radio-name`)).toHaveText('Alpha Radio');
  await expect.poll(() => titleCalls(page)).toBeGreaterThan(0);
  await expect(page.locator(`${RADIO} .radio-song`)).toHaveCount(0);
});

test('a song that looks like markup is shown as text', async ({ page }) => {
  await setup(page, { channels: DIRECT, rows: 1, stub: { title: '<img src=x onerror=alert(1)>' } });

  await page.locator(ROW).first().click();

  await expect(page.locator(`${RADIO} .radio-song-title`)).toHaveText('<img src=x onerror=alert(1)>');
  await expect(page.locator(`${RADIO} img[src="x"]`)).toHaveCount(0);
});

test('a manifest radio never asks the service for a title', async ({ page }) => {
  await setup(page, { stub: { title: 'Artist 1 - Track 1' } });

  await page.locator(ROW).first().click();
  await expect(page.locator(RADIO)).toBeVisible();
  await page.waitForTimeout(1500);

  expect(await titleCalls(page)).toBe(0);
  await expect(page.locator(`${RADIO} .radio-song`)).toHaveCount(0);
});

test('the title request carries the URL the player plays, with time variables filled', async ({ page }) => {
  await setup(page, { channels: TOKENED, rows: 1, stub: { title: 'Artist 1 - Track 1' } });

  await page.locator(ROW).first().click();
  await expect.poll(() => titleCalls(page)).toBeGreaterThan(0);

  expect((await titleUrls(page))[0]).toMatch(/^http:\/\/host\/ch1\.mp3\?t=\d+$/);
});

