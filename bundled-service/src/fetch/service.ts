/**
 * Manifest fetch feature — webOS service integration. Registers
 * fetchManifest and fetchStreamTitle, which only the app itself may call;
 * the fetches live in manifest-fetch.ts and stream-title.ts.
 */

import { fetchManifest, type ManifestFetchRequest } from './manifest-fetch';
import { fetchStreamTitle, type StreamTitleRequest } from './stream-title';
import type { FetchOptions } from '../upstream';
import { appMethod, type AppMsg, type LunaRegistry } from '../luna-reply';
import { createLogger } from '../logger';

const log = createLogger('fetch');

export type LunaMsg = AppMsg<ManifestFetchRequest>;
type StreamTitleMsg = AppMsg<StreamTitleRequest>;

export function registerManifestFetchService(
  service: LunaRegistry<LunaMsg>,
  appId: string,
  fetchOptions: FetchOptions = {},
): void {
  appMethod(service, appId, 'fetchManifest', log, (payload, respond) => {
    fetchManifest(payload, (result) => {
      // No URL, header, or body in the log.
      if (result.returnValue) log.info('fetchManifest outcome=ok status=' + String(result.status));
      else log.info('fetchManifest outcome=failed reason=' + result.errorCode);
      respond(result);
    }, fetchOptions);
  });
  appMethod(service as LunaRegistry<StreamTitleMsg>, appId, 'fetchStreamTitle', log, (payload, respond) => {
    fetchStreamTitle(payload, (result) => {
      // No URL, header, or title in the log.
      if (result.returnValue) log.info('fetchStreamTitle outcome=ok');
      else log.info('fetchStreamTitle outcome=failed reason=' + result.errorCode);
      respond(result);
    }, fetchOptions);
  });
}
