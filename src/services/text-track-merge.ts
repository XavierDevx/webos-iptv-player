import { mergeSameTextCues } from './webvtt-cue-track';

const MERGE_INTERVAL_MS = 250;
// A source that clips a caption at its segment boundaries sends pieces that abut exactly.
const MERGE_GAP_S = 0.05;
const MERGE_WINDOW_S = 30;

// Shaka fills the element's text tracks itself, one cue per piece the source sends, and
// the engine draws each piece as a box of its own. Cues arrive seconds before they show,
// so a short poll joins them in time without reaching into Shaka's internals.
export function watchTextTrackMerges(video: HTMLVideoElement): () => void {
  const timer = setInterval(() => {
    const tracks = video.textTracks;
    if (!tracks) return;
    for (let i = 0; i < tracks.length; i++) {
      if (tracks[i].kind !== 'metadata') mergeSameTextCues(tracks[i], MERGE_GAP_S, MERGE_WINDOW_S);
    }
  }, MERGE_INTERVAL_MS);
  return () => clearInterval(timer);
}
