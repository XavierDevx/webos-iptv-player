import { CONFIG } from '../config';
import type { Channel, Programme } from '../types';
import { hide, show } from '../utils/dom';
import {
  cleanSongTitle,
  fetchStreamTitleViaService,
  isDirectStreamUrl,
  type StreamTitleResult,
} from '../services/stream-title-service';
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
  // The stream to ask for a song title; null when there is none to ask.
  getTitleRequest?: () => { url: string; headers: Record<string, string> } | null;
}

type RadioReason = 'flag' | 'media' | 'mode';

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
  // The loaded channel is tagged radio: its screen stays when a picture shows.
  private tagged = false;
  // Session-only: the viewer asked to listen without the picture.
  private audioMode = false;
  private shown = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private repaintTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private listening: HTMLElement | null = null;
  // A logo that failed to load stays replaced by the initial across repaints.
  private failedLogo: string | null = null;
  private song = '';
  private titleTimer: ReturnType<typeof setTimeout> | null = null;
  private titleAbort: AbortController | null = null;
  private titleFailures = 0;
  private titleOutcome: string | null = null;

  constructor(private readonly options: PlayerRadioOptions) {
    ProgramTranslation.subscribe(() => this.refresh());
  }

  beginLoad(channel: Channel | null): void {
    this.clearTimer();
    this.active = channel !== null;
    this.tagged = channel?.radio === true;
    if (!channel) {
      this.hideScreen();
      return;
    }
    // A zap keeps the screen up, now for the new channel, until a picture shows.
    if (this.shown) {
      this.stopTitles();
      this.refresh();
      // The new channel may turn out to have a picture: ask only once it holds the screen.
      this.titleTimer = setTimeout(() => {
        this.titleTimer = null;
        if (this.shown) this.startTitles();
      }, CONFIG.PLAYER.RADIO_GRACE_MS);
    } else if (channel.radio) this.showScreen('flag');
    else if (this.audioMode) this.showScreen('mode');
  }

  audioModeOn(): boolean {
    return this.audioMode;
  }

  setAudioMode(on: boolean): void {
    this.audioMode = on;
    if (!this.active) return;
    if (on && !this.shown) {
      this.clearTimer();
      this.showScreen('mode');
    } else if (!on) this.evaluate();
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
    morph(element, radioScreenHtml(snapshot, { logoFailed: !!logo && logo === this.failedLogo, song: this.song }));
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
      if (!this.tagged && !this.audioMode) this.hideScreen();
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
    this.startTitles();
  }

  private startTitles(): void {
    const request = this.options.getTitleRequest?.() ?? null;
    if (!request || !isDirectStreamUrl(request.url)) return;
    this.pollTitle(request);
  }

  private pollTitle(request: { url: string; headers: Record<string, string> }): void {
    const controller = new AbortController();
    this.titleAbort = controller;
    const channelId = this.options.getSnapshot().channel?.id;
    fetchStreamTitleViaService(request.url, request.headers, {
      timeoutMs: CONFIG.PLAYER.MANIFEST_TIMEOUT,
      graceMs: CONFIG.PLAYER.MANIFEST_TIMEOUT,
      signal: controller.signal,
    }).then(result => {
      const snapshot = this.options.getSnapshot();
      if (controller.signal.aborted || !this.shown || snapshot.channel?.id !== channelId) return;
      this.titleReplied(result, snapshot.channel?.name ?? '', request);
    });
  }

  private titleReplied(
    result: StreamTitleResult,
    channelName: string,
    request: { url: string; headers: Record<string, string> },
  ): void {
    let outcome: string;
    if (result.ok) {
      this.titleFailures = 0;
      const title = cleanSongTitle(result.title, channelName);
      outcome = title ? 'ok' : 'none';
      this.setSong(title);
    } else {
      this.titleFailures += 1;
      outcome = `failed reason=${result.reason}`;
    }
    if (outcome !== this.titleOutcome) {
      this.titleOutcome = outcome;
      const [name, reason] = outcome.split(' ');
      log.info('Radio title', 'event=player.radio.title', `outcome=${name}`, ...(reason ? [reason] : []));
    }
    if (this.titleFailures >= CONFIG.PLAYER.RADIO_TITLE_MAX_FAILURES) {
      this.setSong('');
      return;
    }
    this.titleTimer = setTimeout(() => {
      this.titleTimer = null;
      this.pollTitle(request);
    }, CONFIG.PLAYER.RADIO_TITLE_POLL_MS);
  }

  private setSong(song: string): void {
    if (song === this.song) return;
    this.song = song;
    this.refresh();
  }

  private stopTitles(): void {
    if (this.titleTimer !== null) clearTimeout(this.titleTimer);
    this.titleTimer = null;
    this.titleAbort?.abort();
    this.titleAbort = null;
    this.titleFailures = 0;
    this.titleOutcome = null;
    this.song = '';
  }

  private hideScreen(): void {
    if (!this.shown) return;
    this.shown = false;
    if (this.repaintTimer !== null) clearTimeout(this.repaintTimer);
    if (this.pollTimer !== null) clearInterval(this.pollTimer);
    this.repaintTimer = null;
    this.pollTimer = null;
    this.stopTitles();
    ProgramTranslation.release(this);
    hide(this.options.getElement());
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }
}
