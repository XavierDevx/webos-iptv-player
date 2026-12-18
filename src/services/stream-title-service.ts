import { CONFIG } from '../config';
import { extFromUrl } from '../utils/url';
import { connectionLimit } from './connection-limits';
import { isLunaAvailable, lunaRequest, type LunaResponse } from './luna';

const REASON = /^[a-z0-9_]{1,32}$/;
// Any non-ASCII character counts as a letter, since the legacy engine has no \p{L}.
const WORDLIKE = /[0-9A-Za-z\u00C0-\uFFFF]/;

export type StreamTitleResult = { ok: true; title: string } | { ok: false; reason: string };

interface FetchStreamTitleResponse extends LunaResponse {
  title?: unknown;
}

export interface StreamTitleOptions {
  timeoutMs: number;
  // Added to the app-side wait: the service may still be starting.
  graceMs: number;
  signal?: AbortSignal;
}

function failureReason(response: LunaResponse): string {
  const code: unknown = response.errorCode;
  // A string code is the service's own; a numeric one is the Luna bus's.
  return typeof code === 'string' && REASON.test(code) ? code : 'unavailable';
}

/**
 * Ask the bundled service for the song a direct radio is playing, read from
 * the stream's ICY metadata, which the page cannot read. Never rejects.
 */
export function fetchStreamTitleViaService(
  url: string,
  headers: Record<string, string>,
  options: StreamTitleOptions,
): Promise<StreamTitleResult> {
  return new Promise<StreamTitleResult>(resolve => {
    const signal = options.signal;
    if (signal?.aborted) {
      resolve({ ok: false, reason: 'aborted' });
      return;
    }
    if (!isLunaAvailable()) {
      resolve({ ok: false, reason: 'unavailable' });
      return;
    }
    let settled = false;
    let request: { cancel(): void } | null = null;
    const onAbort = (): void => settle({ ok: false, reason: 'aborted' });
    const timer = setTimeout(() => settle({ ok: false, reason: 'timeout' }),
      options.timeoutMs + options.graceMs);
    function settle(result: StreamTitleResult): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      request?.cancel();
      resolve(result);
    }
    signal?.addEventListener('abort', onAbort);
    try {
      request = lunaRequest<FetchStreamTitleResponse>(`luna://${CONFIG.SERVICE_ID}`, {
        method: 'fetchStreamTitle',
        parameters: { url, headers, timeoutMs: options.timeoutMs },
        onSuccess: response => {
          if (typeof response.title !== 'string') {
            settle({ ok: false, reason: 'invalid' });
            return;
          }
          settle({ ok: true, title: response.title });
        },
        onFailure: response => settle({ ok: false, reason: failureReason(response) }),
      });
    } catch {
      settle({ ok: false, reason: 'unavailable' });
    }
  });
}

// Plain text for the radio screen: one bounded line, or '' for no title.
export function cleanSongTitle(raw: string, channelName: string): string {
  const title = raw
    .replace(/[\t\n\r]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, CONFIG.PLAYER.RADIO_TITLE_MAX_CHARS)
    .trim();
  if (!WORDLIKE.test(title)) return '';
  return title.toLowerCase() === channelName.trim().toLowerCase() ? '' : title;
}

// A manifest carries no ICY metadata in the stream itself.
export function isDirectStreamUrl(url: string): boolean {
  const ext = extFromUrl(url);
  return ext !== 'm3u8' && ext !== 'mpd';
}

// What to ask the service for a playing channel, or null when asking would
// do harm: a manifest has no ICY metadata, and on a one-connection account
// the extra connection could cut the stream that is playing.
export function streamTitleRequest(
  url: string,
  headers: Record<string, string>,
  playlistIds: readonly string[],
): { url: string; headers: Record<string, string> } | null {
  if (!isDirectStreamUrl(url) || connectionLimit(playlistIds) === 1) return null;
  return { url, headers };
}

