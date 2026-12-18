import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));

describe('launch splash', () => {
  it('ships assets/splash.png as a 1920x1080 PNG', () => {
    const png = read('assets/splash.png');
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.readUInt32BE(16)).toBe(1920);
    expect(png.readUInt32BE(20)).toBe(1080);
  });

  it('declares splashBackground in appinfo.json', () => {
    const appinfo = JSON.parse(read('appinfo.json').toString('utf8'));
    expect(appinfo.splashBackground).toBe('splash.png');
    expect(appinfo.icon).toBe('icon.png');
    expect(appinfo.largeIcon).toBe('largeIcon.png');
    expect(appinfo.iconColor).toBe('#241e52');
  });

  it('copies the splash into dist in the build', () => {
    expect(read('esbuild.config.mjs').toString('utf8'))
      .toContain("cpSync('assets/splash.png', 'dist/splash.png')");
  });
});
