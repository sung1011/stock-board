import { describe, expect, it } from 'vitest';
import { DEFAULT_STRATEGY_PARAMS } from '../config/defaults';
import {
  computeCorrelationMatrix,
  runPortfolioBacktest,
  type PortfolioBacktestStockInput,
} from './portfolioBacktest';
import type { EnrichedBar, StockPosition } from '../types/stock';

function makeSeries(
  code: string,
  name: string,
  closes: number[],
  annualDiv: number,
  baseShares = 2000,
  unitShares = 500,
): PortfolioBacktestStockInput {
  const startMs = Date.UTC(2025, 0, 2);
  const bars: EnrichedBar[] = closes.map((px, i) => {
    const dt = new Date(startMs + i * 86400000).toISOString().slice(0, 10);
    const dy = annualDiv / Math.max(0.01, px);
    return {
      time: dt,
      open: px,
      high: Number((px * 1.015).toFixed(2)),
      low: Number((px * 0.985).toFixed(2)),
      close: px,
      rawOpen: px,
      rawHigh: Number((px * 1.015).toFixed(2)),
      rawLow: Number((px * 0.985).toFixed(2)),
      rawClose: px,
      volume: 100000,
      div: 0,
      ma20: px,
      ma60: px,
      ma120: px,
      ma60Slope: 0,
      isBearMa60: false,
      divTtm: annualDiv,
      dy,
      volMa5: 100000,
      volMa20: 100000,
      pb: 0.9,
      peTtm: 8,
      bondYield10y: 1.7,
      dividendSpread: dy * 100 - 1.7,
      pbPct: 0.4,
      dyPct: 0.6,
      valTemp: 40,
      macdDif: 0,
      macdDea: 0,
      macdHist: 0,
    };
  });

  const position: StockPosition = {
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

  return { position, bars };
}

describe('portfolioBacktest engine', () => {
  it('computes accurate N×N Pearson correlation, co-drop resonance, and diversification verdict', () => {
    const n = 100;
    const basePrices: number[] = [50];
    const corrPrices: number[] = [40];
    const hedgePrices: number[] = [100];

    for (let i = 1; i < n; i++) {
      // Deterministic daily swing between -2.5% and +2.5%
      const r = Math.sin(i * 0.55) * 0.025 + Math.cos(i * 1.3) * 0.008;
      basePrices.push(Number((basePrices[i - 1] * (1 + r)).toFixed(3)));
      corrPrices.push(Number((corrPrices[i - 1] * (1 + r * 0.92 + 0.0005)).toFixed(3)));
      hedgePrices.push(Number((hedgePrices[i - 1] * (1 - r * 0.75)).toFixed(3)));
    }

    const sA = makeSeries('601318', '中国平安', basePrices, 2.5);
    const sB = makeSeries('600036', '招商银行', corrPrices, 2.0);
    const sC = makeSeries('511260', '十年国债ETF', hedgePrices, 2.5);

    const startDate = sA.bars[0].time;
    const endDate = sA.bars[n - 1].time;

    // 2 highly correlated financial stocks -> concentrated verdict
    const twoStockCorr = computeCorrelationMatrix([sA, sB], startDate, endDate);
    expect(twoStockCorr.matrix[0][1]).toBeGreaterThan(0.95);
    expect(twoStockCorr.coDropMatrix[0][1]).toBeGreaterThan(70);
    expect(twoStockCorr.verdict).toBe('concentrated');
    expect(twoStockCorr.effectiveN).toBeLessThan(1.1);

    // Adding an inversely correlated bond ETF dramatically lowers average pairwise correlation
    const threeStockCorr = computeCorrelationMatrix([sA, sB, sC], startDate, endDate);
    expect(threeStockCorr.matrix[0][2]).toBeLessThan(-0.9);
    expect(threeStockCorr.avgPairwiseCorr!).toBeLessThan(0);
    expect(threeStockCorr.verdict).toBe('diversified');
    expect(threeStockCorr.effectiveN).toBeCloseTo(3, 1);
  });

  it('runs joint shared-cash-pool backtest across 2 correlated stocks with co-buy and cash accounting', () => {
    // 80 days: drop -20% over 30 days, then recover +26% back above start
    const closesA: number[] = [];
    const closesB: number[] = [];
    for (let i = 0; i < 80; i++) {
      const mult = i <= 30 ? 1 - (i / 30) * 0.2 : 0.8 + ((i - 30) / 49) * 0.24;
      closesA.push(Number((50 * mult).toFixed(2)));
      closesB.push(Number((40 * mult).toFixed(2)));
    }

    const sA = makeSeries('601318', '中国平安', closesA, 2.6, 2000, 500);
    const sB = makeSeries('600036', '招商银行', closesB, 2.1, 2500, 600);

    const res = runPortfolioBacktest(
      [sA, sB],
      {
        entryDate: sA.bars[0].time,
        endDate: sA.bars[79].time,
        entryPriceMode: 'close',
        initCash: 400000,
        cashFloor: 200000,
        enableR4: true,
        enableMmfYield: true,
      },
      DEFAULT_STRATEGY_PARAMS,
    );

    expect(res).not.toBeNull();
    expect(res!.stockCount).toBe(2);
    expect(res!.buyCount).toBeGreaterThanOrEqual(4);
    expect(res!.sellCount).toBeGreaterThanOrEqual(2);
    expect(res!.coBuyDays).toBeGreaterThanOrEqual(1);
    expect(res!.realizedTPnl).toBeGreaterThan(0);
    expect(res!.alphaReturnPct).toBeGreaterThan(0);
    expect(res!.stockResults).toHaveLength(2);
    expect(res!.correlation.matrix[0][1]).toBeGreaterThan(0.95);
    expect(res!.finalEquity).toBeCloseTo(
      res!.finalCash + res!.stockResults.reduce((acc, s) => acc + s.endValue, 0),
      0,
    );
  });

  it('records cash shortfall events when correlated crash drains an underfunded shared cash pool', () => {
    const closesA: number[] = [];
    const closesB: number[] = [];
    for (let i = 0; i < 40; i++) {
      const mult = 1 - (i / 39) * 0.35;
      closesA.push(Number((60 * mult).toFixed(2)));
      closesB.push(Number((45 * mult).toFixed(2)));
    }
    const sA = makeSeries('601318', '中国平安', closesA, 2.8, 2000, 500);
    const sB = makeSeries('600036', '招商银行', closesB, 2.1, 2500, 600);

    const res = runPortfolioBacktest(
      [sA, sB],
      {
        entryDate: sA.bars[0].time,
        endDate: sA.bars[39].time,
        entryPriceMode: 'close',
        initCash: 40000,
        cashFloor: 200000,
        enableR4: true,
        enableMmfYield: false,
      },
      DEFAULT_STRATEGY_PARAMS,
    );

    expect(res).not.toBeNull();
    expect(res!.shortfallCount).toBeGreaterThan(0);
    expect(res!.maxShortfall).toBeGreaterThan(0);
    expect(res!.cashFloorHit).toBe(true);
    expect(res!.trades.some((t) => t.kind === 'SHORTFALL')).toBe(true);
  });
});
