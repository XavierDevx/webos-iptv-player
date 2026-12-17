// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Channel, Programme } from '../types';
import { morph } from '../utils/morph';
import { formatTime } from '../utils/time';
import type { PlayerOsdSnapshot } from './player-osd';
import { radioScreenHtml } from './player-radio-view';

const NOW = Date.UTC(2026, 8, 15, 12, 30);

function channel(over: Partial<Channel> = {}): Channel {
  return {
    id: 'ch1', name: 'Alpha', logo: 'http://host/logo.png', group: 'Group 1', url: 'http://host/a',
    extras: null, playlistIds: [], catchup: '', catchupSource: '', catchupDays: 0, ...over,
  };
}

function programme(title: string, startHour: number, stopHour: number): Programme {
  return {
    start: new Date(Date.UTC(2026, 8, 15, startHour)), stop: new Date(Date.UTC(2026, 8, 15, stopHour)),
    title, description: '', category: '', icon: '',
  };
}

function snapshot(over: Partial<PlayerOsdSnapshot> = {}): PlayerOsdSnapshot {
  return { channel: channel(), nowPlaying: null, upcoming: null, ...over } as PlayerOsdSnapshot;
}

let root: HTMLElement;

function render(state: PlayerOsdSnapshot, options?: Parameters<typeof radioScreenHtml>[1]): void {
  morph(root, radioScreenHtml(state, { now: NOW, ...options }));
}

beforeEach(() => {
  root = document.createElement('div');
  document.body.replaceChildren(root);
});

describe('radioScreenHtml', () => {
  it('renders the logo, name, programme, time range, progress and next programme', () => {
    const now = programme('Program 1', 12, 14);
    render(snapshot({ nowPlaying: now, upcoming: programme('Program 2', 14, 15) }));

    expect(root.querySelector('.radio-logo-img')?.getAttribute('src')).toBe('http://host/logo.png');
    expect(root.querySelector('.radio-name')?.textContent).toBe('Alpha');
    expect(root.querySelector('.radio-now-label')?.textContent).toBe('NOW');
    expect(root.querySelector('.radio-programme-title')?.textContent).toBe('Program 1');
    expect(root.querySelector('.radio-programme-time')?.textContent)
      .toBe(`${formatTime(now.start)} - ${formatTime(now.stop)}`);
    expect(root.querySelector<HTMLElement>('.radio-progress-bar')?.style.width).toBe('25%');
    expect(root.querySelector('.radio-next')?.textContent).toContain('NEXT');
    expect(root.querySelector('.radio-next')?.textContent).toContain('Program 2');
  });

  it('labels a programme the viewer is behind on as timeshift', () => {
    render(snapshot({ nowPlaying: programme('Program 1', 12, 14), liveLag: 60_000 }));

    expect(root.querySelector('.radio-now-label')?.textContent).toBe('TIMESHIFT');
  });

  it('omits the programme blocks without a guide', () => {
    render(snapshot());

    expect(root.querySelector('.radio-name')?.textContent).toBe('Alpha');
    expect(root.querySelector('.radio-programme')).toBeNull();
    expect(root.querySelector('.radio-next')).toBeNull();
  });

  it('omits the next line when only the current programme is known', () => {
    render(snapshot({ nowPlaying: programme('Program 1', 12, 14) }));

    expect(root.querySelector('.radio-programme')).not.toBeNull();
    expect(root.querySelector('.radio-next')).toBeNull();
  });

  it('shows the first letter of the name when the channel has no logo', () => {
    render(snapshot({ channel: channel({ logo: '', name: 'beta radio' }) }));

    expect(root.querySelector('.radio-logo-img')).toBeNull();
    expect(root.querySelector('.radio-logo-initial')?.textContent).toBe('B');
  });

  it('skips symbols and flags when picking the initial', () => {
    render(snapshot({ channel: channel({ logo: '', name: '\u{1F1E7}\u{1F1F7} Radio Alpha' }) }));

    expect(root.querySelector('.radio-logo-initial')?.textContent).toBe('R');
  });

  it('shows the initial instead of a logo that failed to load', () => {
    render(snapshot(), { logoFailed: true });

    expect(root.querySelector('.radio-logo-img')).toBeNull();
    expect(root.querySelector('.radio-logo-initial')?.textContent).toBe('A');
  });

  it('interpolates markup in a name or title as text', () => {
    render(snapshot({
      channel: channel({ name: '<img src=x onerror=1>Alpha', logo: '' }),
      nowPlaying: programme('<b>Program 1</b>', 12, 14),
    }));

    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('b')).toBeNull();
    expect(root.querySelector('.radio-name')?.textContent).toBe('<img src=x onerror=1>Alpha');
    expect(root.querySelector('.radio-programme-title')?.textContent).toBe('<b>Program 1</b>');
  });

  it('renders nothing for a snapshot without a channel', () => {
    render(snapshot({ channel: null }));

    expect(root.querySelector('.radio-name')).toBeNull();
  });
});
