// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../config';
import type { Channel, Programme } from '../types';
import { hasPicture, PlayerRadio } from './player-radio';
import type { PlayerOsdSnapshot } from './player-osd';
import * as titles from '../services/stream-title-service';

vi.mock('../services/stream-title-service', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/stream-title-service')>()),
  fetchStreamTitleViaService: vi.fn(),
}));

const GRACE = CONFIG.PLAYER.RADIO_GRACE_MS;
const POLL = CONFIG.PLAYER.RADIO_TITLE_POLL_MS;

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
    radio.beginLoad(channel());
    radio.mediaReady();
    vi.advanceTimersByTime(GRACE);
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

describe('PlayerRadio song title', () => {
  type Reply = Awaited<ReturnType<typeof titles.fetchStreamTitleViaService>>;
  const fetchTitle = vi.mocked(titles.fetchStreamTitleViaService);
  let request: { url: string; headers: Record<string, string> } | null;
  let current: Channel;
  let replies: Array<(reply: Reply) => void>;

  function other(id: string, name: string): Channel {
    return { ...channel(true), id, name };
  }

  function titled(): PlayerRadio {
    return new PlayerRadio({
      getVideo: () => video,
      getElement: () => element,
      getSnapshot: () => ({ channel: current, nowPlaying: null, upcoming: null, ...state } as PlayerOsdSnapshot),
      getTitleRequest: () => request,
    });
  }

  function song(): string | undefined {
    return element.querySelector('.radio-song-title')?.textContent ?? undefined;
  }

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }

  beforeEach(() => {
    radio.stop();
    request = { url: 'http://host/a.mp3', headers: { Referer: 'http://host/r' } };
    current = channel(true);
    replies = [];
    fetchTitle.mockReset();
    fetchTitle.mockImplementation(() => new Promise<Reply>(resolve => { replies.push(resolve); }));
    radio = titled();
  });

  it('polls at once and every interval for a shown direct radio, and shows the title', async () => {
    radio.beginLoad(current);
    expect(fetchTitle).toHaveBeenCalledTimes(1);
    expect(fetchTitle.mock.calls[0][0]).toBe('http://host/a.mp3');
    expect(fetchTitle.mock.calls[0][1]).toEqual({ Referer: 'http://host/r' });

    replies[0]({ ok: true, title: 'Artist 1 - Track 1' });
    await settle();
    expect(song()).toBe('Artist 1 - Track 1');

    await vi.advanceTimersByTimeAsync(POLL);
    expect(fetchTitle).toHaveBeenCalledTimes(2);
    replies[1]({ ok: true, title: 'Artist 2 - Track 2' });
    await settle();
    expect(song()).toBe('Artist 2 - Track 2');
  });

  it('never polls a manifest stream or when there is nothing to ask', async () => {
    request = { url: 'http://host/a.m3u8', headers: {} };
    radio.beginLoad(current);
    request = null;
    radio.stop();
    radio.beginLoad(current);
    await vi.advanceTimersByTimeAsync(POLL * 3);

    expect(fetchTitle).not.toHaveBeenCalled();
    expect(song()).toBeUndefined();
  });

  it('discards a reply that arrives after a zap or after the screen stops', async () => {
    radio.beginLoad(current);
    current = other('ch2', 'Bravo');
    request = { url: 'http://host/b.mp3', headers: {} };
    radio.beginLoad(current);
    await vi.advanceTimersByTimeAsync(GRACE);
    expect(fetchTitle).toHaveBeenCalledTimes(2);

    replies[0]({ ok: true, title: 'Old Station Song' });
    await settle();
    expect(song()).toBeUndefined();

    replies[1]({ ok: true, title: 'New Station Song' });
    await settle();
    expect(song()).toBe('New Station Song');

    radio.stop();
    await settle();
    expect(radio.isShown()).toBe(false);
    expect(element.classList.contains('hidden')).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits out the grace period after a zap before asking, so a TV channel never gets a poll', async () => {
    radio.beginLoad(current);
    replies[0]({ ok: true, title: 'Artist 1 - Track 1' });
    await settle();
    expect(fetchTitle).toHaveBeenCalledTimes(1);

    current = { ...other('ch2', 'Bravo'), radio: false };
    radio.beginLoad(current);
    await vi.advanceTimersByTimeAsync(GRACE - 1);
    expect(fetchTitle).toHaveBeenCalledTimes(1);

    setSize(1280, 720);
    radio.resized();
    await vi.advanceTimersByTimeAsync(GRACE * 4);

    expect(fetchTitle).toHaveBeenCalledTimes(1);
  });

  it('asks the new station once the grace period passes with no picture', async () => {
    radio.beginLoad(current);
    current = other('ch2', 'Bravo');
    radio.beginLoad(current);
    await vi.advanceTimersByTimeAsync(GRACE);

    expect(fetchTitle).toHaveBeenCalledTimes(2);
  });

  it('clears the previous station title as soon as a zap starts', async () => {
    radio.beginLoad(current);
    replies[0]({ ok: true, title: 'Old Station Song' });
    await settle();

    current = other('ch2', 'Bravo');
    radio.beginLoad(current);

    expect(song()).toBeUndefined();
  });

  it('stops after consecutive failures, and a success resets the count', async () => {
    const max = CONFIG.PLAYER.RADIO_TITLE_MAX_FAILURES;
    radio.beginLoad(current);
    for (let i = 0; i < max - 1; i++) {
      replies[i]({ ok: false, reason: 'no_icy' });
      await vi.advanceTimersByTimeAsync(POLL);
    }
    replies[max - 1]({ ok: true, title: 'Artist 1 - Track 1' });
    await vi.advanceTimersByTimeAsync(POLL);
    expect(fetchTitle).toHaveBeenCalledTimes(max + 1);

    for (let i = 0; i < max; i++) {
      replies[max + i]({ ok: false, reason: 'timeout' });
      await vi.advanceTimersByTimeAsync(POLL);
    }
    const calls = fetchTitle.mock.calls.length;
    await vi.advanceTimersByTimeAsync(POLL * 5);

    expect(fetchTitle).toHaveBeenCalledTimes(calls);
    expect(song()).toBeUndefined();
  });

  it('removes the song when a later title is empty', async () => {
    radio.beginLoad(current);
    replies[0]({ ok: true, title: 'Artist 1 - Track 1' });
    await settle();
    expect(song()).toBe('Artist 1 - Track 1');

    await vi.advanceTimersByTimeAsync(POLL);
    replies[1]({ ok: true, title: current.name });
    await settle();

    expect(element.querySelector('.radio-song')).toBeNull();
  });

  it('stops polling once a picture hides the screen, and leaves no timer behind', async () => {
    current = { ...current, radio: false };
    radio.beginLoad(current);
    radio.mediaReady();
    await vi.advanceTimersByTimeAsync(GRACE);
    replies[0]({ ok: true, title: 'Artist 1 - Track 1' });
    await settle();

    setSize(1280, 720);
    radio.resized();
    await vi.advanceTimersByTimeAsync(POLL * 3);

    expect(fetchTitle).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('logs the outcome on the first poll and when it changes, never the title', async () => {
    const logs = vi.spyOn(console, 'log');
    radio.beginLoad(current);
    replies[0]({ ok: true, title: 'Artist 1 - Track 1' });
    await vi.advanceTimersByTimeAsync(POLL);
    replies[1]({ ok: true, title: 'Artist 2 - Track 2' });
    await vi.advanceTimersByTimeAsync(POLL);
    replies[2]({ ok: true, title: '' });
    await vi.advanceTimersByTimeAsync(POLL);
    replies[3]({ ok: false, reason: 'no_icy' });
    await settle();

    const text = logged(logs);
    const lines = text.split('\n').filter(line => line.includes('event=player.radio.title'));
    expect(lines.map(line => /outcome=(\w+)/.exec(line)?.[1])).toEqual(['ok', 'none', 'failed']);
    expect(lines[2]).toContain('reason=no_icy');
    expect(text).not.toContain('Artist');
    expect(text).not.toContain('http://host/a.mp3');
  });
});


describe('PlayerRadio audio mode', () => {
  it('keeps the screen of a channel tagged radio when its stream shows a picture', () => {
    radio.beginLoad(channel(true));

    setSize(1280, 720);
    radio.resized();
    radio.mediaReady();
    vi.advanceTimersByTime(CONFIG.PLAYER.RADIO_PICTURE_POLL_MS * 2);

    expect(radio.isShown()).toBe(true);
    expect(element.classList.contains('hidden')).toBe(false);
  });

  it('shows no screen for an untagged channel with a picture while the mode is off', () => {
    setSize(1280, 720);
    radio.beginLoad(channel());
    radio.mediaReady();
    vi.advanceTimersByTime(GRACE * 2);

    expect(radio.isShown()).toBe(false);
  });

  it('shows the screen over a picture when turned on and hides it when turned off', () => {
    const logs = vi.spyOn(console, 'log');
    setSize(1280, 720);
    radio.beginLoad(channel());
    radio.mediaReady();

    radio.setAudioMode(true);

    expect(radio.audioModeOn()).toBe(true);
    expect(radio.isShown()).toBe(true);
    expect(element.classList.contains('hidden')).toBe(false);
    expect(logged(logs)).toContain('reason=mode');

    radio.setAudioMode(false);

    expect(radio.audioModeOn()).toBe(false);
    expect(radio.isShown()).toBe(false);
    expect(element.classList.contains('hidden')).toBe(true);
  });

  it('keeps the screen of a stream with no picture when turned off', () => {
    radio.beginLoad(channel());
    radio.mediaReady();
    vi.advanceTimersByTime(GRACE);
    expect(radio.isShown()).toBe(true);

    radio.setAudioMode(true);
    radio.setAudioMode(false);

    expect(radio.isShown()).toBe(true);
  });

  it('keeps the screen of a tagged channel when turned off over a picture', () => {
    radio.beginLoad(channel(true));
    setSize(1280, 720);
    radio.setAudioMode(true);

    radio.setAudioMode(false);

    expect(radio.isShown()).toBe(true);
  });

  it('shows the screen for the next channel at once when the mode is on', () => {
    setSize(1280, 720);
    radio.beginLoad(channel());
    radio.setAudioMode(true);
    radio.beginLoad(null);
    expect(radio.isShown()).toBe(false);

    radio.beginLoad(channel());

    expect(radio.isShown()).toBe(true);
    radio.mediaReady();
    expect(radio.isShown()).toBe(true);
  });

  it('turned on during the grace period leaves no timer behind after stop', () => {
    radio.beginLoad(channel());
    radio.mediaReady();

    radio.setAudioMode(true);
    vi.advanceTimersByTime(GRACE);
    radio.stop();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('is off for a new instance and shows nothing without a load', () => {
    radio.setAudioMode(true);
    expect(radio.isShown()).toBe(false);

    const fresh = new PlayerRadio({
      getVideo: () => video,
      getElement: () => element,
      getSnapshot: () => ({ channel: channel(), nowPlaying: null, upcoming: null } as PlayerOsdSnapshot),
    });
    expect(fresh.audioModeOn()).toBe(false);
    fresh.stop();
  });
});
