// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../config';
import type { Channel, Programme } from '../types';
import { hasPicture, PlayerRadio } from './player-radio';
import type { PlayerOsdSnapshot } from './player-osd';

const GRACE = CONFIG.PLAYER.RADIO_GRACE_MS;

function channel(radio = false): Channel {
  return {
    id: 'ch1', name: 'Alpha', logo: '', group: 'Group 1', url: 'http://host/a', extras: null, radio,
    playlistIds: [], catchup: '', catchupSource: '', catchupDays: 0,
  };
}

let video: HTMLVideoElement;
let element: HTMLElement;
let radio: PlayerRadio;
let size: { width: number; height: number; tracks: number | undefined };
let state: Partial<PlayerOsdSnapshot>;
let ready: number;

function setSize(width: number, height: number, tracks: number | undefined = undefined): void {
  size = { width, height, tracks };
}

function logged(logs: { mock: { calls: unknown[][] } }): string {
  return logs.mock.calls.map(args => args.join(' ')).join('\n');
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<video></video><div id="radio-screen" class="hidden"></div>';
  video = document.querySelector('video')!;
  element = document.querySelector('#radio-screen')!;
  state = {};
  ready = 4;
  Object.defineProperty(video, 'readyState', { configurable: true, get: () => ready });
  setSize(0, 0);
  Object.defineProperty(video, 'videoWidth', { configurable: true, get: () => size.width });
  Object.defineProperty(video, 'videoHeight', { configurable: true, get: () => size.height });
  Object.defineProperty(video, 'videoTracks', {
    configurable: true,
    get: () => (size.tracks === undefined ? undefined : { length: size.tracks }),
  });
  radio = new PlayerRadio({
    getVideo: () => video,
    getElement: () => element,
    getSnapshot: () => ({ channel: channel(), nowPlaying: null, upcoming: null, ...state } as PlayerOsdSnapshot),
  });
});

