import { describe, expect, it } from 'vitest';
import { DEFAULT_PORTFOLIO, DEFAULT_STRATEGY_PARAMS } from '../config/defaults';
import { parseTencentMinuteDay } from '../services/marketData';
import {
  buildIntradayOrderLineStatus,
  detectIntradayCrossings,
  evaluateLiveCrossingAlerts,
  selectVisibleIntradayLevels,
} from './intraday';
import { computeLiveOrderPlan, enrichDailyBars } from './s7Ratchet';
import type { DailyBar, DividendRecord, LiveQuote, StockAnalysis } from '../types/stock';

function makeDaily(price: number, count = 70): DailyBar[] {
  const start = Date.UTC(2026, 8, 1);
  return Array.from({ length: count }, (_, i) => ({
    time: new Date(start + i * 86400000).toISOString().slice(0, 10),
    open: price,
    high: price * 1.04,
    low: price * 0.99,
    close: price,
    volume: 100000,
    rawOpen: price,
    rawHigh: price * 1.04,
    rawLow: price * 0.99,
    rawClose: price,
    div: 0,
  }));
}

function makeQuote(code: string, price: number, prevClose = price): LiveQuote {
  return {
    code,
    market: 'sh',
    symbol: `sh${code}`,
    name: code === '601318' ? '中国平安' : '招商银行',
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
    high52w: prevClose * 1.2,
    low52w: prevClose * 0.8,
    timestamp: '2026-12-25 14:30:00',
    tradeDate: '2026-12-25',
  };
}

