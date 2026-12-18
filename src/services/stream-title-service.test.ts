// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../config';
import { noteConnectionLimit, resetConnectionLimits } from './connection-limits';
import {
  cleanSongTitle,
  fetchStreamTitleViaService,
  isDirectStreamUrl,
  streamTitleRequest,
} from './stream-title-service';

interface BridgeCall {
  uri: string;
  payload: Record<string, unknown>;
  reply: (response: Record<string, unknown>) => void;
}

function installBridge(): { calls: BridgeCall[]; cancels: () => number } {
  const calls: BridgeCall[] = [];
  let cancels = 0;
  class FakePalmServiceBridge {
    onservicecallback: ((message: string) => void) | null = null;
    call(uri: string, payload: string): void {
      calls.push({
        uri,
        payload: JSON.parse(payload) as Record<string, unknown>,
        reply: response => this.onservicecallback?.(JSON.stringify(response)),
      });
    }
    cancel(): void {
      cancels++;
    }
  }
  Object.defineProperty(window, 'PalmServiceBridge', { configurable: true, value: FakePalmServiceBridge });
  return { calls, cancels: () => cancels };
}

const OPTIONS = { timeoutMs: 5000, graceMs: 3000 };

afterEach(() => {
  resetConnectionLimits();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'PalmServiceBridge');
});

describe('fetchStreamTitleViaService', () => {
  it('resolves to unavailable without a Luna bridge', async () => {
    await expect(fetchStreamTitleViaService('http://host/a', {}, OPTIONS))
      .resolves.toEqual({ ok: false, reason: 'unavailable' });
  });

  it('asks the bundled service with the URL, headers, and timeout, and returns the title', async () => {
    const bridge = installBridge();
    const result = fetchStreamTitleViaService('http://host/a', { Referer: 'http://host/r' }, OPTIONS);
    expect(bridge.calls).toHaveLength(1);
    expect(bridge.calls[0].uri).toBe(`luna://${__SERVICE_ID__}/fetchStreamTitle`);
    expect(bridge.calls[0].payload).toEqual({
      url: 'http://host/a',
      headers: { Referer: 'http://host/r' },
      timeoutMs: 5000,
    });
    bridge.calls[0].reply({ returnValue: true, title: 'Artist 1 - Track 1' });
    await expect(result).resolves.toEqual({ ok: true, title: 'Artist 1 - Track 1' });
  });

  it('rejects a reply whose title is not a string', async () => {
    const bridge = installBridge();
    const result = fetchStreamTitleViaService('http://host/a', {}, OPTIONS);
    bridge.calls[0].reply({ returnValue: true, title: 42 });
    await expect(result).resolves.toEqual({ ok: false, reason: 'invalid' });
  });

  it('passes the service error code through as the reason', async () => {
    const bridge = installBridge();
    const result = fetchStreamTitleViaService('http://host/a', {}, OPTIONS);
    bridge.calls[0].reply({ returnValue: false, errorCode: 'no_icy', errorText: 'No ICY' });
    await expect(result).resolves.toEqual({ ok: false, reason: 'no_icy' });
  });

  it('reports a Luna bus error as unavailable', async () => {
    const bridge = installBridge();
    const result = fetchStreamTitleViaService('http://host/a', {}, OPTIONS);
    bridge.calls[0].reply({ returnValue: false, errorCode: -1, errorText: 'Service does not exist' });
    await expect(result).resolves.toEqual({ ok: false, reason: 'unavailable' });
  });

  it('resolves to aborted for a signal that already fired, without calling the service', async () => {
    const bridge = installBridge();
    const controller = new AbortController();
    controller.abort();
    await expect(fetchStreamTitleViaService('http://host/a', {}, { ...OPTIONS, signal: controller.signal }))
      .resolves.toEqual({ ok: false, reason: 'aborted' });
    expect(bridge.calls).toHaveLength(0);
  });

  it('cancels the request when the signal fires', async () => {
    const bridge = installBridge();
    const controller = new AbortController();
    const result = fetchStreamTitleViaService('http://host/a', {}, { ...OPTIONS, signal: controller.signal });
    controller.abort();
    await expect(result).resolves.toEqual({ ok: false, reason: 'aborted' });
    expect(bridge.cancels()).toBe(1);
  });

  it('times out after the wait plus the grace and cancels the request', async () => {
    vi.useFakeTimers();
    const bridge = installBridge();
    const result = fetchStreamTitleViaService('http://host/a', {}, OPTIONS);
    await vi.advanceTimersByTimeAsync(OPTIONS.timeoutMs + OPTIONS.graceMs);
    await expect(result).resolves.toEqual({ ok: false, reason: 'timeout' });
    expect(bridge.cancels()).toBe(1);
  });
});

describe('cleanSongTitle', () => {
  it('trims and collapses whitespace', () => {
    expect(cleanSongTitle('  Artist 1 \n- Track 1  ', 'Station 1')).toBe('Artist 1 - Track 1');
  });

  it('removes control characters', () => {
    expect(cleanSongTitle('Artist\u0000 1\u0007 - Track 1', 'Station 1')).toBe('Artist 1 - Track 1');
  });

  it('caps a very long title', () => {
    const title = cleanSongTitle('x'.repeat(10000), 'Station 1');
    expect(title).toHaveLength(CONFIG.PLAYER.RADIO_TITLE_MAX_CHARS);
  });

  it('treats the station name, empty text, and punctuation alone as no title', () => {
    expect(cleanSongTitle('alpha radio', 'Alpha Radio')).toBe('');
    expect(cleanSongTitle('   ', 'Alpha Radio')).toBe('');
    expect(cleanSongTitle('---', 'Alpha Radio')).toBe('');
  });

  it('leaves markup as text for the view to escape', () => {
    expect(cleanSongTitle('<b>x</b>', 'Station 1')).toBe('<b>x</b>');
  });
});

describe('isDirectStreamUrl', () => {
  it('accepts progressive and extension-less streams', () => {
    for (const url of ['http://host/a.mp3', 'http://host/a', 'http://host/a;stream', 'http://host/a.aac?x=1']) {
      expect(isDirectStreamUrl(url)).toBe(true);
    }
  });

  it('rejects HLS and DASH manifests', () => {
    for (const url of ['http://host/a.m3u8?x=1', 'http://host/a.mpd', 'http://host/A.M3U8']) {
      expect(isDirectStreamUrl(url)).toBe(false);
    }
  });
});

describe('streamTitleRequest', () => {
  it('passes a direct stream with its headers through', () => {
    expect(streamTitleRequest('http://host/a.mp3', { Referer: 'http://host/r' }, ['p1']))
      .toEqual({ url: 'http://host/a.mp3', headers: { Referer: 'http://host/r' } });
  });

  it('asks nothing of a manifest stream', () => {
    expect(streamTitleRequest('http://host/a.m3u8', {}, ['p1'])).toBeNull();
  });

  it('never opens a second connection on a one-connection account', () => {
    noteConnectionLimit('p1', 1);
    expect(streamTitleRequest('http://host/a.mp3', {}, ['p1'])).toBeNull();
    expect(streamTitleRequest('http://host/a.mp3', {}, ['p2'])).not.toBeNull();
    noteConnectionLimit('p1', 2);
    expect(streamTitleRequest('http://host/a.mp3', {}, ['p1'])).not.toBeNull();
  });
});

