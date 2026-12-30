import { describe, expect, it } from 'vitest';
import { DEFAULT_PORTFOLIO, DEFAULT_STRATEGY_PARAMS } from '../config/defaults';
import { mergeMonthlyWithLiveQuote, trimNegativeQfqPrefix } from '../services/marketData';
import {
  buildCustomBuyLevelPatch,
  buildLadderLevels,
  buildMorningTextReport,
  buildResetCustomLevelsPatch,
  buildTierPresetPatch,
  calcCleanAnnualDividend,
  calcRollingTtmDividend,
  computeLiveOrderPlan,
  computePortfolioReserve,
  enrichDailyBars,
  enrichMonthlyBars,
  estimateTheoreticalTAvgCost,
  inferTierFromTShares,
  mapDailyMarkersToMonthly,
  mapDailyMarkersToWeekly,
  simulateS7Ratchet,
  splitTotalSharesToTier,
} from './s7Ratchet';
import type { DailyBar, DividendRecord, LiveQuote, RawKlineBar, StockMarketBundle, StockPosition } from '../types/stock';

function makeDailySeries(prices: number[], startDate = '2025-01-02', divByIndex: Record<number, number> = {}): DailyBar[] {
  const start = Date.UTC(
    Number(startDate.slice(0, 4)),
    Number(startDate.slice(5, 7)) - 1,
    Number(startDate.slice(8, 10)),
  );
  return prices.map((p, idx) => {
    const dt = new Date(start + idx * 86400000).toISOString().slice(0, 10);
    return {
      time: dt,
      open: p,
      high: p * 1.01,
      low: p * 0.99,
      close: p,
      volume: 100000,
      rawOpen: p,
      rawHigh: p * 1.01,
      rawLow: p * 0.99,
      rawClose: p,
      div: divByIndex[idx] ?? 0,
    };
  });
}