describe('Intraday Minute Parsing, B/S Crossing Detection & Live Alerts', () => {
  it('parses Tencent minute rows, trims post-15:00 ticks, and computes exact VWAP and per-minute volume', () => {
    const rows = [
      '0930 54.38 1000 5438000.00',
      '0931 54.50 3000 16338000.00',
      '1500 54.93 5000 27324000.00',
      '1505 54.93 5100 27873300.00', // post-close tick should be ignored
    ];
    const pts = parseTencentMinuteDay('20261225', rows, 54.3);
    expect(pts.length).toBe(3);
    expect(pts[0].hhmm).toBe('09:30');
    expect(pts[0].volume).toBe(1000);
    expect(pts[0].avgPrice).toBeCloseTo(54.38, 2);
    expect(pts[1].volume).toBe(2000);
    expect(pts[1].avgPrice).toBeCloseTo(16338000 / 300000, 3);
    expect(pts[2].hhmm).toBe('15:00');
  });

  it('detects intraday downward B-L1 crossing and upward S take-profit crossing with hysteresis deduplication', () => {
    const divs: DividendRecord[] = [{ exDate: '2026-06-10', cashPerShare: 2.7 }];
    const bars = enrichDailyBars(makeDaily(54.5), divs);
    const quote = makeQuote('601318', 54.0, 54.5);
    const pos = {
      ...DEFAULT_PORTFOLIO.stocks[0],
      lockedHigh: 56.57, // L1 = 54.31
      tShares: 500,
      tAvgCost: 53.0, // S (+4%) = 55.12
      tier: 0 as const,
    };
    const plan = computeLiveOrderPlan(bars, quote, pos, DEFAULT_STRATEGY_PARAMS, 407300, 200000, 715400, divs);

    const rows = [
      '0930 54.60 1000 5460000',
      '0931 54.28 2000 10888000', // crosses down L1=54.31 -> BUY_CROSS #1
      '0932 54.32 3000 16320000', // tiny chop above 54.31 (< 0.3% hysteresis) -> no re-arm
      '0933 54.25 4000 21745000', // still disarmed -> no duplicate marker!
      '0940 54.80 5000 27225000', // bounces > 54.31 * 1.003 -> re-arms buy
      '0945 55.20 6000 32745000', // crosses up S=55.12 -> SELL_CROSS #1
    ];
    const pts = parseTencentMinuteDay('20261225', rows, 54.5);
    const crossings = detectIntradayCrossings(pts, plan);

    expect(crossings.filter((c) => c.kind === 'BUY_CROSS')).toHaveLength(1);
    expect(crossings.filter((c) => c.kind === 'BUY_CROSS')[0].hhmm).toBe('09:31');
    expect(crossings.filter((c) => c.kind === 'SELL_CROSS')).toHaveLength(1);
    expect(crossings.filter((c) => c.kind === 'SELL_CROSS')[0].hhmm).toBe('09:45');
  });

  it('hides far-away deep funnel tiers from intraday Y-axis while surfacing offscreen hints', () => {
    const divs: DividendRecord[] = [{ exDate: '2026-06-10', cashPerShare: 2.7 }];
    const bars = enrichDailyBars(makeDaily(54.5), divs);
    const quote = makeQuote('601318', 54.93, 54.3);
    const pos = {
      ...DEFAULT_PORTFOLIO.stocks[0],
      lockedHigh: 56.57,
      tier: 2 as const, // Next buy is L3 = 45.95 (-16.3% away -> outside intraday visual band!)
    };
    const plan = computeLiveOrderPlan(bars, quote, pos, DEFAULT_STRATEGY_PARAMS, 407300, 200000, 715400, divs);
    const pts = parseTencentMinuteDay('20261225', ['0930 54.38 1000 5438000', '1000 55.10 2000 10948000'], 54.3);
    const vis = selectVisibleIntradayLevels(pts, 54.3, plan, pos);

    expect(vis.visibleLines.some((l) => l.kind === 'buy')).toBe(false);
    expect(vis.offscreenHints.length).toBe(1);
    expect(vis.offscreenHints[0]).toContain('B-L3');
  });

  it('evaluates multi-stock live crossing alerts with strict same-day deduplication', () => {
    const divs: DividendRecord[] = [{ exDate: '2026-06-10', cashPerShare: 2.7 }];
    const bars = enrichDailyBars(makeDaily(54.5), divs);
    const quote = makeQuote('601318', 54.25, 54.5);
    const pos = { ...DEFAULT_PORTFOLIO.stocks[0], lockedHigh: 56.57 }; // L1 = 54.31
    const plan = computeLiveOrderPlan(bars, quote, pos, DEFAULT_STRATEGY_PARAMS, 407300, 200000, 715400, divs);

    const mockAnalysis = {
      position: pos,
      quote,
      dailyBars: bars,
      weeklyBars: [],
      monthlyBars: [],
      dailyMarkers: [],
      weeklyMarkers: [],
      monthlyMarkers: [],
      orderPlan: plan,
      stats: { shallowTCount: 0, deepTCount: 0, r4RebalanceCount: 0, totalSignals: 0, lastSignal: null },
      dividends: divs,
      fetchedAt: Date.now(),
    } as StockAnalysis;

    const seen = new Set<string>();
    const first = evaluateLiveCrossingAlerts([mockAnalysis], { '601318': 54.45 }, seen, '10:15:00');
    expect(first).toHaveLength(1);
    expect(first[0].kind).toBe('BUY_CROSS');
    expect(first[0].message).toContain('下穿');

    // Second evaluation with same alert ID in seen set produces zero duplicates
    seen.add(first[0].id);
    const second = evaluateLiveCrossingAlerts([mockAnalysis], { '601318': 54.2 }, seen, '10:15:30');
    expect(second).toHaveLength(0);
  });

  it('shows preview S (L1+4%) & R4 sell price when T-shares are empty and switches to live S target once T-shares are held', () => {
    const divs: DividendRecord[] = [{ exDate: '2026-06-10', cashPerShare: 2.7 }];
    const bars = enrichDailyBars(makeDaily(54.5), divs);
    const quote = makeQuote('601318', 54.93, 54.3);
    const pts = parseTencentMinuteDay('20261225', ['0930 54.38 1000 5438000', '1500 54.93 2000 10948000'], 54.3);

    // Case 1: Empty T-shares -> preview S (L1+4%) line inside visual band, R4 sell kept off-axis, status explains both
    const emptyPos = { ...DEFAULT_PORTFOLIO.stocks[0], tShares: 0, tAvgCost: 0, tier: 0 as const, lockedHigh: 56.57 };
    const emptyPlan = computeLiveOrderPlan(bars, quote, emptyPos, DEFAULT_STRATEGY_PARAMS, 407300, 200000, 715400, divs);
    const emptyVis = selectVisibleIntradayLevels(pts, 54.3, emptyPlan, emptyPos);
    const emptyStatus = buildIntradayOrderLineStatus(emptyPlan, emptyPos, emptyVis);

    expect(emptyPlan.previewSellPrice).toBeCloseTo(56.48, 2);
    expect(emptyPlan.r4SellPrice).toBeCloseTo(84.38, 2);
    expect(emptyVis.visibleLines.some((l) => l.kind === 'preview_sell')).toBe(true);
    expect(emptyVis.visibleLines.some((l) => l.kind === 'r4_sell')).toBe(false); // far above intraday band
    expect(emptyStatus.buyState).toBe('active');
    expect(emptyStatus.buyText).toContain('B-L1');
    expect(emptyStatus.sellState).toBe('empty');
    expect(emptyStatus.sellText).toContain('预S(L1+4%) 56.48');
    expect(emptyStatus.sellText).toContain('R4减仓价 84.38');

    // Case 2: Holding L1 T-shares -> active S sell line replaces preview S
    const heldPos = { ...DEFAULT_PORTFOLIO.stocks[0], tShares: 500, tAvgCost: 53.0, tier: 1 as const, lockedHigh: 56.57 };
    const heldPlan = computeLiveOrderPlan(bars, quote, heldPos, DEFAULT_STRATEGY_PARAMS, 407300, 200000, 715400, divs);
    const heldVis = selectVisibleIntradayLevels(pts, 54.3, heldPlan, heldPos);
    const heldStatus = buildIntradayOrderLineStatus(heldPlan, heldPos, heldVis);

    expect(heldPlan.previewSellPrice).toBeNull();
    expect(heldVis.visibleLines.some((l) => l.kind === 'preview_sell')).toBe(false);
    expect(heldVis.visibleLines.some((l) => l.kind === 'sell')).toBe(true);
    expect(heldStatus.sellState).toBe('active');
    expect(heldStatus.sellText).toContain('卖线 S 55.12');
    expect(heldStatus.sellText).toContain('R4减仓价 84.38');
  });
});
