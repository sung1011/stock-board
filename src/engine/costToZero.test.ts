import { describe, expect, it } from 'vitest';
import { DEFAULT_STRATEGY_PARAMS } from '../config/defaults';
import { analyzeStock } from './s7Ratchet';
import { buildPortfolioCostToZeroReport, computeStockCostToZero } from './costToZero';
import type {
  DailyBar,
  StockMarketBundle,
  StockPosition,
  TradeJournalEntry,
} from '../types/stock';

function makeMockAnalysis(
  code: string,
  name: string,
  price: number,
  annualDiv: number,
  posOverrides: Partial<StockPosition> = {},
) {
  const dailyBars: DailyBar[] = [];
  const baseMs = Date.UTC(2026, 4, 1);
  for (let i = 0; i < 80; i++) {
    const dt = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    dailyBars.push({
      time: dt,
      open: price,
      high: price + 0.5,
      low: price - 0.5,
      close: price,
      rawOpen: price,
      rawHigh: price + 0.5,
      rawLow: price - 0.5,
      rawClose: price,
      volume: 100000,
      div: 0,
    });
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
      price,
      prevClose: price,
      open: price,
      high: price + 0.5,
      low: price - 0.5,
      volume: 100000,
      amountWan: 50000,
      change: 0,
      changePct: 0,
      turnoverRate: 0.4,
      peTtm: 8,
      pb: 0.9,
      dyTtm: (annualDiv / price) * 100,
      totalCapYi: 10000,
      floatCapYi: 8000,
      limitUp: price * 1.1,
      limitDown: price * 0.9,
      volRatio: 1,
      high52w: price * 1.1,
      low52w: price * 0.85,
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
    ...posOverrides,
  };

  return analyzeStock(bundle, pos, DEFAULT_STRATEGY_PARAMS, 400000, 200000, 700000, 2);
}

describe('costToZero engine', () => {
  it('combines prior cost basis with live tradeJournal dividends & T P&L and computes zero-cost acceleration', () => {
    // 2000 shares @ 50 = 100,000 initial cost; prior div 20,000 + prior T 10,000
    const analysis = makeMockAnalysis('601318', '中国平安', 55, 2.75, {
      baseCostPrice: 50,
      priorDivReceived: 20000,
      priorTPnl: 10000,
    });

    const journal: TradeJournalEntry[] = [
      {
        id: 'j1',
        timestamp: '2026-06-15 09:30:00',
        date: '2026-06-15',
        code: '601318',
        name: '中国平安',
        kind: 'EX_DIV_ADJUST',
        price: 1.75,
        shares: 2000,
        keepShares: 0,
        fee: 0,
        realizedPnl: 3500,
        note: '除息',
        beforeSnapshot: { sharedCash: 400000, position: analysis.position },
      },
      {
        id: 'j2',
        timestamp: '2026-07-01 10:15:00',
        date: '2026-07-01',
        code: '601318',
        name: '中国平安',
        kind: 'SELL_S7',
        tier: 2,
        price: 54,
        shares: 1000,
        keepShares: 0,
        fee: 35,
        realizedPnl: 2500,
        note: '做T止盈',
        beforeSnapshot: { sharedCash: 400000, position: analysis.position },
      },
    ];

    const res = computeStockCostToZero(analysis, journal, {
      annualTBoostPct: 2.5,
      divGrowthPct: 0,
      baseYear: 2026,
    });

    // Total recovered = 20000 + 3500 + 10000 + 2500 = 36,000 out of 100,000 -> 36%
    expect(res.grossInitialCostRmb).toBe(100000);
    expect(res.totalDivReceivedRmb).toBe(23500);
    expect(res.totalTPnlRmb).toBe(12500);
    expect(res.totalRecoveredRmb).toBe(36000);
    expect(res.remainingNetCostRmb).toBe(64000);
    expect(res.effectiveCostPerShare).toBe(32);
    expect(res.progressPct).toBe(36);
    expect(res.milestone).toBe('cushion_built');
    expect(res.safetyCushionPct).toBeCloseTo(((55 - 32) / 55) * 100, 0);
    expect(res.yearsPureDiv!).toBeGreaterThan(res.yearsWithT!);
    expect(res.yearsSavedByT!).toBeGreaterThan(2);
    expect(res.curve).toHaveLength(21);
  });

  it('recognizes fully recovered zero-cost holdings cleanly', () => {
    const analysis = makeMockAnalysis('600036', '招商银行', 44, 2.0, {
      baseShares: 1000,
      baseCostPrice: 30,
      priorDivReceived: 22000,
      priorTPnl: 12000, // total recovered 34,000 > 30,000 initial cost!
    });

    const res = computeStockCostToZero(analysis, [], { baseYear: 2026 });
    expect(res.remainingNetCostRmb).toBe(-4000);
    expect(res.effectiveCostPerShare).toBe(-4);
    expect(res.progressPct).toBe(100);
    expect(res.rawRecoveryPct).toBeCloseTo(113.3, 1);
    expect(res.milestone).toBe('zero_achieved');
    expect(res.yearsPureDiv).toBe(0);
    expect(res.yearsWithT).toBe(0);
  });

  it('aggregates portfolio-level Cost-to-Zero report across multiple holdings', () => {
    const a1 = makeMockAnalysis('601318', '中国平安', 55, 2.75, {
      baseShares: 2000,
      baseCostPrice: 50,
      priorDivReceived: 25000,
      priorTPnl: 5000,
    });
    const a2 = makeMockAnalysis('600036', '招商银行', 44, 2.0, {
      baseShares: 2500,
      baseCostPrice: 40,
      priorDivReceived: 20000,
      priorTPnl: 10000,
    });

    const report = buildPortfolioCostToZeroReport([a1, a2], [], {
      annualTBoostPct: 2.5,
      divGrowthPct: 2,
      baseYear: 2026,
    });

    expect(report.items).toHaveLength(2);
    expect(report.grossInitialCostRmb).toBe(200000);
    expect(report.totalRecoveredRmb).toBe(60000);
    expect(report.remainingNetCostRmb).toBe(140000);
    expect(report.progressPct).toBe(30);
    expect(report.milestone).toBe('cushion_built');
    expect(report.yearsPureDiv!).toBeGreaterThan(report.yearsWithT!);
  });
});
