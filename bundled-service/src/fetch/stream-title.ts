/**
 * The song a direct radio is playing, read from the stream's ICY metadata
 * for the app's radio screen: the page cannot read it (the media element
 * hides it and a fetch of the stream is blocked by CORS). Stateless: one
 * short request that stops at the first title and never outlives its reply.
 */

import * as http from 'http';
import * as net from 'net';
import * as nodeUrl from 'url';
import { sanitizeHeaders, manifestFetchFailure, type ManifestFetchFailure } from './manifest-fetch';
import {
  httpUrl,
  isLoopbackUrl,
  isRedirect,
  nextHop,
  refuseLoopbackLookup,
  requestHeaders,
  transport,
  upstreamOptions,
  type FetchOptions,
} from '../upstream';

export type { FetchOptions };

export const STREAM_TITLE_MAX_BYTES = 40 * 1024;
export const STREAM_TITLE_TIMEOUT_MS = 5000;
export const STREAM_TITLE_MAX_TIMEOUT_MS = 10000;

// A block's length byte counts 16-byte units; an empty block is retried once.
const BLOCK_UNIT = 16;
const MAX_BLOCKS = 2;
// A raw reply's status line and headers; anything longer is not an ICY stream.
const MAX_HEAD_BYTES = 8 * 1024;

export interface StreamTitleRequest {
  url?: unknown;
  headers?: unknown;
  timeoutMs?: unknown;
}

/** errorCode: bad_url, timeout, network, too_many_redirects, no_icy, or http_NNN. */
export type StreamTitleResult = { returnValue: true; title: string } | ManifestFetchFailure;

/** The text of `StreamTitle='...';`: UTF-8, or Latin-1 when the bytes are not UTF-8; '' when absent. */
export function parseStreamTitle(block: Buffer): string {
  let text = block.toString('utf8');
  if (text.indexOf('\ufffd') >= 0) text = block.toString('binary');
  const key = "StreamTitle='";
  const start = text.indexOf(key);
  if (start < 0) return '';
  const rest = text.slice(start + key.length);
  let end = rest.indexOf("';");
  if (end < 0) end = rest.lastIndexOf("'");
  return (end < 0 ? rest.replace(/\0+$/, '') : rest.slice(0, end)).trim();
}

function metaInterval(header: unknown): number {
  const value = typeof header === 'string' ? header.trim() : '';
  if (!/^\d{1,9}$/.test(value)) return 0;
  const interval = Number(value);
  return interval > 0 && interval < STREAM_TITLE_MAX_BYTES ? interval : 0;
}

function boundedTimeout(value: unknown): number {
  if (typeof value !== 'number' || !isFinite(value) || value < 1) return STREAM_TITLE_TIMEOUT_MS;
  return Math.min(Math.floor(value), STREAM_TITLE_MAX_TIMEOUT_MS);
}

/**
 * Open one http(s) stream asking for ICY metadata and report the first
 * non-empty title. Redirects are followed; `done` runs exactly once.
 */