describe('S7棘轮 Strategy Engine', () => {
  it('computes exact Ping An and CMB 2026-12-25 TTM dividend and ladder levels matching Untitled0.ipynb Cell 10', () => {
    const paDivs: DividendRecord[] = [
      { exDate: '2026-09-10', cashPerShare: 0.98 },
      { exDate: '2026-06-10', cashPerShare: 1.75 },
      { exDate: '2025-10-24', cashPerShare: 0.95 },
    ];
    const paTtm = calcRollingTtmDividend('2026-12-25', paDivs);
    expect(paTtm).toBeCloseTo(2.73, 3);
    expect((paTtm / 54.93) * 100).toBeCloseTo(4.97, 2);

    // Anchor 56.57 -> L1=54.31, L2=50.78, L3=45.95, L4=39.98 (exact match with Cell 10!)
    const paLevels = buildLadderLevels(56.57, DEFAULT_STRATEGY_PARAMS.steps, 1.0);
    expect(paLevels[0]).toBeCloseTo(54.31, 2);
    expect(paLevels[1]).toBeCloseTo(50.78, 2);
    expect(paLevels[2]).toBeCloseTo(45.95, 2);
    expect(paLevels[3]).toBeCloseTo(39.98, 2);

    // CMB Anchor 44.25 -> L1=42.48, L2=39.72, L3=35.95, L4=31.27 (exact match with Cell 10!)
    const cmbLevels = buildLadderLevels(44.25, DEFAULT_STRATEGY_PARAMS.steps, 1.0);
    expect(cmbLevels[0]).toBeCloseTo(42.48, 2);
    expect(cmbLevels[1]).toBeCloseTo(39.72, 2);
    expect(cmbLevels[2]).toBeCloseTo(35.95, 2);
    expect(cmbLevels[3]).toBeCloseTo(31.27, 2);
  });

  it('triggers MA60 bear circuit breaker (1.5x steps) and DY < 4% L2 cap correctly', () => {
    // 80 days rising then 50 days steadily falling -> adj_close < MA60 and MA60 falling
    const prices: number[] = [];
    for (let i = 0; i < 80; i++) prices.push(50 + i * 0.25);
    for (let i = 0; i < 50; i++) prices.push(70 - i * 0.5);

    const divs: DividendRecord[] = [{ exDate: '2025-04-01', cashPerShare: 1.0 }]; // DY ~ 2.2% < 4%
    const bars = enrichDailyBars(makeDailySeries(prices), divs);
    const last = bars[bars.length - 1];
    expect(last.isBearMa60).toBe(true);

    const quote: LiveQuote = {
      code: '601318',
      market: 'sh',
      symbol: 'sh601318',
      name: '中国平安',
      price: last.rawClose,
      prevClose: last.rawClose,
      open: last.rawClose,
      high: last.rawHigh,
      low: last.rawLow,
      volume: 100000,
      amountWan: 50000,
      change: 0,
      changePct: 0,
      turnoverRate: 0.5,
      peTtm: 10,
      pb: 0.95,
      dyTtm: 2.2,
      totalCapYi: 9000,
      floatCapYi: 5000,
      limitUp: 50,
      limitDown: 40,
      volRatio: 1,
      high52w: 70,
      low52w: 40,
      timestamp: '2025-05-12 15:00:00',
      tradeDate: last.time,
    };

    const plan = computeLiveOrderPlan(
      bars,
      quote,
      DEFAULT_PORTFOLIO.stocks[0],
      DEFAULT_STRATEGY_PARAMS,
      407300,
      200000,
      715400,
    );

    expect(plan.isBearMa60).toBe(true);
    expect(plan.stepMult).toBe(1.5);
    expect(plan.maxTier).toBe(2); // DY < 4% disables L3/L4
    expect(plan.r4Zone).toBe('overheated'); // DY < 3.2%
  });

  it('enforces cash floor protection on deep T take-profit (卖三留一 vs 100%全卖回血)', () => {
    const prices = Array.from({ length: 130 }, () => 50);
    const divs: DividendRecord[] = [{ exDate: '2025-04-01', cashPerShare: 2.6 }]; // DY = 5.2% -> golden pit
    const bars = enrichDailyBars(makeDailySeries(prices), divs);
    const last = bars[bars.length - 1];

    const deepPos: StockPosition = {
      ...DEFAULT_PORTFOLIO.stocks[0],
      tShares: 2000,
      tAvgCost: 48.0,
      tier: 3,
    };
    const quote: LiveQuote = {
      code: '601318',
      market: 'sh',
      symbol: 'sh601318',
      name: '中国平安',
      price: 50.5,
      prevClose: 50,
      open: 50,
      high: 50.6,
      low: 49.9,
      volume: 100000,
      amountWan: 50000,
      change: 0.5,
      changePct: 1,
      turnoverRate: 0.5,
      peTtm: 10,
      pb: 0.9,
      dyTtm: 5.2,
      totalCapYi: 9000,
      floatCapYi: 5000,
      limitUp: 55,
      limitDown: 45,
      volRatio: 1,
      high52w: 55,
      low52w: 45,
      timestamp: '2025-05-12 15:00:00',
      tradeDate: last.time,
    };

    // Above 200k cash floor -> 卖三留一 (+5% => 50.40, sell 1500, keep 500)
    const normalPlan = computeLiveOrderPlan(bars, quote, deepPos, DEFAULT_STRATEGY_PARAMS, 250000, 200000, 700000);
    expect(normalPlan.nextSell?.price).toBeCloseTo(50.4, 2);
    expect(normalPlan.nextSell?.sellShares).toBe(1500);
    expect(normalPlan.nextSell?.keepShares).toBe(500);
    expect(normalPlan.nextSell?.triggered).toBe(true);
    expect(normalPlan.r4Zone).toBe('golden_pit');

    // Below 200k cash floor -> 100% 全卖复位 (sell 2000, keep 0)
    const lowCashPlan = computeLiveOrderPlan(bars, quote, deepPos, DEFAULT_STRATEGY_PARAMS, 150000, 200000, 700000);
    expect(lowCashPlan.nextSell?.sellShares).toBe(2000);
    expect(lowCashPlan.nextSell?.keepShares).toBe(0);
    expect(lowCashPlan.nextSell?.modeLabel).toBe('100%全卖复位');
  });

  it('generates S7棘轮 B/S markers across a dip-and-rebound cycle and maps them onto weekly bars', () => {
    const prices: number[] = [];
    for (let i = 0; i < 70; i++) prices.push(50);
    // Drop 5% to trigger L1 (~48), then rebound +6% to trigger S (+4% TP)
    prices.push(49, 47.5, 47.2, 48.5, 50.8, 51.2);

    const divs: DividendRecord[] = [{ exDate: '2025-01-15', cashPerShare: 2.3 }]; // DY ~ 4.6%
    const bars = enrichDailyBars(makeDailySeries(prices), divs);
    const { markers, stats } = simulateS7Ratchet(
      bars,
      DEFAULT_PORTFOLIO.stocks[0],
      DEFAULT_STRATEGY_PARAMS,
      407300,
      200000,
      2,
    );

    expect(markers.some((m) => m.kind === 'B_S7' && m.tier === 1)).toBe(true);
    expect(markers.some((m) => m.kind === 'S_S7')).toBe(true);
    expect(stats.shallowTCount).toBeGreaterThanOrEqual(1);

    const weeklyBars: RawKlineBar[] = bars.filter((_, idx) => idx % 5 === 4 || idx === bars.length - 1);
    const mapped = mapDailyMarkersToWeekly(markers, weeklyBars);
    expect(mapped.length).toBeGreaterThan(0);
    for (const wm of mapped) {
      expect(weeklyBars.some((wb) => wb.time === wm.time)).toBe(true);
    }
  });

  it('supports manual expectedAnnualDiv override (value-trap safeguard), R4 ±15%/>1万 buffer, and Rule #4 dividend notices', () => {
    const prices = Array.from({ length: 130 }, () => 50);
    const divs: DividendRecord[] = [
      { exDate: '2025-05-15', cashPerShare: 2.6 }, // Upcoming in 3 days from 2025-05-12
      { exDate: '2024-09-10', cashPerShare: 2.6 },
    ];
    const bars = enrichDailyBars(makeDailySeries(prices), divs);
    const last = bars[bars.length - 1];

    const quote: LiveQuote = {
      code: '601318',
      market: 'sh',
      symbol: 'sh601318',
      name: '中国平安',
      price: 50,
      prevClose: 50,
      open: 50,
      high: 50.5,
      low: 49.5,
      volume: 100000,
      amountWan: 50000,
      change: 0,
      changePct: 0,
      turnoverRate: 0.5,
      peTtm: 10,
      pb: 0.9,
      dyTtm: 5.2,
      totalCapYi: 9000,
      floatCapYi: 5000,
      limitUp: 55,
      limitDown: 45,
      volRatio: 1,
      high52w: 55,
      low52w: 45,
      timestamp: '2025-05-12 10:30:00',
      tradeDate: last.time,
    };

    // 1. High DY (>=5%) with low base weight -> triggers R4 buy_base action & pre-record dividend notice
    const planHighDy = computeLiveOrderPlan(
      bars,
      quote,
      { ...DEFAULT_PORTFOLIO.stocks[0], baseShares: 2000 }, // 10万 / 70万 = 14.3% << 40% target (28万)
      DEFAULT_STRATEGY_PARAMS,
      400000,
      200000,
      700000,
      divs,
      { todayCst: '2025-05-12', isBeforeTailConfirm: true },
    );
    expect(planHighDy.r4Zone).toBe('golden_pit');
    expect(planHighDy.r4Action.action).toBe('buy_base');
    expect(planHighDy.r4Action.suggestedShares).toBeGreaterThanOrEqual(3500);
    expect(planHighDy.dividendNotice?.type).toBe('pre_record');

    // 2. Manual expectedAnnualDiv = 1.40 (cut dividend!) overrides lagging TTM -> DY = 2.8% (< 3.2% overheated & < 4% cap L2!)
    const planCutDiv = computeLiveOrderPlan(
      bars,
      quote,
      { ...DEFAULT_PORTFOLIO.stocks[0], baseShares: 4000, expectedAnnualDiv: 1.4 }, // 20万 > 15% of 70万 (10.5万)
      DEFAULT_STRATEGY_PARAMS,
      400000,
      200000,
      700000,
      divs,
      { todayCst: '2025-05-15' }, // exact ex-date!
    );
    expect(planCutDiv.usingExpectedDiv).toBe(true);
    expect(planCutDiv.dy).toBeCloseTo(0.028, 3);
    expect(planCutDiv.maxTier).toBe(2);
    expect(planCutDiv.r4Zone).toBe('overheated');
    expect(planCutDiv.r4Action.action).toBe('sell_base');
    expect(planCutDiv.dividendNotice?.type).toBe('ex_day');
  });

  it('computes PB, PE, 10Y dividend-bond spread, composite valuation temperature, and MACD accurately', () => {
    const prices = Array.from({ length: 80 }, (_, i) => 45 + (i % 15) * 0.8);
    const rawBars = makeDailySeries(prices, '2025-01-02');
    const divs: DividendRecord[] = [{ exDate: '2024-09-10', cashPerShare: 2.5 }];
    const valuations = rawBars.map((b, i) => ({
      date: b.time,
      pb: 0.7 + (i % 15) * 0.03,
      peTtm: 8.0 + (i % 15) * 0.3,
      closePrice: b.rawClose,
    }));
    const bondYields = rawBars.map((b) => ({
      date: b.time,
      yield10y: 1.55,
    }));

    const enriched = enrichDailyBars(rawBars, divs, undefined, valuations, bondYields);
    const last = enriched[enriched.length - 1];

    expect(last.pb).toBeCloseTo(valuations[valuations.length - 1].pb, 4);
    expect(last.peTtm).toBeCloseTo(valuations[valuations.length - 1].peTtm, 4);
    expect(last.bondYield10y).toBeCloseTo(1.55, 2);
    expect(last.dividendSpread).toBeCloseTo(last.dy * 100 - 1.55, 3);
    expect(last.pbPct).not.toBeNull();
    expect(last.dyPct).not.toBeNull();
    expect(last.valTemp).not.toBeNull();
    expect(last.valTemp!).toBeGreaterThanOrEqual(0);
    expect(last.valTemp!).toBeLessThanOrEqual(100);
    expect(last.macdDif).not.toBeNull();
    expect(last.macdDea).not.toBeNull();
    expect(last.macdHist).not.toBeNull();
  });

  it('trims pre-positive qfq monthly bars, merges live quote by YYYY-MM, enriches monthly MAs, and merges same-month markers', () => {
    const rawRows = [
      ['2007-04-30', '2.0', '2.5', '3.0', '1.8', '1000'], // early bull peak > 0
      ['2008-10-31', '-1.2', '-1.5', '-0.8', '-2.0', '1000'], // negative qfq bar!
      ['2025-01-31', '48.0', '49.0', '50.0', '47.5', '120000'],
      ['2025-02-28', '49.0', '50.5', '51.2', '48.8', '110000'],
      ['2025-03-31', '50.5', '52.0', '52.8', '50.1', '130000'],
      ['2025-04-30', '52.0', '51.0', '53.0', '50.4', '125000'],
      ['2025-05-30', '51.0', '53.0', '53.5', '50.8', '140000'],
    ];
    const trimmed = trimNegativeQfqPrefix(rawRows);
    expect(trimmed).toHaveLength(5);
    expect(trimmed[0][0]).toBe('2025-01-31');

    const monthlyRaw: RawKlineBar[] = trimmed.map((r) => ({
      time: r[0],
      open: Number(r[1]),
      close: Number(r[2]),
      high: Number(r[3]),
      low: Number(r[4]),
      volume: Number(r[5]),
    }));

    const liveSameMonth: LiveQuote = {
      code: '601318',
      market: 'sh',
      symbol: 'sh601318',
      name: '中国平安',
      price: 54.2,
      prevClose: 53.0,
      open: 53.1,
      high: 54.6,
      low: 52.9,
      volume: 10000,
      amountWan: 54000,
      change: 1.2,
      changePct: 2.26,
      turnoverRate: 0.4,
      peTtm: 10,
      pb: 0.95,
      dyTtm: 4.9,
      totalCapYi: 9000,
      floatCapYi: 5000,
      limitUp: 58.3,
      limitDown: 47.7,
      volRatio: 1,
      high52w: 60,
      low52w: 40,
      timestamp: '2025-05-31 15:00:00',
      tradeDate: '2025-05-31',
    };
    const merged = mergeMonthlyWithLiveQuote(monthlyRaw, liveSameMonth);
    expect(merged).toHaveLength(5);
    expect(merged[4].close).toBe(54.2);
    expect(merged[4].high).toBe(54.6);

    const enriched = enrichMonthlyBars(merged, [{ exDate: '2024-09-10', cashPerShare: 2.5 }], liveSameMonth);
    expect(enriched[4].ma5).not.toBeNull();
    expect(enriched[4].dy).not.toBeNull();

    const mapped = mapDailyMarkersToMonthly(
      [
        { time: '2025-05-08', kind: 'B_S7', shortLabel: 'B1', title: 'L1', rawPrice: 51, qfqPrice: 51, detail: 'L1' },
        { time: '2025-05-19', kind: 'B_S7', shortLabel: 'B2', title: 'L2', rawPrice: 48, qfqPrice: 48, detail: 'L2' },
        { time: '2025-05-27', kind: 'S_S7', shortLabel: 'S', title: 'S', rawPrice: 53, qfqPrice: 53, detail: 'S' },
      ],
      merged,
    );
    expect(mapped).toHaveLength(2); // B1+B2 merged into 1 buy marker, S separate
    expect(mapped.find((m) => m.kind === 'B_S7')?.shortLabel).toBe('B1/B2');
  });

  it('computes clean annual dividends preventing 365D calendar drift and CMB 2026 double-counting (Colab Cell 9/10)', () => {
    // Ping An: 2025-10-24 (0.95), 2026-06-10 (1.75), 2026-09-10 (0.98)
    // On 2026-10-20, naive 365D sum includes all 3 payouts (3.68!), while clean annual (2x/yr) returns exact 2.73
    const paDivs: DividendRecord[] = [
      { exDate: '2026-09-10', cashPerShare: 0.98 },
      { exDate: '2026-06-10', cashPerShare: 1.75 },
      { exDate: '2025-10-24', cashPerShare: 0.95 },
    ];
    expect(calcRollingTtmDividend('2026-10-20', paDivs)).toBeCloseTo(3.68, 2);
    expect(calcCleanAnnualDividend('2026-10-20', paDivs, { code: '601318', divsPerYear: 2 })).toBeCloseTo(2.73, 2);

    // CMB (600036) transition from 1x/year to 2x/year in 2026-01
    const cmbDivs: DividendRecord[] = [
      { exDate: '2026-07-10', cashPerShare: 1.003 },
      { exDate: '2026-01-16', cashPerShare: 1.013 },
      { exDate: '2025-07-11', cashPerShare: 2.0 },
    ];
    expect(calcCleanAnnualDividend('2025-12-31', cmbDivs, { code: '600036', divsPerYear: 2 })).toBeCloseTo(2.0, 3);
    // During 2026-01-16 ~ 2026-07-09, returns 2.016 instead of 2.0 + 1.013 = 3.013
    expect(calcCleanAnnualDividend('2026-04-01', cmbDivs, { code: '600036', divsPerYear: 2 })).toBeCloseTo(2.016, 3);
    // From 2026-07-10 onward, sums latest 2 payouts (1.013 + 1.003 = 2.016)
    expect(calcCleanAnnualDividend('2026-12-25', cmbDivs, { code: '600036', divsPerYear: 2 })).toBeCloseTo(2.016, 3);
  });

  it('enforces R4-Reserve rescue bullet reservation across shared cash pool before R4 golden-pit base buys', () => {
    const prices = Array.from({ length: 130 }, () => 50);
    const rawDaily = makeDailySeries(prices, '2026-08-01');
    const divs: DividendRecord[] = [
      { exDate: '2026-09-10', cashPerShare: 1.0 },
      { exDate: '2026-06-10', cashPerShare: 1.75 },
    ]; // clean annual = 2.75 -> DY = 5.5% (golden pit!)
    const bars = enrichDailyBars(rawDaily, divs, undefined, [], [], { code: '601318', divsPerYear: 2 });
    const last = bars[bars.length - 1];

    const quote: LiveQuote = {
      code: '601318',
      market: 'sh',
      symbol: 'sh601318',
      name: '中国平安',
      price: 50,
      prevClose: 50,
      open: 50,
      high: 50.5,
      low: 49.5,
      volume: 100000,
      amountWan: 50000,
      change: 0,
      changePct: 0,
      turnoverRate: 0.4,
      peTtm: 10,
      pb: 0.9,
      dyTtm: 5.5,
      totalCapYi: 9000,
      floatCapYi: 5000,
      limitUp: 55,
      limitDown: 45,
      volRatio: 1,
      high52w: 56.57,
      low52w: 45,
      timestamp: `${last.time} 15:00:00`,
      tradeDate: last.time,
    };

    const paInFlight: StockPosition = {
      ...DEFAULT_PORTFOLIO.stocks[0],
      baseShares: 1000, // 5万 << 40% target
      unitShares: 500,
      tShares: 1000,
      tAvgCost: 52.5,
      tier: 2, // In-flight L2 -> must reserve L3 (2 units) + L4 (3 units)!
      lockedHigh: 56.57,
      divsPerYear: 2,
    };

    const bundle: StockMarketBundle = {
      code: '601318',
      market: 'sh',
      symbol: 'sh601318',
      name: '中国平安',
      quote,
      dailyBars: rawDaily,
      weeklyBars: [],
      monthlyBars: [],
      dividends: divs,
      valuations: [],
      bondYields: [],
      fetchedAt: Date.now(),
    };

    // Reserve for tier=2 at anchor 56.57: L3=45.95*1000 + L4=39.98*1500 ≈ 105,918 RMB
    const tightReserve = computePortfolioReserve([paInFlight], { '601318': bundle }, DEFAULT_STRATEGY_PARAMS, 110000);
    expect(tightReserve.totalReservedCash).toBeGreaterThan(105000);
    expect(tightReserve.totalReservedCash).toBeLessThan(107000);
    expect(tightReserve.availableR4Cash).toBeLessThan(10000);
    expect(tightReserve.details[0]?.labels).toBe('L3+L4');

    // Tight cash (11万): surplus < 1万 -> R4-Reserve blocks base addition to protect L3+L4 rescue bullets!
    const blockedPlan = computeLiveOrderPlan(
      bars,
      quote,
      paInFlight,
      DEFAULT_STRATEGY_PARAMS,
      110000,
      200000,
      400000,
      divs,
      undefined,
      tightReserve,
    );
    expect(blockedPlan.r4Zone).toBe('golden_pit');
    expect(blockedPlan.r4Action.action).toBe('hold');
    expect(blockedPlan.r4BlockedByReserve).toBe(true);
    expect(blockedPlan.r4Summary).toContain('优先保留');

    // Ample cash (18万): surplus ≈ 7.4万 -> safely buys base capped by availableR4Cash!
    const ampleReserve = computePortfolioReserve([paInFlight], { '601318': bundle }, DEFAULT_STRATEGY_PARAMS, 180000);
    const safePlan = computeLiveOrderPlan(
      bars,
      quote,
      paInFlight,
      DEFAULT_STRATEGY_PARAMS,
      180000,
      200000,
      500000,
      divs,
      undefined,
      ampleReserve,
    );
    expect(safePlan.r4Action.action).toBe('buy_base');
    expect(safePlan.r4Action.diffValue).toBeCloseTo(ampleReserve.availableR4Cash, 0);
    expect(safePlan.r4BlockedByReserve).toBe(false);

    const report = buildMorningTextReport(
      [
        {
          position: paInFlight,
          quote,
          dailyBars: bars,
          weeklyBars: [],
          monthlyBars: [],
          dailyMarkers: [],
          weeklyMarkers: [],
          monthlyMarkers: [],
          orderPlan: safePlan,
          stats: { shallowTCount: 0, deepTCount: 0, r4RebalanceCount: 0, totalSignals: 0, lastSignal: null },
          dividends: divs,
          fetchedAt: Date.now(),
        },
      ],
      180000,
      200000,
      ampleReserve,
    );
    expect(report).toContain('S7棘轮');
    expect(report).toContain('在途救命子弹预留');
    expect(report).toContain('L3+L4');
  });

  it('computes flat previewSellPrice (L1 × (1 + tpShallow)) and macro R4 buy/sell price anchors', () => {
    const rawDaily = makeDailySeries(Array.from({ length: 130 }, () => 54.93), '2026-08-01');
    const divs: DividendRecord[] = [
      { exDate: '2026-06-10', cashPerShare: 1.75 },
      { exDate: '2026-10-20', cashPerShare: 0.98 },
    ]; // clean annual = 2.73
    const bars = enrichDailyBars(rawDaily, divs, undefined, [], [], { code: '601318', divsPerYear: 2 });
    const last = bars[bars.length - 1];
    const quote: LiveQuote = {
      code: '601318',
      market: 'sh',
      symbol: 'sh601318',
      name: '中国平安',
      price: 54.93,
      prevClose: 54.3,
      open: 54.4,
      high: 55.1,
      low: 54.2,
      volume: 100000,
      amountWan: 50000,
      change: 0.63,
      changePct: 1.16,
      turnoverRate: 0.4,
      peTtm: 10,
      pb: 0.95,
      dyTtm: 4.97,
      totalCapYi: 9000,
      floatCapYi: 5000,
      limitUp: 59.73,
      limitDown: 48.87,
      volRatio: 1,
      high52w: 56.57,
      low52w: 45,
      timestamp: `${last.time} 15:00:00`,
      tradeDate: last.time,
    };

    const flatPos: StockPosition = {
      ...DEFAULT_PORTFOLIO.stocks[0],
      lockedHigh: 56.57, // L1 = 54.31
      tShares: 0,
      tAvgCost: 0,
      tier: 0,
    };
    const flatPlan = computeLiveOrderPlan(bars, quote, flatPos, DEFAULT_STRATEGY_PARAMS, 407300, 200000, 715400, divs);
    expect(flatPlan.nextSell).toBeNull();
    expect(flatPlan.previewSellPrice).toBeCloseTo(56.48, 2); // 54.31 * 1.04
    expect(flatPlan.previewSellTpRate).toBe(0.04);
    expect(flatPlan.r4SellPrice).toBeCloseTo(85.31, 2); // 2.73 / 0.032
    expect(flatPlan.r4BuyPrice).toBeCloseTo(54.6, 2); // 2.73 / 0.05

    const heldPos: StockPosition = { ...flatPos, tShares: 500, tAvgCost: 54.31, tier: 1 };
    const heldPlan = computeLiveOrderPlan(bars, quote, heldPos, DEFAULT_STRATEGY_PARAMS, 407300, 200000, 715400, divs);
    expect(heldPlan.nextSell?.price).toBeCloseTo(56.48, 2);
    expect(heldPlan.previewSellPrice).toBeNull();
    expect(heldPlan.r4SellPrice).toBeCloseTo(85.31, 2);
  });

  it('infers S7棘轮 tier (0..4) from T-shares or broker total shares and estimates theoretical T avg cost', () => {
    // Exact 1-1-2-3 cumulative grid milestones for Ping An (500/grid): 0, 500, 1000, 2000, 3500
    expect(inferTierFromTShares(0, 500)).toMatchObject({ tier: 0, grids: 0, exact: true });
    expect(inferTierFromTShares(500, 500)).toMatchObject({ tier: 1, grids: 1, exact: true });
    expect(inferTierFromTShares(1000, 500)).toMatchObject({ tier: 2, grids: 2, exact: true });
    expect(inferTierFromTShares(2000, 500)).toMatchObject({ tier: 3, grids: 4, exact: true });
    expect(inferTierFromTShares(3500, 500)).toMatchObject({ tier: 4, grids: 7, exact: true });

    // Non-exact manual tweak (e.g. 1100 shares = 2.2 grids -> nearest L2 with exact=false)
    const approx = inferTierFromTShares(1100, 500);
    expect(approx.tier).toBe(2);
    expect(approx.exact).toBe(false);
    expect(approx.expectedTShares).toBe(1000);

    // Split broker total shares into base + T shares -> auto tier
    const splitL2 = splitTotalSharesToTier(3800, 2800, 500);
    expect(splitL2.baseShares).toBe(2800);
    expect(splitL2.tShares).toBe(1000);
    expect(splitL2.inference.tier).toBe(2);

    // Broker total below base -> reduces baseShares, 0 T shares, tier 0
    const splitTrimmed = splitTotalSharesToTier(2000, 2800, 500);
    expect(splitTrimmed.baseShares).toBe(2000);
    expect(splitTrimmed.tShares).toBe(0);
    expect(splitTrimmed.inference.tier).toBe(0);

    // Weighted theoretical T avg cost across L1..L3 (1-1-2 weights)
    const levels: [number, number, number, number] = [54.31, 50.78, 45.95, 39.98];
    expect(estimateTheoreticalTAvgCost(0, levels)).toBe(0);
    expect(estimateTheoreticalTAvgCost(1, levels)).toBeCloseTo(54.31, 2);
    expect(estimateTheoreticalTAvgCost(2, levels)).toBeCloseTo((54.31 + 50.78) / 2, 2);
    expect(estimateTheoreticalTAvgCost(3, levels)).toBeCloseTo((54.31 + 50.78 + 45.95 * 2) / 4, 2);
  });

  it('builds consistent tier preset patches for direct L0..L4 switching without requiring share inputs', () => {
    const levels: [number, number, number, number] = [54.31, 50.78, 45.95, 39.98];
    const flatPos = { tier: 0 as const, unitShares: 500, tShares: 0, tAvgCost: 0, lockedHigh: null };

    // Flat -> L1 locks anchorHigh, assigns 1 grid placeholder shares & theoretical L1 cost
    const toL1 = buildTierPresetPatch(flatPos, 1, levels, 56.57);
    expect(toL1).toEqual({
      tier: 1,
      tShares: 500,
      tAvgCost: 54.31,
      lockedHigh: 56.57,
    });

    // Stepping up from L1 (with custom actual cost 54.00) -> L2 blends incrementally & keeps lockedHigh
    const customL1 = { tier: 1 as const, unitShares: 500, tShares: 500, tAvgCost: 54.0, lockedHigh: 56.57 };
    const toL2 = buildTierPresetPatch(customL1, 2, levels, 58.0);
    expect(toL2).toEqual({
      tier: 2,
      tShares: 1000,
      tAvgCost: 52.39,
      lockedHigh: 56.57,
    });

    // Stepping down L3 -> L2 resets to theoretical 2-grid shares and cost while keeping anchor
    const atL3 = { tier: 3 as const, unitShares: 500, tShares: 2000, tAvgCost: 49.2, lockedHigh: 56.57 };
    const backToL2 = buildTierPresetPatch(atL3, 2, levels, 58.0);
    expect(backToL2).toEqual({
      tier: 2,
      tShares: 1000,
      tAvgCost: 52.55,
      lockedHigh: 56.57,
    });

    // Reset to 0 cleanly clears T shares, T cost, unlocks anchorHigh, and clears cycle custom buy prices
    expect(buildTierPresetPatch(atL3, 0, levels, 58.0)).toEqual({
      tier: 0,
      tShares: 0,
      tAvgCost: 0,
      lockedHigh: null,
      customBuyLevels: undefined,
    });
  });

  it('recalculates tAvgCost and S take-profit price immediately when editing filled L1..L4 buy prices', () => {
    const autoLevels: [number, number, number, number] = [54.31, 50.78, 45.95, 39.98];

    // Held at L2: editing filled L1 -> 52.00 immediately updates tAvgCost to (52.00 + 50.78)/2 = 51.39
    const atL2 = {
      tier: 2 as const,
      unitShares: 500,
      tShares: 1000,
      tAvgCost: 52.55,
      customBuyLevels: undefined,
    };
    const afterEditL1 = buildCustomBuyLevelPatch(atL2, 0, 52.0, autoLevels);
    expect(afterEditL1.customBuyLevels).toEqual([52.0, null, null, null]);
    expect(afterEditL1.tAvgCost).toBe(51.39);

    // Next editing filled L2 -> 49.00 blends [52.00, 49.00] -> 50.50
    const afterEditL2 = buildCustomBuyLevelPatch(
      { ...atL2, ...afterEditL1 },
      1,
      49.0,
      autoLevels,
    );
    expect(afterEditL2.customBuyLevels).toEqual([52.0, 49.0, null, null]);
    expect(afterEditL2.tAvgCost).toBe(50.5);

    // Editing unfilled future L3 -> 44.00 keeps current tAvgCost untouched
    const afterEditFutureL3 = buildCustomBuyLevelPatch(
      { ...atL2, ...afterEditL2 },
      2,
      44.0,
      autoLevels,
    );
    expect(afterEditFutureL3.customBuyLevels).toEqual([52.0, 49.0, 44.0, null]);
    expect(afterEditFutureL3.tAvgCost).toBeUndefined();

    // Resetting custom levels recalculates tAvgCost back to auto L1..L2 average (52.55)
    const afterReset = buildResetCustomLevelsPatch(
      { ...atL2, customBuyLevels: [52.0, 49.0, 44.0, null], tAvgCost: 50.5 },
      autoLevels,
    );
    expect(afterReset.customBuyLevels).toBeUndefined();
    expect(afterReset.tAvgCost).toBe(52.55);
  });

  it('applies per-tier customBuyLevels overrides to live order plan and portfolio rescue reserve', () => {
    const raw = makeDailySeries(Array.from({ length: 130 }, () => 55), '2025-01-02');
    const divs: DividendRecord[] = [
      { exDate: '2025-07-01', cashPerShare: 1.62 },
      { exDate: '2025-10-15', cashPerShare: 1.11 },
    ];
    const quote: LiveQuote = {
      code: '601318',
      market: 'sh',
      symbol: 'sh601318',
      name: '中国平安',
      price: 53.5,
      prevClose: 54.0,
      open: 54.0,
      high: 54.2,
      low: 53.3,
      volume: 100000,
      amountWan: 54000,
      change: -0.5,
      changePct: -0.93,
      turnoverRate: 0.6,
      peTtm: 8.5,
      pb: 1.0,
      dyTtm: 5.1,
      totalCapYi: 9800,
      floatCapYi: 5800,
      limitUp: 59.4,
      limitDown: 48.6,
      volRatio: 1.0,
      high52w: 60,
      low52w: 44,
      timestamp: '2025-12-20 10:30:00',
      tradeDate: '2025-12-20',
    };
    const bars = enrichDailyBars(raw, divs, quote);
    const customPos: StockPosition = {
      ...DEFAULT_PORTFOLIO.stocks[0],
      tier: 0,
      tShares: 0,
      tAvgCost: 0,
      lockedHigh: null,
      customBuyLevels: [54.0, null, 46.5, 41.0],
    };

    const plan = computeLiveOrderPlan(
      bars,
      quote,
      customPos,
      DEFAULT_STRATEGY_PARAMS,
      407300,
      200000,
      715400,
      divs,
    );

    expect(plan.levels[0]).toBe(54.0);
    expect(plan.levels[1]).toBe(plan.autoLevels[1]);
    expect(plan.levels[2]).toBe(46.5);
    expect(plan.levels[3]).toBe(41.0);
    expect(plan.customLevelFlags).toEqual([true, false, true, true]);
    expect(plan.nextBuy?.tier).toBe(1);
    expect(plan.nextBuy?.price).toBe(54.0);
    expect(plan.nextBuy?.triggered).toBe(true); // 53.5 <= custom L1 54.0
    expect(plan.nextSell).toBeNull();
  });
});
