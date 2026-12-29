import { describe, expect, it } from 'vitest';
import { DEFAULT_PORTFOLIO } from '../config/defaults';
import {
  buildSyncUrl,
  decodeSyncToken,
  encodeSyncToken,
  extractSyncToken,
} from './configSync';

describe('Cross-Device Config Sync Token & URL Service', () => {
  it('round-trips portfolio config and backtest range through compressed sync token and hash URL', async () => {
    const customConfig = structuredClone(DEFAULT_PORTFOLIO);
    customConfig.sharedCash = 358000;
    customConfig.stocks[0].tShares = 500;
    customConfig.stocks[0].tAvgCost = 54.31;
    customConfig.stocks[0].tier = 1;
    customConfig.stocks[0].lockedHigh = 56.57;

    const token = await encodeSyncToken(customConfig, {
      startDate: '2025-07-24',
      endDate: null,
    });
    expect(token.startsWith('S6SYNC1:') || token.startsWith('S6SYNC0:')).toBe(true);
    // Compact token stays well within easy-to-scan QR capacity
    expect(token.length).toBeLessThan(650);

    const url = buildSyncUrl(token, 'https://sung1011.github.io/stock-board/');
    expect(url).toContain('#sync=');
    expect(extractSyncToken(url)).toBe(token);

    const decodedFromToken = await decodeSyncToken(token);
    expect(decodedFromToken.config.sharedCash).toBe(358000);
    expect(decodedFromToken.config.stocks[0].tShares).toBe(500);
    expect(decodedFromToken.config.stocks[0].tAvgCost).toBe(54.31);
    expect(decodedFromToken.config.stocks[0].lockedHigh).toBe(56.57);
    expect(decodedFromToken.backtestRange).toEqual({ startDate: '2025-07-24', endDate: null });

    const decodedFromUrl = await decodeSyncToken(url);
    expect(decodedFromUrl.config).toEqual(decodedFromToken.config);

    // Backward compatibility: legacy S5SYNC1:/S5SYNC0: tokens must still decode cleanly
    const legacyToken = token.replace(/^S6SYNC/, 'S5SYNC');
    const decodedLegacy = await decodeSyncToken(legacyToken);
    expect(decodedLegacy.config).toEqual(decodedFromToken.config);
  });

  it('rejects malformed sync tokens safely', async () => {
    await expect(decodeSyncToken('not-a-valid-token')).rejects.toThrow(/无法识别/);
  });
});
