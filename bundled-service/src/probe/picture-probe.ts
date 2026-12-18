/**
 * THROWAWAY spike: read-only probe of settingsservice getSystemSettings over
 * the anonymous palmbus handle. Not a feature; revert after the measurement.
 */

import { appMethod, type AppMsg, type LunaRegistry } from '../luna-reply';
import { createLogger } from '../logger';
import type { LunaCall, LunaReply } from '../palmbus';

const log = createLogger('probe');

const URI = 'luna://com.webos.settingsservice/getSystemSettings';
const TIMEOUT_MS = 4000;

interface Query {
  label: string;
  parameters: Record<string, unknown>;
}

const APP_ID = 'com.lennylxx.iptv';

const QUERIES: Query[] = [
  { label: 'picture', parameters: { category: 'picture' } },
  { label: 'picture+keys', parameters: { category: 'picture', keys: ['pictureMode', 'brightness', 'contrast', 'sharpness', 'superResolution', 'noiseReduction', 'mpegNoiseReduction', 'truMotionMode'] } },
  { label: 'picture+appid', parameters: { category: 'picture', app_id: APP_ID } },
  { label: 'aspectRatio+appid', parameters: { category: 'aspectRatio', app_id: APP_ID, keys: ['arcPerApp'] } },
  { label: 'aspectRatio', parameters: { category: 'aspectRatio' } },
  { label: 'option', parameters: { category: 'option' } },
  { label: 'general', parameters: { category: 'general' } },
];

function summarize(reply: LunaReply): Record<string, unknown> {
  const out: Record<string, unknown> = { returnValue: reply.returnValue };
  if (reply.errorCode !== undefined) out.errorCode = reply.errorCode;
  if (typeof reply.errorText === 'string') out.errorText = reply.errorText.slice(0, 120);
  const settings = reply.settings;
  if (settings && typeof settings === 'object') {
    const keys: string[] = [];
    for (const key in settings as Record<string, unknown>) {
      const value = (settings as Record<string, unknown>)[key];
      const text = typeof value === 'object' ? 'obj' : String(value);
      keys.push(key + '=' + text.slice(0, 24));
      if (keys.length >= 60) break;
    }
    out.settings = keys;
  }
  return out;
}

export function registerPictureProbe(service: LunaRegistry<AppMsg<object>>, appId: string, call: LunaCall | null): void {
  appMethod(service, appId, 'probePicture', log, (_payload, respond) => {
    if (!call) {
      respond({ returnValue: false, errorText: 'no_bus' });
      return;
    }
    const results: Record<string, unknown> = {};
    let index = 0;
    const next = (): void => {
      if (index >= QUERIES.length) {
        log.info('probePicture done', JSON.stringify(results));
        respond({ returnValue: true, results: results });
        return;
      }
      const query = QUERIES[index++];
      let settled = false;
      let cancel: (() => void) | null = null;
      const done = (summary: Record<string, unknown>): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        results[query.label] = summary;
        next();
      };
      const timer = setTimeout(() => {
        if (cancel) cancel();
        done({ timeout: true });
      }, TIMEOUT_MS);
      cancel = call(URI, query.parameters, reply => done(summarize(reply)));
    };
    next();
  });
}
