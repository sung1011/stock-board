import { describe, expect, it } from 'vitest';
import { DEFAULT_STRATEGY_PARAMS } from '../config/defaults';
import { analyzeStock } from './s7Ratchet';
import { buildValueRadarReport, computeCashAllocationPlan } from './valueRadar';
import type {
  BondYieldPoint,
  DailyBar,
  PortfolioReserveSummary,
  StockMarketBundle,
  StockPosition,
  ValuationPoint,
} from '../types/stock';

function makeStock(
  code: string,
  name: string,
  startPrice: number,
  endPrice: number,
  annualDiv: number,
  pb: number,
  exDate = '2026-06-15',
) {
  const dailyBars: DailyBar[] = [];
  const valuations: ValuationPoint[] = [];
  const bondYields: BondYieldPoint[] = [];
  const baseMs = Date.UTC(2026, 4, 1);

  for (let i = 0; i < 90; i++) {
    const dt = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    const t = i / 89;
    const px = Number((startPrice + (endPrice - startPrice) * t).toFixed(2));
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
    valuations.push({
      date: dt,
      pb: Number((pb * (px / endPrice)).toFixed(3)),
      peTtm: 8,
      closePrice: px,
    });
    bondYields.push({ date: dt, yield10y: 1.7 });
  }

  const last = dailyBars[dailyBars.length - 1];
  const bundle: StockMarketBundle = {
    code,
    market: 'sh',
    symbol: `sh${code}`,
    name,
    quote: {
      code,
      market: 'sh',
      symbol: `sh${code}`,
      name,
      price: endPrice,
      prevClose: endPrice,
      open: endPrice,
      high: Number((endPrice * 1.01).toFixed(2)),
      low: Number((endPrice * 0.99).toFixed(2)),
      volume: 100000,
      amountWan: 50000,
      change: 0,
      changePct: 0,
      turnoverRate: 0.4,
      peTtm: 8,
      pb,
      dyTtm: (annualDiv / endPrice) * 100,
      totalCapYi: 10000,
      floatCapYi: 8000,
      limitUp: Number((endPrice * 1.1).toFixed(2)),
      limitDown: Number((endPrice * 0.9).toFixed(2)),
      volRatio: 1,
      high52w: Math.max(startPrice, endPrice),
      low52w: Math.min(startPrice, endPrice),
      timestamp: `${last.time} 15:00:00`,
      tradeDate: last.time,
    },
    dailyBars,
    weeklyBars: [],
    monthlyBars: [],
    dividends: [
      { exDate: '2025-10-10', cashPerShare: annualDiv * 0.4 },
      { exDate, cashPerShare: annualDiv * 0.6 },
    ],
    valuations,
    bondYields,
    fetchedAt: Date.now(),
  };

  const pos: StockPosition = {
    code,
    market: 'sh',
    name,
    baseShares: 2000,
    unitShares: 500,
    tShares: 0,
    tAvgCost: 0,
    tier: 0,
    lockedHigh: null,
    expectedAnnualDiv: null,
    divsPerYear: 2,
  };

  return analyzeStock(bundle, pos, DEFAULT_STRATEGY_PARAMS, 400000, 200000, 900000, 3);
}

const EMPTY_RESERVE: PortfolioReserveSummary = {
  totalReservedCash: 0,
  availableR4Cash: 400000,
  details: [],
};

describe('valueRadar engine', () => {
  it('ranks cheap high-yield buy-triggered stock #1 and overheated stock last', () => {
    // Stock A: dropped from 60 -> 50 (triggered B-L1, DY = 5.6% golden pit, cold valuation)
    const cheapHighDiv = makeStock('601318', '中国平安', 60, 50, 2.8, 0.72);
    // Stock B: flat at 40 (DY = 4.2% neutral, not near L1)
    const neutralStock = makeStock('600036', '招商银行', 40, 40, 1.68, 0.95);
    // Stock C: rallied 20 -> 32 (DY = 2.5% overheated < 3.2%, hot valuation)
    const hotExpensive = makeStock('600900', '长江电力', 20, 32, 0.8, 2.4);

    const report = buildValueRadarReport(
      [hotExpensive, neutralStock, cheapHighDiv],
      DEFAULT_STRATEGY_PARAMS,
      400000,
      EMPTY_RESERVE,
      'balanced',
    );

    expect(report.items).toHaveLength(3);
    expect(report.items[0].code).toBe('601318');
    expect(report.items[0].rank).toBe(1);
    expect(report.items[0].totalScore).toBeGreaterThan(75);
    expect(report.items[0].tier).toBe('excellent');
    expect(report.items[0].eligibleForBuyAlloc).toBe(true);

    expect(report.items[2].code).toBe('600900');
    expect(report.items[2].r4Zone).toBe('overheated');
    expect(report.items[2].eligibleForBuyAlloc).toBe(false);
    expect(report.topBuyCandidate?.code).toBe('601318');
    expect(report.topSellCandidate?.code).toBe('600900');
  });

  it('re-orders preference between high-yield stock and near-trigger stock across weight profiles', () => {
    // High yield (5.6%) but rallied recently (far from L1 trigger)
    const highYieldFar = makeStock('601088', '中国神华', 36, 40, 2.24, 1.4);
    // Moderate yield (4.2%) but dropped from 50 -> 47 (triggered B-L1 right now!)
    const nearBuyTrigger = makeStock('601318', '中国平安', 50, 47, 1.98, 0.85);

    const divReport = buildValueRadarReport(
      [highYieldFar, nearBuyTrigger],
      DEFAULT_STRATEGY_PARAMS,
      400000,
      EMPTY_RESERVE,
      'dividend',
    );
    const sniperReport = buildValueRadarReport(
      [highYieldFar, nearBuyTrigger],
      DEFAULT_STRATEGY_PARAMS,
      400000,
      EMPTY_RESERVE,
      'sniper',
    );

    expect(divReport.items[0].code).toBe('601088');
    expect(sniperReport.items[0].code).toBe('601318');
  });

  it('allocates incremental cash in 100-share lots excluding overheated stocks', () => {
    const cheapHighDiv = makeStock('601318', '中国平安', 60, 50, 2.8, 0.72);
    const neutralStock = makeStock('600036', '招商银行', 42, 40, 1.85, 0.9);
    const hotExpensive = makeStock('600900', '长江电力', 20, 32, 0.8, 2.4);

    const report = buildValueRadarReport(
      [cheapHighDiv, neutralStock, hotExpensive],
      DEFAULT_STRATEGY_PARAMS,
      400000,
      EMPTY_RESERVE,
      'balanced',
    );

    const plan = computeCashAllocationPlan(report.items, 100000);
    expect(plan.allocatedRmb).toBeGreaterThan(0);
    expect(plan.allocatedRmb).toBeLessThanOrEqual(100000);
    expect(plan.slices.some((s) => s.code === '600900')).toBe(false);
    expect(plan.slices[0].code).toBe('601318');
    for (const s of plan.slices) {
      expect(s.suggestedShares % 100).toBe(0);
      expect(s.expectedAnnualDivAdded).toBeGreaterThan(0);
    }
  });
});
