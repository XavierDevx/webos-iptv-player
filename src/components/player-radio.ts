import { CONFIG } from '../config';
import type { Channel, Programme } from '../types';
import { hide, show } from '../utils/dom';
import { createLogger } from '../utils/logger';
import { morph } from '../utils/morph';
import type { PlayerOsdSnapshot } from './player-osd';
import { radioScreenHtml } from './player-radio-view';
import { liveSource, ProgramTranslation } from './program-translation';

const log = createLogger('PlayerRadio');

export interface PlayerRadioOptions {
  getVideo: () => HTMLVideoElement | null;
  getElement: () => HTMLElement | null;
  getSnapshot: () => PlayerOsdSnapshot;
}

type RadioReason = 'flag' | 'media';

export function hasPicture(video: HTMLVideoElement): boolean {
  if (video.videoWidth > 0 || video.videoHeight > 0) return true;
  const tracks = (video as HTMLVideoElement & { videoTracks?: { length: number } }).videoTracks;
  return !!tracks && tracks.length > 0;
}

// Replaces the black rectangle of an audio-only live stream. A channel the
// playlist tags as radio shows it at once; any other stream shows it once its
// metadata has loaded and still reports no picture.
export class PlayerRadio {
  private active = false;
  private shown = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private repaintTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private listening: HTMLElement | null = null;
  // A logo that failed to load stays replaced by the initial across repaints.
  private failedLogo: string | null = null;

  constructor(private readonly options: PlayerRadioOptions) {
    ProgramTranslation.subscribe(() => this.refresh());
  }

  beginLoad(channel: Channel | null): void {
    this.clearTimer();
    this.active = channel !== null;
    if (!channel) {
      this.hideScreen();
      return;
    }
    // A zap keeps the screen up, now for the new channel, until a picture shows.
    if (this.shown) this.refresh();
    else if (channel.radio) this.showScreen('flag');
  }

  mediaReady(): void {
    this.evaluate();
    // The guide may have settled since the load began.
    this.refresh();
  }

  resized(): void {
    this.evaluate();
  }

  stop(): void {
    this.clearTimer();
    this.hideScreen();
    this.active = false;
  }

  isShown(): boolean {
    return this.shown;
  }

  refresh(): void {
    const element = this.options.getElement();
    if (!this.shown || !element) return;
    if (this.listening !== element) {
      // An image error does not bubble, so catch it on the way down.
      element.addEventListener('error', this.onImageError, true);
      this.listening = element;
    }
    const snapshot = this.options.getSnapshot();
    const logo = snapshot.channel?.logo;
    const source = liveSource(snapshot.channel);
    const shown = [snapshot.nowPlaying, snapshot.upcoming].filter((p): p is Programme => !!p);
    ProgramTranslation.show(this, shown.map(text => ({ source, text })));
    morph(element, radioScreenHtml(snapshot, { logoFailed: !!logo && logo === this.failedLogo }));
    this.scheduleRepaint(snapshot.nowPlaying);
  }

  // At the end of the programme, so the next one shows at once; else on a slow tick.
  private scheduleRepaint(current: Programme | null): void {
    if (this.repaintTimer !== null) clearTimeout(this.repaintTimer);
    const untilEnd = current ? current.stop.getTime() - Date.now() + 500 : Infinity;
    const delay = Math.min(CONFIG.PLAYER.RADIO_REFRESH_MS, Math.max(1000, untilEnd));
    this.repaintTimer = setTimeout(() => this.refresh(), delay);
  }

  private readonly onImageError = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof HTMLImageElement) || !target.classList.contains('radio-logo-img')) return;
    this.failedLogo = target.getAttribute('src');
    this.refresh();
  };

  private evaluate(): void {
    if (!this.active) return;
    const video = this.options.getVideo();
    if (!video) return;
    if (hasPicture(video)) {
      this.clearTimer();
      this.hideScreen();
      return;
    }
    if (this.shown || this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const current = this.options.getVideo();
      // A fresh element after a reload has loaded nothing yet; its own metadata decides.
      if (this.active && current && current.readyState >= 1 && !hasPicture(current)) this.showScreen('media');
    }, CONFIG.PLAYER.RADIO_GRACE_MS);
  }

  private showScreen(reason: RadioReason): void {
    this.shown = true;
    show(this.options.getElement());
    this.refresh();
    // A size that arrives with no event of its own still ends the screen.
    this.pollTimer = setInterval(() => this.evaluate(), CONFIG.PLAYER.RADIO_PICTURE_POLL_MS);
    log.info('Radio screen shown', 'event=player.radio.shown', `reason=${reason}`);
  }

  private hideScreen(): void {
    if (!this.shown) return;
    this.shown = false;
    if (this.repaintTimer !== null) clearTimeout(this.repaintTimer);
    if (this.pollTimer !== null) clearInterval(this.pollTimer);
    this.repaintTimer = null;
    this.pollTimer = null;
    ProgramTranslation.release(this);
    hide(this.options.getElement());
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }
}
