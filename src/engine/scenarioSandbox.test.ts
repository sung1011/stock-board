import { describe, expect, it } from 'vitest';
import { DEFAULT_STRATEGY_PARAMS } from '../config/defaults';
import { analyzeStock } from './s6Ratchet';
import {
  DEFAULT_SCENARIO_CONFIG,
  generateSyntheticPath,
  runScenarioSandbox,
  type ScenarioConfig,
} from './scenarioSandbox';
import type { DailyBar, StockMarketBundle, StockPosition } from '../types/stock';

function makeMockBundle(code: string, name: string, startPrice: number, annualDiv: number): StockMarketBundle {
  const dailyBars: DailyBar[] = [];
  const baseDate = Date.UTC(2026, 4, 1);
  for (let i = 0; i < 80; i++) {
    const dt = new Date(baseDate + i * 86400000).toISOString().slice(0, 10);
    // Flat gentle drift up to startPrice so MA60 is right near startPrice
    const px = Number((startPrice * (0.98 + (i / 79) * 0.02)).toFixed(2));
    dailyBars.push({
      time: dt,
      open: px,
      high: Number((px * 1.01).toFixed(2)),
      low: Number((px * 0.99).toFixed(2)),
      close: px,
      rawOpen: px,
      rawHigh: Number((px * 1.01).toFixed(2)),
      rawLow: Number((px * 0.99).toFixed(2)),
      rawClose: px,
      volume: 100000,
      div: 0,
    });
  }
  const last = dailyBars[dailyBars.length - 1];
  return {
    code,
    market: 'sh',
    symbol: `sh${code}`,
    name,
    quote: {
      code,
      market: 'sh',
      symbol: `sh${code}`,
      name,
      price: startPrice,
      prevClose: startPrice,
      open: startPrice,
      high: Number((startPrice * 1.01).toFixed(2)),
      low: Number((startPrice * 0.99).toFixed(2)),
      volume: 100000,
      amountWan: 50000,
      change: 0,
      changePct: 0,
      turnoverRate: 0.5,
      peTtm: 8,
      pb: 0.9,
      dyTtm: (annualDiv / startPrice) * 100,
      totalCapYi: 10000,
      floatCapYi: 8000,
      limitUp: Number((startPrice * 1.1).toFixed(2)),
      limitDown: Number((startPrice * 0.9).toFixed(2)),
      volRatio: 1,
      high52w: Number((startPrice * 1.05).toFixed(2)),
      low52w: Number((startPrice * 0.85).toFixed(2)),
      timestamp: `${last.time} 15:00:00`,
      tradeDate: last.time,
    },
    dailyBars,
    weeklyBars: [],
    monthlyBars: [],
    dividends: [
      { exDate: '2025-10-15', cashPerShare: annualDiv * 0.4 },
      { exDate: '2026-06-15', cashPerShare: annualDiv * 0.6 },
    ],
    valuations: [],
    bondYields: [],
    fetchedAt: Date.now(),
  };
}

function makeMockPosition(code: string, name: string, baseShares: number, unitShares: number): StockPosition {
  return {
    code,
    market: 'sh',
    name,
    baseShares,
    unitShares,
    tShares: 0,
    tAvgCost: 0,
    tier: 0,
    lockedHigh: null,
    expectedAnnualDiv: null,
    divsPerYear: 2,
  };
}

