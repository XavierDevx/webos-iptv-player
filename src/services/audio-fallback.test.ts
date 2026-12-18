// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearCachedStreamMimes, flushCacheWrites } from './idb-cache';
import { AudioFallbackMemory } from './audio-fallback';

describe('AudioFallbackMemory', () => {
  beforeEach(async () => {
    await clearCachedStreamMimes();
  });

  it('starts a route once, then not while trying, worked, or failed', () => {
    const memory = new AudioFallbackMemory();
    expect(memory.state('http://host')).toBe('none');
    expect(memory.start('http://host')).toBe(true);
    expect(memory.state('http://host')).toBe('trying');
    expect(memory.start('http://host')).toBe(false);
    memory.worked('http://host');
    expect(memory.state('http://host')).toBe('worked');
    expect(memory.start('http://host')).toBe(false);

    expect(memory.start('http://host2')).toBe(true);
    memory.failed('http://host2');
    expect(memory.state('http://host2')).toBe('failed');
    expect(memory.start('http://host2')).toBe(false);
  });

  it('lets an abandoned attempt start again, but only from trying', () => {
    const memory = new AudioFallbackMemory();
    memory.start('http://host');
    memory.abandon('http://host');
    expect(memory.state('http://host')).toBe('none');

    memory.start('http://host');
    memory.worked('http://host');
    memory.abandon('http://host');
    expect(memory.state('http://host')).toBe('worked');
  });

  it('never starts an empty route key', () => {
    const memory = new AudioFallbackMemory();
    expect(memory.start('')).toBe(false);
    expect(memory.state('')).toBe('none');
  });

  it('remembers a worked route for a new instance after hydrate', async () => {
    const first = new AudioFallbackMemory();
    first.start('http://host');
    first.worked('http://host');
    await flushCacheWrites();

    const second = new AudioFallbackMemory();
    expect(second.state('http://host')).toBe('none');
    await second.hydrate();
    expect(second.state('http://host')).toBe('worked');
  });

  it('does not persist a failed route', async () => {
    const first = new AudioFallbackMemory();
    first.start('http://host');
    first.failed('http://host');
    await flushCacheWrites();

    const second = new AudioFallbackMemory();
    await second.hydrate();
    expect(second.state('http://host')).toBe('none');
  });

  it('forgets everything when the stream-type cache is cleared', async () => {
    const first = new AudioFallbackMemory();
    first.start('http://host');
    first.worked('http://host');
    await flushCacheWrites();
    await clearCachedStreamMimes();

    const second = new AudioFallbackMemory();
    await second.hydrate();
    expect(second.state('http://host')).toBe('none');
  });
});
