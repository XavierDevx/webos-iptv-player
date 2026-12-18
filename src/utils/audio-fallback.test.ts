import { describe, expect, it } from 'vitest';
import { hasChannelHeaders, isEarlyAudioEnd, isFallbackStreamUrl, type EarlyEndInput } from './audio-fallback';

const EARLY: EarlyEndInput = {
  direct: true,
  live: true,
  noPicture: true,
  ownHeaders: false,
  playedSecs: 1.5,
};

describe('isEarlyAudioEnd', () => {
  it('is true for a live direct audio stream that played briefly', () => {
    expect(isEarlyAudioEnd(EARLY)).toBe(true);
  });

  it('is false for a manifest, a non-live stream, a picture, or headers of its own', () => {
    expect(isEarlyAudioEnd({ ...EARLY, direct: false })).toBe(false);
    expect(isEarlyAudioEnd({ ...EARLY, live: false })).toBe(false);
    expect(isEarlyAudioEnd({ ...EARLY, noPicture: false })).toBe(false);
    expect(isEarlyAudioEnd({ ...EARLY, ownHeaders: true })).toBe(false);
  });

  it('is false for a stream that never started and for one that played the limit or longer', () => {
    expect(isEarlyAudioEnd({ ...EARLY, playedSecs: 0 })).toBe(false);
    expect(isEarlyAudioEnd({ ...EARLY, playedSecs: 10 })).toBe(false);
    expect(isEarlyAudioEnd({ ...EARLY, playedSecs: 11 })).toBe(false);
    expect(isEarlyAudioEnd({ ...EARLY, playedSecs: 9.99 })).toBe(true);
  });

  it('is false for a position that is not a number', () => {
    expect(isEarlyAudioEnd({ ...EARLY, playedSecs: NaN })).toBe(false);
  });
});

describe('hasChannelHeaders', () => {
  it('is true for any declared header, a Referer included', () => {
    expect(hasChannelHeaders({ 'User-Agent': 'Agent 1' })).toBe(true);
    expect(hasChannelHeaders({ Referer: 'http://host/' })).toBe(true);
  });

  it('is false without one', () => {
    expect(hasChannelHeaders({})).toBe(false);
  });
});

describe('isFallbackStreamUrl', () => {
  it('accepts an extension-less or audio URL and refuses manifests and video containers', () => {
    expect(isFallbackStreamUrl('http://host/radio')).toBe(true);
    expect(isFallbackStreamUrl('http://host/radio.mp3')).toBe(true);
    expect(isFallbackStreamUrl('http://host/a.m3u8')).toBe(false);
    expect(isFallbackStreamUrl('http://host/a.mpd')).toBe(false);
    expect(isFallbackStreamUrl('http://host/a.ts')).toBe(false);
    expect(isFallbackStreamUrl('http://host/a.flv')).toBe(false);
    expect(isFallbackStreamUrl('http://host/a?output=ts')).toBe(false);
  });
});
