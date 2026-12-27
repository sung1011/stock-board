import { describe, expect, it } from 'vitest';
import { APP_RELEASES, LATEST_RELEASE, hasUnseenRelease, isReleaseNew } from './releases';

describe('app releases notification helpers', () => {
  it('defines non-empty concise one-sentence summaries ordered newest first', () => {
    expect(APP_RELEASES.length).toBeGreaterThanOrEqual(3);
    expect(LATEST_RELEASE).toBe(APP_RELEASES[0]);
    for (const rel of APP_RELEASES) {
      expect(rel.version).toMatch(/^v\d+\.\d+/);
      expect(rel.summary.trim().length).toBeGreaterThan(8);
      expect(rel.summary.trim().length).toBeLessThanOrEqual(80);
    }
  });

  it('detects unseen updates accurately before and after reading', () => {
    expect(hasUnseenRelease(null)).toBe(true);
    expect(hasUnseenRelease('v1.5')).toBe(true);
    expect(hasUnseenRelease(LATEST_RELEASE.version)).toBe(false);
  });

  it('flags only releases newer than the previously seen version as new', () => {
    expect(isReleaseNew(LATEST_RELEASE.version, null)).toBe(true);
    expect(isReleaseNew(APP_RELEASES[1].version, null)).toBe(false);

    expect(isReleaseNew(APP_RELEASES[0].version, APP_RELEASES[2].version)).toBe(true);
    expect(isReleaseNew(APP_RELEASES[1].version, APP_RELEASES[2].version)).toBe(true);
    expect(isReleaseNew(APP_RELEASES[2].version, APP_RELEASES[2].version)).toBe(false);
  });
});
