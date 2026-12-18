import { t } from '../i18n';
import { html, type Safe } from '../utils/dom';
import { formatTime, getProgress } from '../utils/time';
import type { PlayerOsdSnapshot } from './player-osd';
import { liveSource, programTitle, programView } from './program-translation';

export interface RadioScreenOptions {
  now?: number;
  logoFailed?: boolean;
  // The song the stream reports, already cleaned to plain text.
  song?: string;
}

// The TV font draws whole scripts (Latin, Greek, Cyrillic, Korean) but not
// symbols or flags, which would show as a blank box.
const INITIAL = /[0-9A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\uAC00-\uD7AF]/;

function initialOf(name: string): string {
  const letter = name.split('').find(char => INITIAL.test(char));
  return letter ? letter.toUpperCase() : '';
}

export function radioScreenHtml(snapshot: PlayerOsdSnapshot, options: RadioScreenOptions = {}): Safe {
  const channel = snapshot.channel;
  if (!channel) return html``;
  const now = options.now ?? Date.now();
  const current = snapshot.nowPlaying;
  const next = snapshot.upcoming;
  const source = liveSource(channel);
  const behind = (snapshot.dvr && !snapshot.dvr.atLiveEdge) || (snapshot.liveLag ?? 0) > 0;
  const logo = channel.logo && !options.logoFailed
    ? html`<img class="radio-logo-img" src="${channel.logo}" alt="">`
    : html`<span class="radio-logo-initial">${initialOf(channel.name)}</span>`;
  return html`
    <div class="radio-logo" data-key="radio-logo">${logo}</div>
    <div class="radio-name" data-key="radio-name">${channel.name}</div>
    ${options.song ? html`
      <div class="radio-song" data-key="radio-song">
        <div class="radio-now-label">${t('player.now')}</div>
        <div class="radio-song-title">${options.song}</div>
      </div>
    ` : ''}
    ${current ? html`
      <div class="radio-programme" data-key="radio-programme">
        <div class="radio-now-label">${t(behind ? 'player.timeshift' : 'player.now')}</div>
        <div class="radio-programme-title">${programTitle(programView(source, current))}</div>
        <div class="radio-programme-time">${formatTime(current.start)} - ${formatTime(current.stop)}</div>
        <div class="radio-progress"><div class="radio-progress-bar" style="width: ${Math.round(getProgress(current.start, current.stop, now) * 100)}%"></div></div>
      </div>
    ` : ''}
    ${current && next ? html`
      <div class="radio-next" data-key="radio-next"><span class="radio-next-label">${t('player.next')}</span> <span class="radio-next-title">${programTitle(programView(source, next))}</span></div>
    ` : ''}
  `;
}
