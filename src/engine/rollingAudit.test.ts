import { describe, expect, it } from 'vitest';
import { DEFAULT_STRATEGY_PARAMS } from '../config/defaults';
import type { DailyBar, DividendRecord } from '../types/stock';
import { enrichDailyBars } from './s6Ratchet';
import { runRollingWindowAudit } from './rollingAudit';

function makeMultiYearSyntheticBars(totalTradingDays: number): {
  bars: DailyBar[];
  divs: DividendRecord[];
} {
  const start = Date.UTC(2019, 0, 2);
  const bars: DailyBar[] = [];
  const divs: DividendRecord[] = [];
  let dtMs = start;

  for (let i = 0; i < totalTradingDays; i++) {
    // Advance Mon..Fri only
    while (new Date(dtMs).getUTCDay() === 0 || new Date(dtMs).getUTCDay() === 6) {
      dtMs += 86_400_000;
    }
    const ymd = new Date(dtMs).toISOString().slice(0, 10);
    // Cyclical price wave between ~40 and ~64 with realistic dips so L1~L3 & take-profits fire
    const wave = 52 + 10 * Math.sin(i / 55) + 4 * Math.sin(i / 13);
    const close = Math.round(wave * 100) / 100;
    const isDivDay = i > 0 && i % 120 === 0;
    const div = isDivDay ? 1.35 : 0;
    if (isDivDay) {
      divs.push({ exDate: ymd, cashPerShare: div });
    }
    bars.push({
      time: ymd,
      open: close,
      high: Math.round(close * 1.015 * 100) / 100,
      low: Math.round(close * 0.985 * 100) / 100,
      close,
      volume: 150_000,
      rawOpen: close,
      rawHigh: Math.round(close * 1.015 * 100) / 100,
      rawLow: Math.round(close * 0.985 * 100) / 100,
      rawClose: close,
      div,
    });
    dtMs += 86_400_000;
  }

  return { bars, divs };
}

describe('Full-History Rolling-Window Stress Audit Engine', () => {
  it('runs rolling 1-year windows across multi-year history and aggregates win rates, percentiles, Sharpe, funnel hits, and cash stress', () => {
    const { bars, divs } = makeMultiYearSyntheticBars(900); // ~3.5 years of trading days
    const enriched = enrichDailyBars(bars, divs, undefined, [], [], { code: '601318', divsPerYear: 2 });

    const audit = runRollingWindowAudit(
      enriched,
      {
        entryPriceMode: 'close',
        initBaseShares: 2000,
        unitShares: 500,
        initCash: 250000,
        cashFloor: 120000,
        enableR4: true,
        enableMmfYield: true,
      },
      DEFAULT_STRATEGY_PARAMS,
      {
        windowYears: 1,
        stepTradingDays: 20,
      },
    );

    expect(audit).not.toBeNull();
    expect(audit!.windowCount).toBeGreaterThanOrEqual(20);
    expect(audit!.samples.length).toBe(audit!.windowCount);
    expect(audit!.p10CagrPct).toBeLessThanOrEqual(audit!.medianCagrPct);
    expect(audit!.medianCagrPct).toBeLessThanOrEqual(audit!.p90CagrPct);
    expect(audit!.worstOpening.cagrPct).toBeLessThanOrEqual(audit!.bestOpening.cagrPct);
    expect(audit!.deepestDdOpening.maxDrawdownPct).toBeLessThanOrEqual(audit!.meanMaxDdPct);
    expect(audit!.tierHitWindows[0]).toBeGreaterThan(0);
    expect(audit!.tierHitRatePct[0]).toBeGreaterThan(0);
    expect(audit!.peakCashUsedMax).toBeGreaterThan(0);
    expect(audit!.medianSharpe).not.toBeNull();
    expect(audit!.bhMedianSharpe).not.toBeNull();
    // Strategy should cushion drawdowns compared to 100% Buy & Hold
    expect(audit!.avgDdSavedPct).toBeGreaterThan(0);
  });

  it('returns null gracefully when available history is shorter than requested windowYears', () => {
    const { bars, divs } = makeMultiYearSyntheticBars(200);
    const enriched = enrichDailyBars(bars, divs);
    const audit = runRollingWindowAudit(
      enriched,
      {
        entryPriceMode: 'close',
        initBaseShares: 1000,
        unitShares: 500,
        initCash: 200000,
        cashFloor: 100000,
        enableR4: false,
        enableMmfYield: true,
      },
      DEFAULT_STRATEGY_PARAMS,
      { windowYears: 3, stepTradingDays: 20 },
    );
    expect(audit).toBeNull();
  });
});
