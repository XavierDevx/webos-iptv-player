import { expect, routeLiveManifest, routePlaylist, test, type Page } from './helpers';

const CHANNELS = [
  '#EXTM3U',
  '#EXTINF:-1 tvg-id="ch1" radio="true" group-title="Group 1",Alpha Radio',
  'http://host/ch1.m3u8',
  '#EXTINF:-1 tvg-id="ch2" group-title="Group 1",Bravo',
  'http://host/ch2.m3u8',
].join('\n');
const ROW = '#channel-browser .channel-main .channel-item';
const RADIO = '#radio-screen';
const SLOT = '#view-channels .live-preview-slot';

// The synthetic stream never decodes, so the element reports no picture
// unless a test gives it one.
async function setup(page: Page, options: { preview?: boolean; picture?: boolean } = {}): Promise<void> {
  await routePlaylist(page, CHANNELS);
  await routeLiveManifest(page);
  await page.addInitScript(({ preview, picture }) => {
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
  }, { preview: options.preview, picture: options.picture });
  await page.goto('/');
  await expect(page.locator(ROW)).toHaveCount(2);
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

test('a stream that has a picture never shows it, even when tagged as radio', async ({ page }) => {
  await setup(page, { picture: true });

  await page.locator(ROW).first().click();
  await expect(page.locator('#view-player')).toBeVisible();
  await page.waitForTimeout(2500);

  await expect(page.locator(RADIO)).toBeHidden();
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
