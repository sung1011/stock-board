import { describe, expect, it } from 'vitest';
import { DEFAULT_PORTFOLIO, DEFAULT_STRATEGY_PARAMS } from '../config/defaults';
import type { DailyBar, DividendRecord } from '../types/stock';
import {
  buildDefaultBacktestOptions,
  computeDefaultOneYearStartDate,
  findEndBarIndex,
  findEntryBarIndex,
  runBacktestFromDate,
} from './backtest';
import { enrichDailyBars } from './s5ProR4';

function makeSyntheticSeries(closes: number[], divIndex?: number, divAmt = 0): DailyBar[] {
  const start = Date.UTC(2025, 0, 2);
  return closes.map((c, i) => {
    const dt = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    const div = divIndex === i ? divAmt : 0;
    return {
      time: dt,
      open: c,
      high: c * 1.01,
      low: c * 0.99,
      close: c,
      volume: 100_000,
      rawOpen: c,
      rawHigh: c * 1.01,
      rawLow: c * 0.99,
      rawClose: c,
      div,
    };
  });
}

describe('Point-in-time S5-Pro × R4 Backtest Engine', () => {
  it('simulates initial base entry, L1 buy + shallow take-profit sell, and cash dividend credit', () => {
    // 65 warmup flat bars at 50 -> entry at bar 65 -> drop to 47.5 (hits L1=48.48) -> bounce to 50.5 (hits +4% S) -> ex-div 2.0
    const closes = [
      ...Array.from({ length: 66 }, () => 50),
      49.2,
      47.6, // triggers B1 (~48.48 -> fills at 47.60 open)
      48.0,
      50.2, // hits +4% take-profit (~49.5) -> sells 100%
      50.0,
      50.5, // dividend day
      51.0,
    ];
    const barsRaw = makeSyntheticSeries(closes, 71, 2.0);
    const divs: DividendRecord[] = [
      { exDate: barsRaw[10].time, cashPerShare: 2.5 }, // gives ~5% TTM DY
      { exDate: barsRaw[71].time, cashPerShare: 2.0 },
    ];
    const enriched = enrichDailyBars(barsRaw, divs);

    const entryDate = enriched[65].time;
    const result = runBacktestFromDate(
      enriched,
      {
        entryDate,
        entryPriceMode: 'close',
        initBaseShares: 2000,
        unitShares: 500,
        initCash: 200000,
        cashFloor: 100000,
        enableR4: false,
        enableMmfYield: true,
      },
      DEFAULT_STRATEGY_PARAMS,
    );

    expect(result).not.toBeNull();
    expect(result!.entryDate).toBe(entryDate);
    expect(result!.buyCount).toBe(1);
    expect(result!.shallowSellCount).toBe(1);
    expect(result!.dividendCount).toBe(1);
    expect(result!.totalDividends).toBeCloseTo(4000, 1); // 2000 base shares × 2.0
    expect(result!.realizedTPnl).toBeGreaterThan(800);
    expect(result!.finalTShares).toBe(0);
    expect(result!.equityCurve.length).toBe(enriched.length - 65);
    expect(result!.trades.map((t) => t.kind)).toEqual(['INIT_BASE', 'B_S5', 'S_SHALLOW', 'DIVIDEND']);
  });

  it('executes deep L3 sell-3-keep-1 when cash >= cashFloor and switches to full-sell when cash < cashFloor', () => {
    // 65 warmup bars at 100 with DY=5.5% (allows L1~L4)
    const closes = [
      ...Array.from({ length: 66 }, () => 100),
      95.0, // B1 (~96.96 -> fills 95)
      85.0, // B2 (bear 1.5x widened -9.75% -> ~85.74 -> fills 85)
      72.0, // B3 (bear 1.5x widened -14.25% -> ~72.88 -> fills 72, 2 units = 1000 shares, total T = 2000 shares)
      95.0, // Big rebound > avgCost * 1.05 -> triggers L3 sell!
      96.0,
    ];
    const barsRaw = makeSyntheticSeries(closes);
    const divs: DividendRecord[] = [{ exDate: barsRaw[10].time, cashPerShare: 5.5 }];
    const enriched = enrichDailyBars(barsRaw, divs);
    const entryDate = enriched[65].time;

    // High cash (500k >= 100k floor) -> Sell-3-Keep-1
    const keepRes = runBacktestFromDate(
      enriched,
      {
        entryDate,
        entryPriceMode: 'close',
        initBaseShares: 1000,
        unitShares: 500,
        initCash: 500000,
        cashFloor: 100000,
        enableR4: false,
        enableMmfYield: false,
      },
      DEFAULT_STRATEGY_PARAMS,
    );

    expect(keepRes!.buyCount).toBe(3);
    expect(keepRes!.deepKeepCount).toBe(1);
    expect(keepRes!.floorSellCount).toBe(0);
    expect(keepRes!.extraBaseSharesFromKeep).toBe(500); // 25% of 2000 T-shares kept permanently
    expect(keepRes!.finalBaseShares).toBe(1500);

    // Tight cash floor (cashFloor=450k > remaining cash after L3 buy) -> 100% full-sell recovery
    const floorRes = runBacktestFromDate(
      enriched,
      {
        entryDate,
        entryPriceMode: 'close',
        initBaseShares: 1000,
        unitShares: 500,
        initCash: 500000,
        cashFloor: 450000,
        enableR4: false,
        enableMmfYield: false,
      },
      DEFAULT_STRATEGY_PARAMS,
    );

    expect(floorRes!.buyCount).toBe(3);
    expect(floorRes!.deepKeepCount).toBe(0);
    expect(floorRes!.floorSellCount).toBe(1);
    expect(floorRes!.extraBaseSharesFromKeep).toBe(0);
    expect(floorRes!.finalBaseShares).toBe(1000);
  });

  it('triggers R4 base rebalance when enableR4 is on and omits it when disabled', () => {
    // Low base weight (~15%) while DY >= 5.5% -> R4 should buy base up toward 40%
    const closes = [...Array.from({ length: 66 }, () => 50), 50, 50.2, 50.5];
    const barsRaw = makeSyntheticSeries(closes);
    const divs: DividendRecord[] = [{ exDate: barsRaw[10].time, cashPerShare: 2.8 }]; // 5.6% DY
    const enriched = enrichDailyBars(barsRaw, divs);
    const entryDate = enriched[65].time;

    const r4On = runBacktestFromDate(
      enriched,
      {
        entryDate,
        entryPriceMode: 'close',
        initBaseShares: 500, // 25k base vs 300k cash -> ~7.7% weight << 40%
        unitShares: 500,
        initCash: 300000,
        cashFloor: 150000,
        enableR4: true,
        enableMmfYield: false,
      },
      DEFAULT_STRATEGY_PARAMS,
    );
    const r4Off = runBacktestFromDate(
      enriched,
      {
        entryDate,
        entryPriceMode: 'close',
        initBaseShares: 500,
        unitShares: 500,
        initCash: 300000,
        cashFloor: 150000,
        enableR4: false,
        enableMmfYield: false,
      },
      DEFAULT_STRATEGY_PARAMS,
    );

    expect(r4On!.r4BuyCount).toBeGreaterThanOrEqual(1);
    expect(r4On!.finalBaseShares).toBeGreaterThan(500);
    expect(r4Off!.r4BuyCount).toBe(0);
    expect(r4Off!.finalBaseShares).toBe(500);
  });

  it('maps non-trading/weekly dates to nearest prior trading bar and builds sensible default options', () => {
    const barsRaw = makeSyntheticSeries([50, 51, 52, 53]);
    const enriched = enrichDailyBars(barsRaw, []);
    expect(findEntryBarIndex(enriched, enriched[2].time)).toBe(2);
    // Date strictly after last bar clamps to last bar
    expect(findEntryBarIndex(enriched, '2099-01-01')).toBe(3);

    const opts = buildDefaultBacktestOptions(
      enriched,
      enriched[1].time,
      DEFAULT_PORTFOLIO.stocks[0],
      407300,
      200000,
      2,
    );
    expect(opts.initBaseShares).toBe(2800);
    expect(opts.unitShares).toBe(500);
    expect(opts.initCash).toBeGreaterThanOrEqual(180000);
    expect(opts.enableR4).toBe(true);
    expect(opts.endDate).toBeNull();
  });

  it('computes leap-year-safe 1-year lookback start date and maps endDate accurately', () => {
    expect(computeDefaultOneYearStartDate('2026-12-25')).toBe('2025-12-25');
    expect(computeDefaultOneYearStartDate('2024-02-29')).toBe('2023-02-28');

    const barsRaw = makeSyntheticSeries([50, 51, 52, 53, 54]);
    const enriched = enrichDailyBars(barsRaw, []);
    // null / undefined defaults to latest available trading bar
    expect(findEndBarIndex(enriched, null)).toBe(4);
    expect(findEndBarIndex(enriched, undefined)).toBe(4);
    // exact match
    expect(findEndBarIndex(enriched, enriched[2].time)).toBe(2);
    // beyond latest clamps to last bar
    expect(findEndBarIndex(enriched, '2099-01-01')).toBe(4);
  });

  it('stops simulation at custom endDate and rejects ranges where endDate <= entryDate', () => {
    const closes = [
      ...Array.from({ length: 66 }, () => 50),
      49.2,
      47.6, // bar 67: triggers B1
      48.0, // bar 68
      50.2, // bar 69: triggers shallow take-profit sell
      50.0, // bar 70
      50.5, // bar 71: dividend day
      51.0, // bar 72: latest
    ];
    const barsRaw = makeSyntheticSeries(closes, 71, 2.0);
    const divs: DividendRecord[] = [
      { exDate: barsRaw[10].time, cashPerShare: 2.5 },
      { exDate: barsRaw[71].time, cashPerShare: 2.0 },
    ];
    const enriched = enrichDailyBars(barsRaw, divs);
    const entryDate = enriched[65].time;

    // Truncate at bar 68 (after B1 buy, before bar 69 sell and bar 71 dividend)
    const truncated = runBacktestFromDate(
      enriched,
      {
        entryDate,
        endDate: enriched[68].time,
        entryPriceMode: 'close',
        initBaseShares: 2000,
        unitShares: 500,
        initCash: 200000,
        cashFloor: 100000,
        enableR4: false,
        enableMmfYield: true,
      },
      DEFAULT_STRATEGY_PARAMS,
    );

    expect(truncated).not.toBeNull();
    expect(truncated!.entryDate).toBe(entryDate);
    expect(truncated!.endDate).toBe(enriched[68].time);
    expect(truncated!.tradingDays).toBe(3); // 68 - 65
    expect(truncated!.equityCurve.length).toBe(4); // bars 65..68 inclusive
    expect(truncated!.buyCount).toBe(1);
    expect(truncated!.shallowSellCount).toBe(0);
    expect(truncated!.dividendCount).toBe(0);
    expect(truncated!.finalTShares).toBe(500);
    expect(truncated!.trades.map((t) => t.kind)).toEqual(['INIT_BASE', 'B_S5']);

    // Invalid range: endDate equal to or earlier than entryDate returns null
    const equalRange = runBacktestFromDate(
      enriched,
      {
        entryDate,
        endDate: entryDate,
        entryPriceMode: 'close',
        initBaseShares: 2000,
        unitShares: 500,
        initCash: 200000,
        cashFloor: 100000,
        enableR4: false,
        enableMmfYield: true,
      },
      DEFAULT_STRATEGY_PARAMS,
    );
    expect(equalRange).toBeNull();

    const reversedRange = runBacktestFromDate(
      enriched,
      {
        entryDate,
        endDate: enriched[60].time,
        entryPriceMode: 'close',
        initBaseShares: 2000,
        unitShares: 500,
        initCash: 200000,
        cashFloor: 100000,
        enableR4: false,
        enableMmfYield: true,
      },
      DEFAULT_STRATEGY_PARAMS,
    );
    expect(reversedRange).toBeNull();
  });
});
