import { CONFIG } from '../config';
import { streamUrlMime } from './url';

export interface EarlyEndInput {
  direct: boolean;
  live: boolean;
  noPicture: boolean;
  ownHeaders: boolean;
  playedSecs: number;
}

// A direct audio stream whose server cut it soon after it started playing.
export function isEarlyAudioEnd(input: EarlyEndInput): boolean {
  return input.direct && input.live && input.noPicture && !input.ownHeaders
    && input.playedSecs > 0 && input.playedSecs * 1000 < CONFIG.PLAYER.AUDIO_EARLY_END_MS;
}

// A channel that declares any header is the headers chain's, never this fallback's.
export function hasChannelHeaders(headers: Record<string, string>): boolean {
  return Object.keys(headers).length > 0;
}

// Not a manifest and not a transport stream or FLV, which carry video.
export function isFallbackStreamUrl(url: string): boolean {
  return streamUrlMime(url) === '';
}
