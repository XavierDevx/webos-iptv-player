// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel, Programme } from '../types';

const { translate, batch } = vi.hoisted(() => {
  const translate = vi.fn();
  return {
    translate,
    batch: vi.fn((items: unknown[], target: string, signal: AbortSignal) => Promise.all(items.map(item =>
      Promise.resolve(translate(item, target, signal)).then(text => ({ text }), (error: unknown) => ({ error }))))),
  };
});
vi.mock('../services/epg-translation', () => ({ EPG_TRANSLATION_FEATURE: 'epg-translation', translatePrograms: batch }));
vi.mock('../services/llm/llm-service', () => ({ LlmService: { isReady: () => true } }));
vi.mock('../services/parental-control', () => ({
  ParentalControlService: { protects: () => false },
  liveParentalRequest: (channel: Channel) => ({ target: channel.url, parents: [] }),
}));
vi.mock('./toast', () => ({ showToast: vi.fn() }));
vi.mock('../services/storage-service', () => ({
  StorageService: { getLlmConfig: () => ({ baseUrl: 'http://host/v1', model: 'm1' }) },
}));

import { PlayerRadio } from './player-radio';
import type { PlayerOsdSnapshot } from './player-osd';
import { ProgramTranslation, resetProgramTranslationForTests, TRANSLATION_DWELL_MS } from './program-translation';

const channel = { id: 'ch1', name: 'Alpha', logo: '', url: 'http://host/a', radio: true } as Channel;
const now: Programme = {
  start: new Date(Date.now() - 60_000), stop: new Date(Date.now() + 3_600_000),
  title: 'Program Alpha', description: 'An episode.', category: '', icon: '',
};

let element: HTMLElement;
let radio: PlayerRadio;

function title(): string | null | undefined {
  return element.querySelector('.radio-programme-title')?.textContent;
}

beforeEach(() => {
  vi.useFakeTimers();
  translate.mockReset();
  document.body.innerHTML = '<video></video><div id="radio-screen" class="hidden"></div>';
  element = document.querySelector('#radio-screen')!;
  radio = new PlayerRadio({
    getVideo: () => document.querySelector('video'),
    getElement: () => element,
    getSnapshot: () => ({ channel, nowPlaying: now, upcoming: null } as unknown as PlayerOsdSnapshot),
  });
});

afterEach(() => {
  radio.stop();
  resetProgramTranslationForTests();
  vi.useRealTimers();
});

describe('PlayerRadio programme translation', () => {
  it('shows the translated title once it arrives, and the original until then', async () => {
    translate.mockResolvedValue({ title: 'Programm Alpha', description: 'Eine Folge.' });
    radio.beginLoad(channel);
    expect(title()).toBe('Program Alpha');

    ProgramTranslation.toggle();
    expect(title()).toBe('Program Alpha');
    await vi.advanceTimersByTimeAsync(TRANSLATION_DWELL_MS);

    expect(translate).toHaveBeenCalledOnce();
    expect(title()).toContain('Programm Alpha');
  });

  it('lets go of the translation when the screen goes away', async () => {
    translate.mockResolvedValue({ title: 'Programm Alpha', description: 'Eine Folge.' });
    ProgramTranslation.toggle();
    radio.beginLoad(channel);

    radio.stop();
    await vi.advanceTimersByTimeAsync(TRANSLATION_DWELL_MS * 2);

    expect(translate).not.toHaveBeenCalled();
  });
});
