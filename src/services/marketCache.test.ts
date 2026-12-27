import { describe, expect, it } from 'vitest';
import type { LiveQuote, StockMarketBundle } from '../types/stock';
import {
  CACHE_SCHEMA_VERSION,
  evaluateBundleCacheFreshness,
  type CachedBundleRecord,
} from './marketCache';

function makeQuote(tradeDate: string, price: number, prevClose: number): LiveQuote {
  return {
    code: '601318',
    market: 'sh',
    symbol: 'sh601318',
    name: '中国平安',
    price,
    prevClose,
    open: prevClose,
    high: Math.max(price, prevClose),
    low: Math.min(price, prevClose),
    volume: 100000,
    amountWan: 50000,
    change: price - prevClose,
    changePct: ((price - prevClose) / prevClose) * 100,
    turnoverRate: 0.4,
    peTtm: 10,
    pb: 0.95,
    dyTtm: 4.97,
    totalCapYi: 9000,
    floatCapYi: 5000,
    limitUp: prevClose * 1.1,
    limitDown: prevClose * 0.9,
    volRatio: 1,
    high52w: 60,
    low52w: 40,
    timestamp: `${tradeDate} 14:30:00`,
    tradeDate,
  };
}

function makeCachedBundle(lastDate: string, prevRawClose = 54.3, lastDiv = 0, cachedAt = Date.now()): CachedBundleRecord {
  const quote = makeQuote(lastDate, 54.93, prevRawClose - lastDiv);
  const bundle: StockMarketBundle = {
    code: '601318',
    market: 'sh',
    symbol: 'sh601318',
    name: '中国平安',
    quote,
    dailyBars: [
      {
        time: '2026-12-24',
        open: prevRawClose,
        high: prevRawClose,
        low: prevRawClose,
        close: prevRawClose,
        volume: 100000,
        rawOpen: prevRawClose,
        rawHigh: prevRawClose,
        rawLow: prevRawClose,
        rawClose: prevRawClose,
        div: 0,
      },
      {
        time: lastDate,
        open: 54.38,
        high: 55.28,
        low: 54.36,
        close: 54.93,
        volume: 446000,
        rawOpen: 54.38,
        rawHigh: 55.28,
        rawLow: 54.36,
        rawClose: 54.93,
        div: lastDiv,
      },
    ],
    weeklyBars: [{ time: lastDate, open: 54.0, high: 55.5, low: 53.8, close: 54.93, volume: 2000000 }],
    monthlyBars: [{ time: lastDate, open: 55.7, high: 56.4, low: 52.9, close: 54.93, volume: 9000000 }],
    dividends: [],
    valuations: [],
    bondYields: [],
    fetchedAt: cachedAt,
  };

  return {
    schemaVersion: CACHE_SCHEMA_VERSION,
    cachedAt,
    bundle,
  };
}

describe('marketCache SWR freshness policy', () => {
  it('returns fresh_merge_quote on same trading day or weekend reopen without full history refetch', () => {
    const now = Date.UTC(2026, 11, 27, 4, 0, 0); // Sunday
    const cached = makeCachedBundle('2026-12-25', 54.3, 0, now - 36 * 3600 * 1000); // Cached Friday evening
    const live = makeQuote('2026-12-25', 54.93, 54.3);

    expect(evaluateBundleCacheFreshness(cached, live, now, false)).toBe('fresh_merge_quote');

    // Same trading day intraday reopen (2 hours later)
    const intradayNow = cached.cachedAt + 2 * 3600 * 1000;
    const intradayLive = makeQuote('2026-12-25', 55.1, 54.3);
    expect(evaluateBundleCacheFreshness(cached, intradayLive, intradayNow, true)).toBe('fresh_merge_quote');
  });

  it('triggers stale_revalidate when crossing into a new trading day', () => {
    const now = Date.UTC(2026, 11, 28, 2, 0, 0); // Monday
    const cached = makeCachedBundle('2026-12-25', 54.3, 0, now - 48 * 3600 * 1000);
    const mondayLive = makeQuote('2026-12-28', 55.2, 54.93);

    expect(evaluateBundleCacheFreshness(cached, mondayLive, now, true)).toBe('stale_revalidate');
  });

  it('triggers stale_revalidate if an unseen ex-dividend shifts live prevClose', () => {
    const now = Date.UTC(2026, 5, 10, 2, 0, 0);
    // Cache did not know about 1.75 dividend (lastDiv = 0), but live prevClose dropped from 54.30 -> 52.55
    const cachedMissingDiv = makeCachedBundle('2026-06-10', 54.3, 0, now - 600_000);
    const exDivLive = makeQuote('2026-06-10', 52.8, 52.55);
    expect(evaluateBundleCacheFreshness(cachedMissingDiv, exDivLive, now, true)).toBe('stale_revalidate');

    // Once cache already recorded div = 1.75, prevClose matches expected (54.30 - 1.75 = 52.55) -> fresh!
    const cachedWithDiv = makeCachedBundle('2026-06-10', 54.3, 1.75, now - 600_000);
    expect(evaluateBundleCacheFreshness(cachedWithDiv, exDivLive, now, true)).toBe('fresh_merge_quote');
  });

  it('falls back gracefully offline and marks invalid/incomplete caches as miss', () => {
    const now = Date.now();
    const cached = makeCachedBundle('2026-12-25', 54.3, 0, now - 1000);

    expect(evaluateBundleCacheFreshness(cached, undefined, now, false)).toBe('offline_fallback');
    expect(evaluateBundleCacheFreshness(null, makeQuote('2026-12-25', 54.93, 54.3), now, false)).toBe('miss');

    const incomplete = makeCachedBundle('2026-12-25', 54.3, 0, now - 1000);
    incomplete.bundle.monthlyBars = [];
    expect(evaluateBundleCacheFreshness(incomplete, makeQuote('2026-12-25', 54.93, 54.3), now, false)).toBe('miss');
  });
});