afterEach(() => {
  radio.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('hasPicture', () => {
  it('is false for a stream with no video size and no video track', () => {
    expect(hasPicture(video)).toBe(false);
  });

  it('is true once either dimension is known or a video track exists', () => {
    setSize(1280, 0);
    expect(hasPicture(video)).toBe(true);
    setSize(0, 720);
    expect(hasPicture(video)).toBe(true);
    setSize(0, 0, 1);
    expect(hasPicture(video)).toBe(true);
  });
});

describe('PlayerRadio', () => {
  it('shows at once for a flagged channel and logs reason=flag', () => {
    const logs = vi.spyOn(console, 'log');

    radio.beginLoad(channel(true));

    expect(radio.isShown()).toBe(true);
    expect(element.classList.contains('hidden')).toBe(false);
    expect(logged(logs)).toContain('event=player.radio.shown');
    expect(logged(logs)).toContain('reason=flag');
  });

  it('shows after the grace period when metadata reports no picture, logging reason=media', () => {
    const logs = vi.spyOn(console, 'log');
    radio.beginLoad(channel());

    radio.mediaReady();
    vi.advanceTimersByTime(GRACE - 1);
    expect(radio.isShown()).toBe(false);
    vi.advanceTimersByTime(1);

    expect(radio.isShown()).toBe(true);
    expect(element.classList.contains('hidden')).toBe(false);
    expect(logged(logs)).toContain('event=player.radio.shown');
    expect(logged(logs)).toContain('reason=media');
  });

  it('does not show when a picture arrives within the grace period', () => {
    radio.beginLoad(channel());
    radio.mediaReady();
    vi.advanceTimersByTime(GRACE / 2);

    setSize(1280, 720);
    radio.resized();
    vi.advanceTimersByTime(GRACE * 2);

    expect(radio.isShown()).toBe(false);
    expect(element.classList.contains('hidden')).toBe(true);
  });

  it('does not show for a stream whose metadata already has a picture', () => {
    setSize(1280, 720);
    radio.beginLoad(channel());

    radio.mediaReady();
    vi.advanceTimersByTime(GRACE * 2);

    expect(radio.isShown()).toBe(false);
  });

  it("a previous load's grace timer never shows the next load", () => {
    radio.beginLoad(channel());
    radio.mediaReady();
    vi.advanceTimersByTime(GRACE - 10);

    setSize(1280, 720);
    radio.beginLoad(channel());
    vi.advanceTimersByTime(GRACE * 2);

    expect(radio.isShown()).toBe(false);
  });

  it('hides when the element reports a size while shown', () => {
    radio.beginLoad(channel(true));
    expect(radio.isShown()).toBe(true);

    setSize(1280, 720);
    radio.resized();

    expect(radio.isShown()).toBe(false);
    expect(element.classList.contains('hidden')).toBe(true);
  });

  it('keeps the screen through a zap and hides it once the new stream shows a picture', () => {
    radio.beginLoad(channel(true));
    const logs = vi.spyOn(console, 'log');
    state = { channel: { ...channel(), name: 'Bravo' } };

    radio.beginLoad(channel());

    expect(radio.isShown()).toBe(true);
    expect(element.querySelector('.radio-name')?.textContent).toBe('Bravo');
    expect(logged(logs)).not.toContain('event=player.radio.shown');

    setSize(1280, 720);
    radio.mediaReady();
    expect(radio.isShown()).toBe(false);
  });

  it('hides for a load that is not live', () => {
    radio.beginLoad(channel(true));

    radio.beginLoad(null);

    expect(radio.isShown()).toBe(false);
    expect(element.classList.contains('hidden')).toBe(true);
  });

  it('stop hides the screen and cancels a pending show', () => {
    radio.beginLoad(channel());
    radio.mediaReady();

    radio.stop();
    vi.advanceTimersByTime(GRACE * 2);

    expect(radio.isShown()).toBe(false);
    expect(element.classList.contains('hidden')).toBe(true);
  });

  it('logs the event once per load', () => {
    radio.beginLoad(channel(true));
    const logs = vi.spyOn(console, 'log');

    radio.resized();
    radio.mediaReady();
    vi.advanceTimersByTime(GRACE * 2);

    expect(logged(logs)).not.toContain('event=player.radio.shown');
  });

  it('shows nothing for a load without a channel', () => {
    radio.beginLoad(null);
    radio.mediaReady();
    vi.advanceTimersByTime(GRACE * 2);

    expect(radio.isShown()).toBe(false);
  });
});

describe('PlayerRadio content', () => {
  it('paints the channel when shown', () => {
    radio.beginLoad(channel(true));

    expect(element.querySelector('.radio-name')?.textContent).toBe('Alpha');
  });

  it('repaints on a timer while shown, and stops once hidden', () => {
    radio.beginLoad(channel(true));
    state = { channel: { ...channel(), name: 'Bravo' } };

    vi.advanceTimersByTime(CONFIG.PLAYER.RADIO_REFRESH_MS);
    expect(element.querySelector('.radio-name')?.textContent).toBe('Bravo');

    radio.stop();
    state = { channel: { ...channel(), name: 'Charlie' } };
    vi.advanceTimersByTime(CONFIG.PLAYER.RADIO_REFRESH_MS * 2);
    expect(element.querySelector('.radio-name')?.textContent).toBe('Bravo');
  });

  it('falls back to the initial when the logo fails to load, and stays that way on repaint', () => {
    state = { channel: { ...channel(), logo: 'http://host/logo.png' } };
    radio.beginLoad(channel(true));
    const image = element.querySelector('img.radio-logo-img');
    expect(image).not.toBeNull();

    image!.dispatchEvent(new Event('error'));

    expect(element.querySelector('img.radio-logo-img')).toBeNull();
    expect(element.querySelector('.radio-logo-initial')?.textContent).toBe('A');
    radio.refresh();
    expect(element.querySelector('img.radio-logo-img')).toBeNull();
  });
});

describe('PlayerRadio backstops', () => {
  it('does not show over an element that has not loaded metadata', () => {
    radio.beginLoad(channel());
    radio.mediaReady();
    vi.advanceTimersByTime(GRACE - 10);
    ready = 0; // a stall reload swapped in a fresh element

    vi.advanceTimersByTime(10);

    expect(radio.isShown()).toBe(false);
  });

  it('hides a screen shown for lack of a picture when the size arrives without an event', () => {
    radio.beginLoad(channel());
    radio.mediaReady();
    vi.advanceTimersByTime(GRACE);
    expect(radio.isShown()).toBe(true);

    setSize(1280, 720);
    vi.advanceTimersByTime(CONFIG.PLAYER.RADIO_PICTURE_POLL_MS);

    expect(radio.isShown()).toBe(false);
    expect(element.classList.contains('hidden')).toBe(true);
  });
});

describe('PlayerRadio guide', () => {
  function programme(title: string, startAt: number, stopAt: number): Programme {
    return { start: new Date(startAt), stop: new Date(stopAt), title, description: '', category: '', icon: '' };
  }

  it('moves to the next programme as soon as the current one ends', () => {
    const origin = Date.now();
    const first = programme('Program 1', origin - 60_000, origin + 10_000);
    const second = programme('Program 2', origin + 10_000, origin + 70_000);
    const guide = (): Partial<PlayerOsdSnapshot> =>
      (Date.now() < origin + 10_000 ? { nowPlaying: first, upcoming: second } : { nowPlaying: second, upcoming: null });
    radio = new PlayerRadio({
      getVideo: () => video,
      getElement: () => element,
      getSnapshot: () => ({ channel: channel(), ...guide() } as PlayerOsdSnapshot),
    });
    radio.beginLoad(channel(true));
    expect(element.querySelector('.radio-programme-title')?.textContent).toBe('Program 1');

    vi.advanceTimersByTime(11_000);

    expect(element.querySelector('.radio-programme-title')?.textContent).toBe('Program 2');
  });

  it('repaints once the metadata is in, when the guide settled after tune-in', () => {
    radio.beginLoad(channel(true));
    expect(element.querySelector('.radio-programme')).toBeNull();
    state = { nowPlaying: programme('Program 1', Date.now() - 1000, Date.now() + 60_000) };

    radio.mediaReady();

    expect(element.querySelector('.radio-programme-title')?.textContent).toBe('Program 1');
  });
});