describe('scenarioSandbox engine', () => {
  it('generates accurate synthetic paths for all 5 path shapes', () => {
    const shapes: ScenarioConfig['pathShape'][] = ['step_down', 'v_shape', 'w_bottom', 'wave', 'shock'];
    for (const shape of shapes) {
      const path = generateSyntheticPath({
        phase1Pct: -25,
        phase2Pct: shape === 'v_shape' ? 20 : 0,
        pathShape: shape,
        horizonDays: 90,
      });
      expect(path).toHaveLength(91);
      expect(path[0].closeMult).toBe(1);
      if (shape === 'v_shape') {
        expect(path[90].closeMult).toBeCloseTo(0.75 * 1.2, 4);
      } else if (shape === 'wave') {
        expect(path[90].closeMult).toBeCloseTo(1.0, 4);
      } else {
        expect(path[90].closeMult).toBeCloseTo(0.75, 4);
      }
    }
  });

  it('simulates -25% slow bleed with funnel dilution, breakeven rebound, and bear breaker', () => {
    const bundle = makeMockBundle('601318', '中国平安', 56, 2.55);
    const pos = makeMockPosition('601318', '中国平安', 2800, 500);
    const analysis = analyzeStock(bundle, pos, DEFAULT_STRATEGY_PARAMS, 400000, 200000, 750000, 1);

    const res = runScenarioSandbox(
      [analysis],
      '601318',
      DEFAULT_STRATEGY_PARAMS,
      400000,
      200000,
      DEFAULT_SCENARIO_CONFIG,
    );

    expect(res).not.toBeNull();
    expect(res!.timeline).toHaveLength(121);
    expect(res!.primaryEndPrice).toBeCloseTo(56 * 0.75, 1);
    expect(res!.totalBuyCount).toBeGreaterThanOrEqual(2);
    expect(res!.maxTierHitOverall).toBeGreaterThanOrEqual(2);
    expect(res!.primaryTAvgCost).not.toBeNull();
    expect(res!.primaryTAvgCost!).toBeLessThan(56);
    expect(res!.primaryNextSellPrice).not.toBeNull();
    expect(res!.portfolioBreakevenReboundPct).toBeGreaterThan(0);
    expect(res!.primaryEndDyPct).toBeGreaterThan(5.5);
    expect(res!.events.some((e) => e.kind === 'BEAR_ON')).toBe(true);
  });

  it('detects cash exhaustion and exact shortfall when shared cash pool is underfunded', () => {
    const bundleA = makeMockBundle('601318', '中国平安', 56, 2.55);
    const bundleB = makeMockBundle('600036', '招商银行', 42, 2.0);
    const posA = makeMockPosition('601318', '中国平安', 2800, 500);
    const posB = makeMockPosition('600036', '招商银行', 3600, 600);
    const totalEq = 350000;
    const analysisA = analyzeStock(bundleA, posA, DEFAULT_STRATEGY_PARAMS, 45000, 200000, totalEq, 2);
    const analysisB = analyzeStock(bundleB, posB, DEFAULT_STRATEGY_PARAMS, 45000, 200000, totalEq, 2);

    const res = runScenarioSandbox(
      [analysisA, analysisB],
      '601318',
      DEFAULT_STRATEGY_PARAMS,
      45000,
      200000,
      {
        scope: 'portfolio',
        presetId: 'deep_bear_40',
        phase1Pct: -40,
        phase2Pct: 0,
        pathShape: 'shock',
        horizonDays: 90,
        simulateBearBreaker: false,
        enableR4Reserve: true,
        includeDividends: false,
      },
    );

    expect(res).not.toBeNull();
    expect(res!.stockCount).toBe(2);
    expect(res!.survivalVerdict).toBe('exhausted');
    expect(res!.cashExhausted).toBe(true);
    expect(res!.cashShortfallMax).toBeGreaterThan(0);
    expect(res!.events.some((e) => e.kind === 'SHORTFALL')).toBe(true);
  });

  it('executes R4 overheated base-position trim on +40% bull rally when DY drops below 3.2%', () => {
    // Starting DY ~ 4.28% (2.40 / 56) -> after +40% rally (78.4), DY drops to ~3.06% (< 3.2%!)
    const bundle = makeMockBundle('601318', '中国平安', 56, 2.4);
    const pos = makeMockPosition('601318', '中国平安', 4000, 500);
    const analysis = analyzeStock(bundle, pos, DEFAULT_STRATEGY_PARAMS, 250000, 200000, 474000, 1);

    const res = runScenarioSandbox(
      [analysis],
      '601318',
      DEFAULT_STRATEGY_PARAMS,
      250000,
      200000,
      {
        scope: 'single',
        presetId: 'bull_rally_40',
        phase1Pct: 40,
        phase2Pct: 0,
        pathShape: 'step_down',
        horizonDays: 120,
        simulateBearBreaker: true,
        enableR4Reserve: true,
        includeDividends: false,
      },
    );

    expect(res).not.toBeNull();
    expect(res!.survivalVerdict).toBe('safe');
    expect(res!.strategyReturnPct).toBeGreaterThan(15);
    expect(res!.portfolioBreakevenReboundPct).toBe(0);
    expect(res!.events.some((e) => e.kind === 'S_R4')).toBe(true);
    expect(res!.stockSnapshots[0].endBaseShares).toBeLessThan(4000);
  });

  it('harvests positive excess return on sideways wave and triggers deep T take-profit on V-shape bounce', () => {
    const bundle = makeMockBundle('601318', '中国平安', 56, 2.55);
    const pos = makeMockPosition('601318', '中国平安', 2800, 500);
    const analysis = analyzeStock(bundle, pos, DEFAULT_STRATEGY_PARAMS, 400000, 200000, 750000, 1);

    const waveRes = runScenarioSandbox(
      [analysis],
      '601318',
      DEFAULT_STRATEGY_PARAMS,
      400000,
      200000,
      {
        scope: 'single',
        presetId: 'sideways_wave',
        phase1Pct: -12,
        phase2Pct: 0,
        pathShape: 'wave',
        horizonDays: 120,
        simulateBearBreaker: true,
        enableR4Reserve: true,
        includeDividends: false,
      },
    );

    expect(waveRes).not.toBeNull();
    expect(waveRes!.totalBuyCount).toBeGreaterThanOrEqual(2);
    expect(waveRes!.totalSellCount).toBeGreaterThanOrEqual(2);
    expect(waveRes!.realizedTPnl).toBeGreaterThan(0);
    expect(waveRes!.excessReturnPct).toBeGreaterThan(0);

    const vRes = runScenarioSandbox(
      [analysis],
      '601318',
      DEFAULT_STRATEGY_PARAMS,
      400000,
      200000,
      {
        scope: 'single',
        presetId: 'flash_crash_30',
        phase1Pct: -30,
        phase2Pct: 28,
        pathShape: 'v_shape',
        horizonDays: 120,
        simulateBearBreaker: true,
        enableR4Reserve: true,
        includeDividends: false,
      },
    );

    expect(vRes).not.toBeNull();
    expect(vRes!.maxTierHitOverall).toBeGreaterThanOrEqual(3);
    expect(vRes!.totalSellCount).toBeGreaterThanOrEqual(1);
    expect(vRes!.excessReturnPct).toBeGreaterThan(0);
  });
});
