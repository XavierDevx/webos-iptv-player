import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchTextTrackMerges } from './text-track-merge';

interface FakeCue { startTime: number; endTime: number; text: string }

function fakeTrack(kind: string, pieces: Array<[number, number, string]>, withCues = true) {
  const cues: FakeCue[] = pieces.map(([startTime, endTime, text]) => ({ startTime, endTime, text }));
  return {
    kind,
    cues: withCues ? cues : null,
    removeCue: vi.fn((cue: FakeCue) => { cues.splice(cues.indexOf(cue), 1); }),
    list: cues,
  };
}

function fakeVideo(...tracks: Array<ReturnType<typeof fakeTrack>>): HTMLVideoElement {
  return { textTracks: tracks } as unknown as HTMLVideoElement;
}

const shape = (track: ReturnType<typeof fakeTrack>) =>
  track.list.map(cue => [cue.startTime, cue.endTime, cue.text]);

describe('watchTextTrackMerges', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('joins pieces of one caption that the source clipped at its cuts', () => {
    vi.useFakeTimers();
    const track = fakeTrack('subtitles', [
      [22.6, 24, 'Alpha'], [24, 28, 'Alpha'], [28, 28.9, 'Alpha'],
    ]);
    const stop = watchTextTrackMerges(fakeVideo(track));

    vi.advanceTimersByTime(300);

    expect(shape(track)).toEqual([[22.6, 28.9, 'Alpha']]);
    stop();
  });

  it('joins a piece that arrives after the first pass', () => {
    vi.useFakeTimers();
    const track = fakeTrack('subtitles', [[22.6, 24, 'Alpha']]);
    const stop = watchTextTrackMerges(fakeVideo(track));
    vi.advanceTimersByTime(300);

    track.list.push({ startTime: 24, endTime: 28, text: 'Alpha' });
    vi.advanceTimersByTime(300);

    expect(shape(track)).toEqual([[22.6, 28, 'Alpha']]);
    stop();
  });

  it('keeps a repeated line that follows after a real pause', () => {
    vi.useFakeTimers();
    const track = fakeTrack('subtitles', [[22, 22.5, 'No.'], [23.2, 23.7, 'No.']]);
    const stop = watchTextTrackMerges(fakeVideo(track));

    vi.advanceTimersByTime(300);

    expect(shape(track)).toEqual([[22, 22.5, 'No.'], [23.2, 23.7, 'No.']]);
    stop();
  });

  it('leaves a metadata track and a track without cues alone', () => {
    vi.useFakeTimers();
    const metadata = fakeTrack('metadata', [[1, 2, 'Alpha'], [2, 3, 'Alpha']]);
    const hidden = fakeTrack('subtitles', [], false);
    const stop = watchTextTrackMerges(fakeVideo(metadata, hidden));

    expect(() => vi.advanceTimersByTime(300)).not.toThrow();

    expect(shape(metadata)).toEqual([[1, 2, 'Alpha'], [2, 3, 'Alpha']]);
    stop();
  });

  it('stops joining once it is stopped', () => {
    vi.useFakeTimers();
    const track = fakeTrack('subtitles', [[22.6, 24, 'Alpha'], [24, 28, 'Alpha']]);
    const stop = watchTextTrackMerges(fakeVideo(track));
    stop();

    vi.advanceTimersByTime(1000);

    expect(shape(track)).toEqual([[22.6, 24, 'Alpha'], [24, 28, 'Alpha']]);
  });
});
