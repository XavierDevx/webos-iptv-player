import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as http from 'http';
import * as net from 'net';
import type { AddressInfo } from 'net';
import {
  STREAM_TITLE_MAX_BYTES,
  fetchStreamTitle,
  parseStreamTitle,
  type FetchOptions,
  type StreamTitleRequest,
  type StreamTitleResult,
} from './stream-title';
import { registerManifestFetchService, type LunaMsg } from './service';

const APP = 'com.lennylxx.iptv';

function block(text: string): Buffer {
  const body = Buffer.from(text, 'utf8');
  const units = Math.ceil(body.length / 16);
  const out = Buffer.alloc(1 + units * 16);
  out[0] = units;
  body.copy(out, 1);
  return out;
}

function title(text: string): Buffer {
  return block("StreamTitle='" + text + "';StreamUrl='';");
}

function audio(length: number): Buffer {
  return Buffer.alloc(length, 0);
}

type Seen = { url: string; headers: http.IncomingHttpHeaders };

let server: http.Server;
let base = '';
const seen: Seen[] = [];
let foreverClosed = false;

function listen(handler: http.RequestListener): Promise<http.Server> {
  return new Promise((resolve) => {
    const s = http.createServer(handler);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}

function icy(res: http.ServerResponse, metaint: string | null, chunks: Buffer[], bytewise = false): void {
  const headers: Record<string, string> = { 'Content-Type': 'audio/mpeg' };
  if (metaint !== null) headers['icy-metaint'] = metaint;
  res.writeHead(200, headers);
  const body = Buffer.concat(chunks);
  if (!bytewise) {
    res.end(body);
    return;
  }
  let i = 0;
  const next = (): void => {
    if (i >= body.length) {
      res.end();
      return;
    }
    res.write(body.slice(i, i + 1));
    i++;
    setImmediate(next);
  };
  next();
}

function result(
  request: StreamTitleRequest,
  options: FetchOptions = { allowLoopback: true },
): Promise<StreamTitleResult> {
  return new Promise(resolve => fetchStreamTitle(request, resolve, options));
}

beforeAll(async () => {
  server = await listen((req, res) => {
    seen.push({ url: req.url || '', headers: req.headers });
    const path = req.url || '';
    if (path === '/a') {
      icy(res, '16', [audio(16), title('Artist 1 - Track 1'), audio(16)]);
    } else if (path === '/bytewise') {
      icy(res, '16', [audio(16), title('Artist 1 - Track 1')], true);
    } else if (path === '/empty-then-title') {
      icy(res, '16', [audio(16), block(''), audio(16), title('Artist 2 - Track 2')]);
    } else if (path === '/two-empty') {
      icy(res, '16', [audio(16), block(''), audio(16), block(''), audio(16)]);
    } else if (path === '/latin1') {
      icy(res, '16', [audio(16), block("StreamTitle='Caf\xe9';")]);
    } else if (path === '/quote') {
      icy(res, '16', [audio(16), title("Don't Stop")]);
    } else if (path === '/no-icy') {
      icy(res, null, [audio(64)]);
    } else if (path === '/zero') {
      icy(res, '0', [audio(64)]);
    } else if (path === '/word') {
      icy(res, 'abc', [audio(64)]);
    } else if (path === '/huge') {
      icy(res, '99999999', [audio(64)]);
    } else if (path === '/forever') {
      res.writeHead(200, { 'icy-metaint': '30000' });
      res.on('close', () => { foreverClosed = true; });
      const pump = (): void => {
        if (foreverClosed) return;
        res.write(audio(8192));
        setTimeout(pump, 1);
      };
      pump();
    } else if (path === '/hang') {
      // never answers
    } else if (path === '/missing') {
      res.writeHead(404);
      res.end();
    } else if (path === '/redirect') {
      res.writeHead(302, { Location: '/a' });
      res.end();
    } else {
      res.writeHead(500);
      res.end();
    }
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>(resolve => {
  server.close(() => resolve());
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
}));

describe('parseStreamTitle', () => {
  it('reads the title from a padded block', () => {
    expect(parseStreamTitle(title('Artist 1 - Track 1').slice(1))).toBe('Artist 1 - Track 1');
  });

  it('keeps an apostrophe inside the title', () => {
    expect(parseStreamTitle(title("Don't Stop").slice(1))).toBe("Don't Stop");
  });

  it('returns an empty string when the key is absent or the block is empty', () => {
    expect(parseStreamTitle(block("StreamUrl='http://host/a';").slice(1))).toBe('');
    expect(parseStreamTitle(Buffer.alloc(0))).toBe('');
  });

  it('decodes invalid UTF-8 as Latin-1', () => {
    expect(parseStreamTitle(Buffer.from("StreamTitle='Caf\xe9';", 'binary'))).toBe('Café');
  });
});

describe('fetchStreamTitle', () => {
  it('returns the title and asks for metadata without compression', async () => {
    seen.length = 0;
    expect(await result({ url: `${base}/a` })).toEqual({ returnValue: true, title: 'Artist 1 - Track 1' });
    expect(seen[0].headers['icy-metadata']).toBe('1');
    expect(seen[0].headers['accept-encoding']).toBe('identity');
  });

  it('reads a block that arrives one byte at a time', async () => {
    expect(await result({ url: `${base}/bytewise` })).toEqual({ returnValue: true, title: 'Artist 1 - Track 1' });
  });

  it('skips one empty block and reads the next', async () => {
    expect(await result({ url: `${base}/empty-then-title` })).toEqual({ returnValue: true, title: 'Artist 2 - Track 2' });
  });

  it('gives an empty title after two empty blocks', async () => {
    expect(await result({ url: `${base}/two-empty` })).toEqual({ returnValue: true, title: '' });
  });

  it('decodes Latin-1 titles and keeps apostrophes', async () => {
    expect(await result({ url: `${base}/latin1` })).toEqual({ returnValue: true, title: 'Café' });
    expect(await result({ url: `${base}/quote` })).toEqual({ returnValue: true, title: "Don't Stop" });
  });

  it('fails with no_icy when the stream offers no usable icy-metaint', async () => {
    for (const path of ['/no-icy', '/zero', '/word', '/huge']) {
      expect(await result({ url: `${base}${path}` })).toMatchObject({ returnValue: false, errorCode: 'no_icy' });
    }
  });

  it('aborts a stream that never reaches a title within the byte cap', async () => {
    foreverClosed = false;
    expect(STREAM_TITLE_MAX_BYTES).toBeLessThan(60000);
    expect(await result({ url: `${base}/forever` })).toMatchObject({ returnValue: false, errorCode: 'no_icy' });
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(foreverClosed).toBe(true);
  });

  it('times out on a server that never answers', async () => {
    expect(await result({ url: `${base}/hang`, timeoutMs: 100 })).toMatchObject({ returnValue: false, errorCode: 'timeout' });
  });

  it('reports HTTP errors and bad URLs, and follows redirects', async () => {
    expect(await result({ url: `${base}/missing` })).toMatchObject({ returnValue: false, errorCode: 'http_404' });
    expect(await result({ url: 'ftp://host/a' })).toMatchObject({ returnValue: false, errorCode: 'bad_url' });
    expect(await result({ url: `${base}/redirect` })).toEqual({ returnValue: true, title: 'Artist 1 - Track 1' });
  });

  it('refuses a loopback address or a name that resolves to one, without connecting', async () => {
    seen.length = 0;
    const port = new URL(base).port;
    for (const url of [`${base}/a`, `http://localhost:${port}/a`, `http://[::1]:${port}/a`]) {
      expect(await result({ url }, {})).toMatchObject({ returnValue: false, errorCode: 'loopback' });
    }
    expect(seen.length).toBe(0);
  });

  it('forwards channel headers but not routing headers', async () => {
    seen.length = 0;
    await result({ url: `${base}/a`, headers: { Referer: 'http://host/', Host: 'evil.example' } });
    expect(seen[0].headers.referer).toBe('http://host/');
    expect(seen[0].headers.host).toBe(base.replace('http://', ''));
  });
});

describe('fetchStreamTitle Luna registration', () => {
  function call(msg: Partial<LunaMsg>): Promise<Record<string, unknown>> {
    const handlers: Record<string, (msg: LunaMsg) => void> = {};
    registerManifestFetchService({ register: (name, h) => { handlers[name] = h; } }, APP, { allowLoopback: true });
    return new Promise((resolve) => {
      handlers.fetchStreamTitle({ ...msg, respond: r => resolve(r as Record<string, unknown>) } as LunaMsg);
    });
  }

  it('answers the app', async () => {
    expect(await call({ sender: APP, payload: { url: `${base}/a` } }))
      .toMatchObject({ returnValue: true, title: 'Artist 1 - Track 1' });
  });

  it('denies every other caller without fetching', async () => {
    seen.length = 0;
    for (const sender of ['com.example.other', `${APP}x`, '', undefined]) {
      expect(await call({ sender, payload: { url: `${base}/a` } }))
        .toMatchObject({ returnValue: false, errorCode: 'denied' });
    }
    expect(seen.length).toBe(0);
  });
});

describe('fetchStreamTitle against a Shoutcast v1 "ICY 200 OK" stream', () => {
  const body = Buffer.concat([audio(16), title('Artist 1 - Track 1')]);
  let raw: net.Server;
  let port = 0;
  let requests: string[] = [];
  let handle: (socket: net.Socket) => void = () => {};

  beforeAll(async () => {
    raw = net.createServer(socket => {
      socket.once('data', chunk => {
        requests.push(chunk.toString('binary'));
        handle(socket);
      });
    });
    await new Promise<void>(resolve => raw.listen(0, '127.0.0.1', resolve));
    port = (raw.address() as AddressInfo).port;
  });

  afterAll(() => new Promise<void>(resolve => { raw.close(() => resolve()); }));

  it('reads the title and asks for metadata', async () => {
    requests = [];
    handle = socket => {
      socket.write('ICY 200 OK\r\nicy-name:Station 1\r\nicy-metaint:16\r\n\r\n');
      socket.write(body);
    };
    const reply = await result({ url: `http://127.0.0.1:${port}/live;`, headers: { Referer: 'http://host/' } });

    expect(reply).toEqual({ returnValue: true, title: 'Artist 1 - Track 1' });
    expect(requests[0]).toMatch(/^GET \/live; HTTP\/1\.[01]\r\n/);
    expect(requests[0].toLowerCase()).toContain('icy-metadata: 1');
    expect(requests[0].toLowerCase()).toContain(`host: 127.0.0.1:${port}`);
    expect(requests[0].toLowerCase()).toContain('referer: http://host/');
  });

  it('reads a title that arrives one byte at a time after the headers', async () => {
    handle = socket => {
      socket.write('ICY 200 OK\r\nicy-metaint:16\r\n\r\n');
      let i = 0;
      const next = (): void => {
        if (i >= body.length) return;
        socket.write(body.slice(i, i + 1));
        i++;
        setImmediate(next);
      };
      next();
    };
    expect(await result({ url: `http://127.0.0.1:${port}/` })).toEqual({ returnValue: true, title: 'Artist 1 - Track 1' });
  });

  it('fails with no_icy without icy-metaint, and with network when the server hangs up', async () => {
    handle = socket => { socket.write('ICY 200 OK\r\nicy-name:Station 1\r\n\r\n'); socket.write(audio(64)); };
    expect(await result({ url: `http://127.0.0.1:${port}/` })).toMatchObject({ returnValue: false, errorCode: 'no_icy' });
    handle = socket => { socket.end(); };
    expect(await result({ url: `http://127.0.0.1:${port}/` })).toMatchObject({ returnValue: false, errorCode: 'network' });
  });

  it('reports an HTTP error status from the raw reply', async () => {
    handle = socket => { socket.write('ICY 404 Not Found\r\n\r\n'); socket.end(); };
    expect(await result({ url: `http://127.0.0.1:${port}/` })).toMatchObject({ returnValue: false, errorCode: 'http_404' });
  });
});