export function fetchStreamTitle(
  input: StreamTitleRequest,
  done: (result: StreamTitleResult) => void,
  fetchOptions: FetchOptions = {},
): void {
  const first = httpUrl(input.url);
  if (!first) {
    done(manifestFetchFailure('bad_url', 'Only http and https URLs are allowed'));
    return;
  }
  const timeoutMs = boundedTimeout(input.timeoutMs);
  let finished = false;
  let active: { abort(): void } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const finish = (result: StreamTitleResult): void => {
    if (finished) return;
    finished = true;
    if (timer) clearTimeout(timer);
    const req = active;
    active = null;
    if (req) req.abort();
    done(result);
  };
  timer = setTimeout(() => {
    finish(manifestFetchFailure('timeout', 'Request timed out'));
  }, timeoutMs);

  const read = (res: NodeJS.EventEmitter, interval: number, status: number, first?: Buffer): void => {
    let total = 0;
    // Position inside the current audio run (0..interval), then the length byte, then the block.
    let audioLeft = interval;
    let blockLeft = -1;
    let block: Buffer[] = [];
    let blocks = 0;
    res.on('data', (chunk: Buffer) => {
      if (finished) return;
      total += chunk.length;
      let offset = 0;
      while (offset < chunk.length && !finished) {
        if (audioLeft > 0) {
          const take = Math.min(audioLeft, chunk.length - offset);
          audioLeft -= take;
          offset += take;
        } else if (blockLeft < 0) {
          blockLeft = chunk[offset] * BLOCK_UNIT;
          offset += 1;
          block = [];
          if (blockLeft === 0) blockEnded();
        } else {
          const take = Math.min(blockLeft, chunk.length - offset);
          block.push(chunk.slice(offset, offset + take));
          blockLeft -= take;
          offset += take;
          if (blockLeft === 0) blockEnded();
        }
      }
      if (!finished && total >= STREAM_TITLE_MAX_BYTES) {
        finish(manifestFetchFailure('no_icy', 'No title within the read limit', status));
      }
    });
    const blockEnded = (): void => {
      const title = parseStreamTitle(Buffer.concat(block));
      blocks += 1;
      if (title) {
        finish({ returnValue: true, title: title });
      } else if (blocks >= MAX_BLOCKS) {
        finish({ returnValue: true, title: '' });
      } else {
        audioLeft = interval;
        blockLeft = -1;
      }
    };
    res.on('aborted', () => {
      finish(manifestFetchFailure('network', 'Response aborted', status));
    });
    res.on('end', () => {
      finish(manifestFetchFailure('network', 'Stream ended before a title', status));
    });
    if (first && first.length) res.emit('data', first);
  };

  // Shoutcast v1 answers "ICY 200 OK", which Node's HTTP parser rejects, so
  // such a stream is read over a plain socket: the status line and headers,
  // then the same audio and metadata bytes.
  const rawHop = (url: nodeUrl.Url, carried: Record<string, string>, auth: string): void => {
    const headers = requestHeaders('http:', carried);
    headers['accept-encoding'] = 'identity';
    headers['icy-metadata'] = '1';
    headers['host'] = (url.hostname || '') + (url.port ? ':' + url.port : '');
    if (auth) headers['authorization'] = 'Basic ' + new Buffer(auth).toString('base64');
    let text = 'GET ' + (url.path || '/') + ' HTTP/1.0\r\n';
    Object.keys(headers).forEach((name) => { text += name + ': ' + headers[name] + '\r\n'; });
    const socket = net.connect(url.port ? Number(url.port) : 80, url.hostname || '');
    active = { abort: () => { socket.destroy(); } };
    let head = new Buffer(0);
    socket.on('error', (e: Error) => { finish(manifestFetchFailure('network', e.message)); });
    socket.on('close', () => { finish(manifestFetchFailure('network', 'Connection closed')); });
    socket.on('connect', () => { socket.write(text + '\r\n'); });
    const onHead = (chunk: Buffer): void => {
      if (finished) return;
      head = Buffer.concat([head, chunk]);
      const end = head.toString('binary').indexOf('\r\n\r\n');
      if (end < 0) {
        if (head.length > MAX_HEAD_BYTES) finish(manifestFetchFailure('network', 'Reply head too large'));
        return;
      }
      socket.removeListener('data', onHead);
      const lines = head.toString('binary', 0, end).split('\r\n');
      const match = /^(?:HTTP\/\d\.\d|ICY) (\d{3})/.exec(lines[0]);
      if (!match) {
        finish(manifestFetchFailure('network', 'Not an HTTP or ICY reply'));
        return;
      }
      const status = Number(match[1]);
      if (status < 200 || status >= 300) {
        finish(manifestFetchFailure('http_' + match[1], 'HTTP ' + match[1], status));
        return;
      }
      let metaint: unknown;
      for (let i = 1; i < lines.length; i++) {
        const colon = lines[i].indexOf(':');
        if (colon > 0 && lines[i].slice(0, colon).toLowerCase() === 'icy-metaint') metaint = lines[i].slice(colon + 1);
      }
      const interval = metaInterval(metaint);
      if (!interval) {
        finish(manifestFetchFailure('no_icy', 'The stream sends no ICY metadata', status));
        return;
      }
      read(socket, interval, status, head.slice(end + 4));
    };
    socket.on('data', onHead);
  };

  const hop = (url: nodeUrl.Url, redirects: number, carried: Record<string, string>, auth: string): void => {
    const refuse = (): void => {
      finish(manifestFetchFailure('loopback', 'The address is this device'));
    };
    if (!fetchOptions.allowLoopback && isLoopbackUrl(url)) {
      refuse();
      return;
    }
    const outgoing = requestHeaders(url.protocol || '', carried);
    outgoing['accept-encoding'] = 'identity';
    outgoing['icy-metadata'] = '1';
    const options = upstreamOptions(url, 'GET', outgoing, auth, false);
    let req: http.ClientRequest;
    try {
      req = transport(url).request(options);
    } catch (e) {
      finish(manifestFetchFailure('bad_url', e instanceof Error ? e.message : String(e)));
      return;
    }
    active = req;
    if (!fetchOptions.allowLoopback) refuseLoopbackLookup(req, refuse);
    req.on('error', (e: Error) => {
      if (active !== req) return;
      if (url.protocol === 'http:' && /parse error/i.test(e.message)) {
        rawHop(url, carried, auth);
        return;
      }
      finish(manifestFetchFailure('network', e.message));
    });
    req.on('response', (res: http.IncomingMessage) => {
      if (finished || active !== req) {
        res.resume();
        return;
      }
      const status = res.statusCode || 0;
      const location = res.headers.location;
      if (isRedirect(status, location)) {
        res.resume();
        active = null;
        const next = nextHop(url, location, redirects, carried, auth);
        if (next === 'too_many_redirects') {
          finish(manifestFetchFailure('too_many_redirects', 'Too many redirects', status));
        } else if (next === 'bad_url') {
          finish(manifestFetchFailure('bad_url', 'Redirect left http and https', status));
        } else {
          hop(next.url, redirects + 1, next.carried, next.auth);
        }
        return;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        finish(manifestFetchFailure('http_' + String(status), 'HTTP ' + String(status), status));
        return;
      }
      const interval = metaInterval(res.headers['icy-metaint']);
      if (!interval) {
        finish(manifestFetchFailure('no_icy', 'The stream sends no ICY metadata', status));
        return;
      }
      read(res, interval, status);
    });
    req.end();
  };

  hop(first, 0, sanitizeHeaders(input.headers), first.auth || '');
}
