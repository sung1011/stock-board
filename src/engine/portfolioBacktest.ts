import type { EnrichedBar, StockPosition, StrategyParams } from '../types/stock';
import { buildLadderLevels } from './s5ProR4';
import type { BacktestTradeKind } from './backtest';

export interface PortfolioBacktestStockInput {
  position: StockPosition;
  bars: EnrichedBar[];
}

export interface PortfolioBacktestOptions {
  entryDate: string;
  endDate?: string | null;
  entryPriceMode: 'close' | 'open';
  initCash: number;
  cashFloor: number;
  enableR4: boolean;
  enableMmfYield: boolean;
}

export interface CorrelationPairStat {
  codeA: string;
  nameA: string;
  codeB: string;
  nameB: string;
  corr: number;
  coDropPct: number;
  sampleDays: number;
}

export type DiversificationVerdict = 'single' | 'concentrated' | 'moderate' | 'diversified';

export interface PortfolioCorrelationMatrix {
  codes: string[];
  names: string[];
  /** N×N Pearson correlation matrix on qfq daily returns (null if insufficient overlap) */
  matrix: Array<Array<number | null>>;
  /** N×N co-drawdown resonance rate (% of stock i's <=-1.5% days where stock j also <=-1.0%) */
  coDropMatrix: Array<Array<number | null>>;
  overlapDays: number;
  avgPairwiseCorr: number | null;
  effectiveN: number;
  maxPair: CorrelationPairStat | null;
  minPair: CorrelationPairStat | null;
  verdict: DiversificationVerdict;
  summaryText: string;
}

export type PortfolioTradeKind = BacktestTradeKind | 'SHORTFALL';

export interface PortfolioBacktestTrade {
  id: string;
  date: string;
  code: string;
  name: string;
  kind: PortfolioTradeKind;
  badge: string;
  title: string;
  price: number;
  shares: number;
  amount: number;
  fee: number;
  realizedPnl: number | null;
  cashAfter: number;
  equityAfter: number;
  detail: string;
}

export interface PortfolioEquityPoint {
  time: string;
  strategyEquity: number;
  bhEquity: number;
  strategyReturnPct: number;
  bhReturnPct: number;
  cash: number;
  drawdownPct: number;
  activeTierSum: number;
  eventKind: PortfolioTradeKind | null;
}

export interface PortfolioStockContribution {
  code: string;
  name: string;
  entryPrice: number;
  endPrice: number;
  stockReturnPct: number;
  initBaseShares: number;
  finalBaseShares: number;
  finalTShares: number;
  extraBaseFromKeep: number;
  buyCount: number;
  sellCount: number;
  r4BuyCount: number;
  r4SellCount: number;
  maxTierReached: number;
  realizedTPnl: number;
  dividends: number;
  shortfallCount: number;
  endValue: number;
  endWeightPct: number;
}

export interface PortfolioBacktestResult {
  entryDate: string;
  endDate: string;
  tradingDays: number;
  calendarDays: number;
  stockCount: number;

  initialCapital: number;
  initBaseCost: number;
  initCash: number;
  cashFloor: number;

  finalEquity: number;
  netProfit: number;
  totalReturnPct: number;
  annualizedReturnPct: number | null;
  maxDrawdownPct: number;
  maxDrawdownPeakDate: string;
  maxDrawdownTroughDate: string;
  sharpe: number | null;

  bhFinalEquity: number;
  bhReturnPct: number;
  bhAnnualizedReturnPct: number | null;
  bhMaxDrawdownPct: number;
  bhSharpe: number | null;
  alphaReturnPct: number;
  drawdownSavedPct: number;

  // Shared cash pool contention audit
  finalCash: number;
  minCash: number;
  minCashDate: string;
  maxCashUsed: number;
  peakCashUtilPct: number;
  cashFloorHit: boolean;
  cashFloorDays: number;
  coBuyDays: number;
  r4BlockedByReserveCount: number;
  shortfallCount: number;
  maxShortfall: number;

  // Income & activity decomposition
  totalDividends: number;
  totalMmfInterest: number;
  totalFees: number;
  realizedTPnl: number;
  buyCount: number;
  sellCount: number;
  r4Count: number;
  extraBaseSharesTotal: number;

  stockResults: PortfolioStockContribution[];
  correlation: PortfolioCorrelationMatrix;
  equityCurve: PortfolioEquityPoint[];
  trades: PortfolioBacktestTrade[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseDateMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function calcAnnualizedSharpe(series: number[]): number | null {
  if (series.length < 20) return null;
  const rfDaily = 0.02 / 252;
  const rets: number[] = [];
  for (let i = 1; i < series.length; i++) {
    if (series[i - 1] > 0) {
      rets.push(series[i] / series[i - 1] - 1 - rfDaily);
    }
  }
  if (rets.length < 15) return null;
  const avg = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((acc, r) => acc + (r - avg) * (r - avg), 0) / (rets.length - 1);
  const std = Math.sqrt(variance);
  if (std < 1e-9) return null;
  return round2((avg / std) * Math.sqrt(252));
}

/**
 * Computes the N×N Pearson correlation matrix (on dividend-adjusted qfq daily returns)
 * and tail co-drop resonance rate across portfolio holdings within [startDate, endDate].
 */
export function computeCorrelationMatrix(
  stocks: PortfolioBacktestStockInput[],
  startDate: string,
  endDate: string,
): PortfolioCorrelationMatrix {
  const n = stocks.length;
  const codes = stocks.map((s) => s.position.code);
  const names = stocks.map((s) => s.position.name);
  const matrix: Array<Array<number | null>> = Array.from({ length: n }, () =>
    new Array<number | null>(n).fill(null),
  );
  const coDropMatrix: Array<Array<number | null>> = Array.from({ length: n }, () =>
    new Array<number | null>(n).fill(null),
  );

  // Build per-stock map of date -> qfq daily return
  const retMaps: Array<Map<string, number>> = stocks.map((s) => {
    const map = new Map<string, number>();
    const bars = s.bars;
    for (let i = 1; i < bars.length; i++) {
      const t = bars[i].time;
      if (t < startDate || t > endDate) continue;
      const prevC = bars[i - 1].close;
      const curC = bars[i].close;
      if (prevC > 0 && curC > 0) {
        map.set(t, curC / prevC - 1);
      }
    }
    return map;
  });

  if (n === 1) {
    matrix[0][0] = 1;
    coDropMatrix[0][0] = 100;
    return {
      codes,
      names,
      matrix,
      coDropMatrix,
      overlapDays: retMaps[0]?.size ?? 0,
      avgPairwiseCorr: null,
      effectiveN: 1,
      maxPair: null,
      minPair: null,
      verdict: 'single',
      summaryText: '当前仅 1 只标的，添加 2 只及以上持仓后可计算组合相关性矩阵与同跌共振率。',
    };
  }

  const pairs: CorrelationPairStat[] = [];
  let minOverlap = Infinity;

  for (let i = 0; i < n; i++) {
    matrix[i][i] = 1;
    coDropMatrix[i][i] = 100;
    for (let j = i + 1; j < n; j++) {
      const mapA = retMaps[i];
      const mapB = retMaps[j];
      const xs: number[] = [];
      const ys: number[] = [];

      let dropDaysA = 0;
      let coDropA = 0;
      let dropDaysB = 0;
      let coDropB = 0;

      for (const [dt, rA] of mapA.entries()) {
        const rB = mapB.get(dt);
        if (rB === undefined) continue;
        xs.push(rA);
        ys.push(rB);
        if (rA <= -0.015) {
          dropDaysA++;
          if (rB <= -0.01) coDropA++;
        }
        if (rB <= -0.015) {
          dropDaysB++;
          if (rA <= -0.01) coDropB++;
        }
      }

      const m = xs.length;
      if (m < minOverlap) minOverlap = m;

      if (m >= 10) {
        const meanX = xs.reduce((a, b) => a + b, 0) / m;
        const meanY = ys.reduce((a, b) => a + b, 0) / m;
        let cov = 0;
        let varX = 0;
        let varY = 0;
        for (let k = 0; k < m; k++) {
          const dx = xs[k] - meanX;
          const dy = ys[k] - meanY;
          cov += dx * dy;
          varX += dx * dx;
          varY += dy * dy;
        }
        const denom = Math.sqrt(varX * varY);
        const r = denom > 1e-12 ? Math.max(-1, Math.min(1, cov / denom)) : 0;
        const corrRounded = round2(r);
        matrix[i][j] = corrRounded;
        matrix[j][i] = corrRounded;

        const rateAB = dropDaysA > 0 ? round2((coDropA / dropDaysA) * 100) : 0;
        const rateBA = dropDaysB > 0 ? round2((coDropB / dropDaysB) * 100) : 0;
        coDropMatrix[i][j] = rateAB;
        coDropMatrix[j][i] = rateBA;

        pairs.push({
          codeA: codes[i],
          nameA: names[i],
          codeB: codes[j],
          nameB: names[j],
          corr: corrRounded,
          coDropPct: round2((rateAB + rateBA) / 2),
          sampleDays: m,
        });
      }
    }
  }

  const avgPairwiseCorr =
    pairs.length > 0
      ? round2(pairs.reduce((sum, p) => sum + p.corr, 0) / pairs.length)
      : null;

  // Effective number of independent bets: N / (1 + (N - 1) * max(0, avgCorr))
  const effectiveN =
    avgPairwiseCorr !== null
      ? round2(Math.max(1, Math.min(n, n / (1 + (n - 1) * Math.max(0, avgPairwiseCorr)))))
      : n;

  const sortedPairs = [...pairs].sort((a, b) => b.corr - a.corr);
  const maxPair = sortedPairs[0] ?? null;
  const minPair = sortedPairs[sortedPairs.length - 1] ?? null;

  let verdict: DiversificationVerdict = 'moderate';
  let summaryText = '';

  if (avgPairwiseCorr === null) {
    verdict = 'moderate';
    summaryText = '重叠交易日不足 10 天，暂无法稳定评估组合相关性。';
  } else if (avgPairwiseCorr >= 0.6) {
    verdict = 'concentrated';
    summaryText = `组合平均相关性 ${avgPairwiseCorr.toFixed(2)}（有效独立标的仅 ${effectiveN.toFixed(2)} / ${n} 只），大跌时易同日触发补仓抢占现金池；可在第 2 梯队引入低相关资产（如十年国债 ETF 511260、黄金 ETF 518880 或电力公用事业）拉高组合夏普。`;
  } else if (avgPairwiseCorr >= 0.35) {
    verdict = 'moderate';
    summaryText = `组合平均相关性 ${avgPairwiseCorr.toFixed(2)}（有效独立标的 ${effectiveN.toFixed(2)} / ${n} 只），具备一定行业分散度；极端行情下仍需守住红线保护。`;
  } else {
    verdict = 'diversified';
    summaryText = `组合平均相关性仅 ${avgPairwiseCorr.toFixed(2)}（有效独立标的 ${effectiveN.toFixed(2)} / ${n} 只），跨资产低相关错峰轮动效率高，共享现金池复用优势明显。`;
  }

  return {
    codes,
    names,
    matrix,
    coDropMatrix,
    overlapDays: Number.isFinite(minOverlap) ? minOverlap : 0,
    avgPairwiseCorr,
    effectiveN,
    maxPair,
    minPair,
    verdict,
    summaryText,
  };
}

interface JointStockState {
  code: string;
  name: string;
  barByDate: Map<string, EnrichedBar>;
  lastBar: EnrichedBar;
  entryPrice: number;
  unitShares: number;
  initBaseShares: number;
  baseShares: number;
  tShares: number;
  tCost: number;
  tier: number;
  waveHigh: number;
  locked: [number, number, number, number];
  bearApplied: boolean;
  bhShares: number;

  buyCount: number;
  sellCount: number;
  r4BuyCount: number;
  r4SellCount: number;
  maxTierReached: number;
  extraBaseFromKeep: number;
  realizedTPnl: number;
  dividends: number;
  shortfallCount: number;
}

function findBarAtOrBefore(bars: EnrichedBar[], dateStr: string): EnrichedBar | null {
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i].time <= dateStr) return bars[i];
  }
  return bars[0] ?? null;
}

function calcTotalReservedRescue(states: JointStockState[], params: StrategyParams): number {
  let reserved = 0;
  for (const st of states) {
    if (st.tier > 0 && st.tier < 4) {
      for (let k = st.tier; k < 4; k++) {
        reserved += st.locked[k] * st.unitShares * params.mults[k];
      }
    }
  }
  return reserved;
}

/**
 * Runs a true portfolio-level joint S5-Pro × R4-Reserve historical backtest where all holdings
 * share ONE cash pool, ONE hard cash floor, and portfolio-wide R4-Reserve rescue protection.
 */
export function runPortfolioBacktest(
  stocks: PortfolioBacktestStockInput[],
  options: PortfolioBacktestOptions,
  params: StrategyParams,
): PortfolioBacktestResult | null {
  const validStocks = stocks.filter((s) => s.bars.length >= 2);
  if (validStocks.length === 0) return null;

  // Determine effective common range [effectiveStart, effectiveEnd]
  const latestOfEarliest = validStocks.reduce(
    (mx, s) => (s.bars[0].time > mx ? s.bars[0].time : mx),
    validStocks[0].bars[0].time,
  );
  const earliestOfLatest = validStocks.reduce(
    (mn, s) => {
      const lastT = s.bars[s.bars.length - 1].time;
      return lastT < mn ? lastT : mn;
    },
    validStocks[0].bars[validStocks[0].bars.length - 1].time,
  );

  const requestedStart = options.entryDate > latestOfEarliest ? options.entryDate : latestOfEarliest;
  const requestedEnd =
    options.endDate && options.endDate < earliestOfLatest ? options.endDate : earliestOfLatest;

  if (requestedStart >= requestedEnd) return null;

  // Collect sorted union of all trading dates in [requestedStart, requestedEnd]
  const dateSet = new Set<string>();
  for (const s of validStocks) {
    for (const b of s.bars) {
      if (b.time >= requestedStart && b.time <= requestedEnd) {
        dateSet.add(b.time);
      }
    }
  }
  const timelineDates = Array.from(dateSet).sort();
  if (timelineDates.length < 2) return null;

  const entryDate = timelineDates[0];
  const endDate = timelineDates[timelineDates.length - 1];

  const comm = 0.00015;
  const stamp = 0.0005;
  const dailyMmf = options.enableMmfYield ? 0.02 / 252 : 0;

  const initCash = Math.max(0, options.initCash);
  const cashFloor = Math.max(0, options.cashFloor);
  let cash = initCash;
  let bhCash = initCash;

  let initBaseCost = 0;
  let totalFees = 0;
  let totalDividends = 0;
  let totalMmfInterest = 0;
  let realizedTPnl = 0;

  const trades: PortfolioBacktestTrade[] = [];
  const states: JointStockState[] = [];

  for (const s of validStocks) {
    const barByDate = new Map<string, EnrichedBar>();
    for (const b of s.bars) {
      barByDate.set(b.time, b);
    }
    const entryBar = findBarAtOrBefore(s.bars, entryDate);
    if (!entryBar) continue;

    const entryPx =
      options.entryPriceMode === 'open' && entryBar.rawOpen > 0
        ? entryBar.rawOpen
        : entryBar.rawClose;
    const unitShares = Math.max(100, Math.round(s.position.unitShares / 100) * 100);
    const initBaseShares =
      s.position.baseShares >= 100
        ? Math.round(s.position.baseShares / 100) * 100
        : Math.max(100, Math.round(150000 / Math.max(1, entryPx) / 100) * 100);

    const gross = initBaseShares * entryPx;
    const fee = initBaseShares > 0 ? Math.max(5, gross * comm) : 0;
    initBaseCost += gross + fee;
    totalFees += fee;

    const waveHigh = Math.max(entryBar.rawHigh, entryPx);
    const initMult = entryBar.isBearMa60 ? params.bearMult : 1.0;

    states.push({
      code: s.position.code,
      name: s.position.name,
      barByDate,
      lastBar: entryBar,
      entryPrice: entryPx,
      unitShares,
      initBaseShares,
      baseShares: initBaseShares,
      tShares: 0,
      tCost: 0,
      tier: 0,
      waveHigh,
      locked: buildLadderLevels(waveHigh, params.steps, initMult),
      bearApplied: entryBar.isBearMa60,
      bhShares: initBaseShares,
      buyCount: 0,
      sellCount: 0,
      r4BuyCount: 0,
      r4SellCount: 0,
      maxTierReached: 0,
      extraBaseFromKeep: 0,
      realizedTPnl: 0,
      dividends: 0,
      shortfallCount: 0,
    });
  }

  if (states.length === 0) return null;

  const initialCapital = Math.max(1, initBaseCost + initCash);

  for (const st of states) {
    trades.push({
      id: `init-${entryDate}-${st.code}`,
      date: entryDate,
      code: st.code,
      name: st.name,
      kind: 'INIT_BASE',
      badge: '建底仓',
      title: '初始底仓建仓',
      price: round2(st.entryPrice),
      shares: st.initBaseShares,
      amount: round2(st.initBaseShares * st.entryPrice),
      fee: round2(Math.max(5, st.initBaseShares * st.entryPrice * comm)),
      realizedPnl: null,
      cashAfter: round2(cash),
      equityAfter: round2(initialCapital),
      detail: `按${options.entryPriceMode === 'open' ? '开盘价' : '收盘价'}建底仓 ${st.initBaseShares} 股（单格 ${st.unitShares} 股）`,
    });
  }

  let peakEquity = initialCapital;
  let peakDate = entryDate;
  let maxDd = 0;
  let ddPeakDate = entryDate;
  let ddTroughDate = entryDate;

  let bhPeakEquity = initialCapital;
  let bhMaxDd = 0;

  let minCash = cash;
  let minCashDate = entryDate;
  let cashFloorHit = cash < cashFloor;
  let cashFloorDays = cash < cashFloor ? 1 : 0;
  let coBuyDays = 0;
  let r4BlockedByReserveCount = 0;
  let shortfallCount = 0;
  let maxShortfall = 0;

  const equityCurve: PortfolioEquityPoint[] = [
    {
      time: entryDate,
      strategyEquity: round2(initialCapital),
      bhEquity: round2(initialCapital),
      strategyReturnPct: 0,
      bhReturnPct: 0,
      cash: round2(cash),
      drawdownPct: 0,
      activeTierSum: 0,
      eventKind: 'INIT_BASE',
    },
  ];

  for (let i = 1; i < timelineDates.length; i++) {
    const dt = timelineDates[i];
    let dayEvent: PortfolioTradeKind | null = null;
    const markEvent = (k: PortfolioTradeKind) => {
      const prio: Record<PortfolioTradeKind, number> = {
        SHORTFALL: 6,
        S_KEEP1: 5,
        S_FLOOR: 5,
        S_SHALLOW: 5,
        B_S5: 4,
        B_R4: 3,
        S_R4: 3,
        DIVIDEND: 2,
        INIT_BASE: 1,
      };
      if (!dayEvent || prio[k] >= prio[dayEvent]) {
        dayEvent = k;
      }
    };

    // 1. Daily MMF interest on shared cash
    if (dailyMmf > 0) {
      const interest = cash * dailyMmf;
      cash += interest;
      totalMmfInterest += interest;
      bhCash += bhCash * dailyMmf;
    }

    // Snapshot yesterday's state for every stock BEFORE advancing lastBar
    const prevBars = new Map<string, EnrichedBar>();
    const todayBars = new Map<string, EnrichedBar | null>();
    for (const st of states) {
      prevBars.set(st.code, st.lastBar);
      todayBars.set(st.code, st.barByDate.get(dt) ?? null);
    }

    // 2. Ex-dividend payouts & Rule #4 price shift
    for (const st of states) {
      const row = todayBars.get(st.code);
      if (!row || row.div <= 0) continue;
      const div = row.div;
      const stratDiv = (st.baseShares + st.tShares) * div;
      const bhDiv = st.bhShares * div;
      cash += stratDiv;
      bhCash += bhDiv;
      st.dividends += stratDiv;
      totalDividends += stratDiv;

      st.waveHigh = Math.max(0.01, st.waveHigh - div);
      st.locked = [
        Math.max(0.01, st.locked[0] - div),
        Math.max(0.01, st.locked[1] - div),
        Math.max(0.01, st.locked[2] - div),
        Math.max(0.01, st.locked[3] - div),
      ];
      if (st.tShares > 0) {
        st.tCost = Math.max(0, st.tCost - st.tShares * div);
      }

      markEvent('DIVIDEND');
      trades.push({
        id: `div-${dt}-${st.code}`,
        date: dt,
        code: st.code,
        name: st.name,
        kind: 'DIVIDEND',
        badge: '分红',
        title: '现金分红入账',
        price: round2(div),
        shares: st.baseShares + st.tShares,
        amount: round2(stratDiv),
        fee: 0,
        realizedPnl: round2(stratDiv),
        cashAfter: round2(cash),
        equityAfter: round2(
          cash +
            states.reduce(
              (acc, x) => acc + (x.baseShares + x.tShares) * (todayBars.get(x.code)?.rawClose ?? x.lastBar.rawClose),
              0,
            ),
        ),
        detail: `每股派息 ${div.toFixed(3)} 元，${st.baseShares + st.tShares} 股入账共享现金池 +${Math.round(stratDiv)} 元`,
      });
    }

    // 3. Portfolio-wide R4-Reserve Rebalance (Trims first to release cash, then Golden-Pit Adds respecting ALL rescue reserves!)
    if (options.enableR4) {
      const portfolioEquityPrev =
        cash +
        states.reduce(
          (sum, st) => sum + (st.baseShares + st.tShares) * prevBars.get(st.code)!.rawClose,
          0,
        );

      // 3a. R4 Overheated Trims
      for (const st of states) {
        const row = todayBars.get(st.code);
        const prev = prevBars.get(st.code)!;
        if (!row) continue;
        if (prev.dy > 0 && prev.dy < params.dyR4Sell) {
          const targetVal = portfolioEquityPrev * 0.15;
          const curBaseVal = st.baseShares * row.rawOpen;
          if (curBaseVal > targetVal * 1.15 && st.baseShares >= 100) {
            const excess = curBaseVal - targetVal;
            if (excess >= 10000) {
              const qty = Math.min(st.baseShares, Math.floor(excess / row.rawOpen / 100) * 100);
              if (qty >= 100) {
                const gross = qty * row.rawOpen;
                const fee = Math.max(5, gross * comm) + gross * stamp;
                cash += gross - fee;
                totalFees += fee;
                st.baseShares -= qty;
                st.r4SellCount += 1;
                markEvent('S_R4');
                trades.push({
                  id: `r4s-${dt}-${st.code}`,
                  date: dt,
                  code: st.code,
                  name: st.name,
                  kind: 'S_R4',
                  badge: 'S·R4',
                  title: 'R4 过热减底仓',
                  price: round2(row.rawOpen),
                  shares: qty,
                  amount: round2(gross),
                  fee: round2(fee),
                  realizedPnl: null,
                  cashAfter: round2(cash),
                  equityAfter: round2(
                    cash +
                      states.reduce(
                        (acc, x) =>
                          acc + (x.baseShares + x.tShares) * (todayBars.get(x.code)?.rawClose ?? x.lastBar.rawClose),
                        0,
                      ),
                  ),
                  detail: `昨日 DY ${(prev.dy * 100).toFixed(2)}% < ${(params.dyR4Sell * 100).toFixed(1)}%，减底仓 ${qty} 股回笼共享现金池`,
                });
              }
            }
          }
        }
      }

      // 3b. R4 Golden-Pit Adds (MUST deduct in-flight rescue cash of ALL stocks!)
      for (const st of states) {
        const row = todayBars.get(st.code);
        const prev = prevBars.get(st.code)!;
        if (!row) continue;
        if (prev.dy >= params.dyR4Buy) {
          const targetVal = portfolioEquityPrev * 0.4;
          const curBaseVal = st.baseShares * row.rawOpen;
          if (curBaseVal < targetVal * 0.85) {
            const gap = targetVal - curBaseVal;
            const totalReserved = calcTotalReservedRescue(states, params);
            const availCash = Math.max(0, cash - totalReserved);
            const addAmt = Math.min(gap, availCash);
            if (gap >= 10000 && addAmt < 10000 && totalReserved > 0) {
              r4BlockedByReserveCount += 1;
            }
            if (addAmt >= 10000) {
              const qty = Math.floor(addAmt / (row.rawOpen * (1 + comm)) / 100) * 100;
              const gross = qty * row.rawOpen;
              const fee = Math.max(5, gross * comm);
              if (qty >= 100 && cash >= gross + fee) {
                cash -= gross + fee;
                totalFees += fee;
                st.baseShares += qty;
                st.r4BuyCount += 1;
                markEvent('B_R4');
                trades.push({
                  id: `r4b-${dt}-${st.code}`,
                  date: dt,
                  code: st.code,
                  name: st.name,
                  kind: 'B_R4',
                  badge: 'B·R4',
                  title: 'R4-Reserve 黄金坑加底仓',
                  price: round2(row.rawOpen),
                  shares: qty,
                  amount: round2(gross),
                  fee: round2(fee),
                  realizedPnl: null,
                  cashAfter: round2(cash),
                  equityAfter: round2(
                    cash +
                      states.reduce(
                        (acc, x) =>
                          acc + (x.baseShares + x.tShares) * (todayBars.get(x.code)?.rawClose ?? x.lastBar.rawClose),
                        0,
                      ),
                  ),
                  detail: `昨日 DY ${(prev.dy * 100).toFixed(2)}% ≥ ${(params.dyR4Buy * 100).toFixed(1)}%，扣除全组合在途救命子弹后加底仓 +${qty} 股`,
                });
              }
            }
          }
        }
      }
    }

    // 4. Bear Breaker ×1.5 check per stock
    for (const st of states) {
      const row = todayBars.get(st.code);
      const prev = prevBars.get(st.code)!;
      if (!row) continue;
      if (prev.isBearMa60 && !st.bearApplied) {
        for (let k = st.tier; k < 4; k++) {
          const prevRef = k === 0 ? st.waveHigh : st.locked[k - 1];
          st.locked[k] = prevRef * (1 - params.steps[k] * params.bearMult);
        }
        st.bearApplied = true;
      }
    }

    // 5. Take-Profit Sells FIRST across all stocks (replenishing shared cash pool)
    const soldCodes = new Set<string>();
    for (const st of states) {
      const row = todayBars.get(st.code);
      const prev = prevBars.get(st.code)!;
      if (!row || st.tShares <= 0 || st.tCost <= 0) continue;

      const avgCost = st.tCost / st.tShares;
      const tp = st.tier <= 2 ? params.tpShallow : params.tpDeep;
      const target = avgCost * (1 + tp);
      if (row.rawHigh >= target) {
        const fill = Math.max(row.rawOpen, target);
        let kind: PortfolioTradeKind = 'S_SHALLOW';
        let badge = 'S·复位';
        let title = `S5-Pro L${st.tier} 浅T止盈`;
        let sellQty = st.tShares;
        let keepQty = 0;

        if (st.tier >= 3 && cash >= cashFloor) {
          const candidate = Math.floor((st.tShares * 0.75) / 100) * 100;
          if (candidate >= 100 && candidate < st.tShares) {
            sellQty = candidate;
            keepQty = st.tShares - sellQty;
            kind = 'S_KEEP1';
            badge = 'S·留1';
            title = `S5-Pro L${st.tier} 卖三留一`;
          }
        } else if (st.tier >= 3 && cash < cashFloor) {
          kind = 'S_FLOOR';
          badge = 'S·红线';
          title = `S5-Pro L${st.tier} 红线全卖回血`;
        }

        const gross = sellQty * fill;
        const fee = Math.max(5, gross * comm) + gross * stamp;
        const pnl = gross - fee - avgCost * sellQty;
        cash += gross - fee;
        totalFees += fee;
        realizedTPnl += pnl;
        st.realizedTPnl += pnl;
        st.sellCount += 1;
        if (keepQty > 0) {
          st.baseShares += keepQty;
          st.extraBaseFromKeep += keepQty;
        }

        st.tShares = 0;
        st.tCost = 0;
        st.tier = 0;
        st.bearApplied = prev.isBearMa60;
        st.waveHigh = row.rawHigh;
        const m = prev.isBearMa60 ? params.bearMult : 1.0;
        st.locked = buildLadderLevels(row.rawHigh, params.steps, m);
        soldCodes.add(st.code);

        markEvent(kind);
        trades.push({
          id: `sell-${dt}-${st.code}`,
          date: dt,
          code: st.code,
          name: st.name,
          kind,
          badge,
          title,
          price: round2(fill),
          shares: sellQty,
          amount: round2(gross),
          fee: round2(fee),
          realizedPnl: round2(pnl),
          cashAfter: round2(cash),
          equityAfter: round2(
            cash +
              states.reduce(
                (acc, x) =>
                  acc + (x.baseShares + x.tShares) * (todayBars.get(x.code)?.rawClose ?? x.lastBar.rawClose),
                0,
              ),
          ),
          detail:
            kind === 'S_KEEP1'
              ? `卖 ${sellQty} 股回笼现金池，留 ${keepQty} 股永久转底仓`
              : kind === 'S_FLOOR'
                ? `现金池低于 ${(cashFloor / 10000).toFixed(0)} 万红线，100% 全卖 ${sellQty} 股回血`
                : `100% 全卖 ${sellQty} 股，净赚 ${pnl >= 0 ? '+' : ''}${Math.round(pnl)} 元并复位漏斗`,
        });
      }
    }

    // 6. Buy Ladder Execution across all stocks (prioritize deeper in-flight rescue tiers first!)
    const buyOrder = [...states].sort((a, b) => b.tier - a.tier);
    let boughtTodayCount = 0;

    for (const st of buyOrder) {
      if (soldCodes.has(st.code)) continue;
      const row = todayBars.get(st.code);
      const prev = prevBars.get(st.code)!;
      if (!row) continue;

      const maxTier = prev.dy >= params.dyGateDeep ? 4 : 2;
      if (st.tier < maxTier && row.rawLow <= st.locked[st.tier]) {
        const fill = Math.min(row.rawOpen, st.locked[st.tier]);
        const nextLv = st.tier + 1;
        const qty = st.unitShares * params.mults[st.tier];
        const gross = qty * fill;
        const fee = Math.max(5, gross * comm);

        if (cash >= gross + fee) {
          cash -= gross + fee;
          totalFees += fee;
          st.tShares += qty;
          st.tCost += gross + fee;
          st.tier = nextLv;
          if (nextLv > st.maxTierReached) st.maxTierReached = nextLv;
          st.buyCount += 1;
          boughtTodayCount += 1;

          if (st.tier === 1) {
            const m = prev.isBearMa60 ? params.bearMult : 1.0;
            const l2 = fill * (1 - params.steps[1] * m);
            const l3 = l2 * (1 - params.steps[2] * m);
            const l4 = l3 * (1 - params.steps[3] * m);
            st.locked = [fill, l2, l3, l4];
          }

          markEvent('B_S5');
          trades.push({
            id: `buy-${dt}-${st.code}-L${nextLv}`,
            date: dt,
            code: st.code,
            name: st.name,
            kind: 'B_S5',
            badge: `B${nextLv}`,
            title: `S5-Pro L${nextLv} 限价买入`,
            price: round2(fill),
            shares: qty,
            amount: round2(gross),
            fee: round2(fee),
            realizedPnl: null,
            cashAfter: round2(cash),
            equityAfter: round2(
              cash +
                states.reduce(
                  (acc, x) =>
                    acc + (x.baseShares + x.tShares) * (todayBars.get(x.code)?.rawClose ?? x.lastBar.rawClose),
                  0,
                ),
            ),
            detail: `触及 L${nextLv} 档 ${st.locked[nextLv - 1].toFixed(2)}（${params.mults[nextLv - 1]}格 · ${qty}股）`,
          });
        } else {
          const deficit = gross + fee - cash;
          shortfallCount += 1;
          st.shortfallCount += 1;
          if (deficit > maxShortfall) maxShortfall = deficit;
          markEvent('SHORTFALL');
          trades.push({
            id: `short-${dt}-${st.code}-L${nextLv}`,
            date: dt,
            code: st.code,
            name: st.name,
            kind: 'SHORTFALL',
            badge: `缺弹L${nextLv}`,
            title: `现金池不足 · 错过 L${nextLv}`,
            price: round2(fill),
            shares: qty,
            amount: round2(gross),
            fee: 0,
            realizedPnl: null,
            cashAfter: round2(cash),
            equityAfter: round2(
              cash +
                states.reduce(
                  (acc, x) =>
                    acc + (x.baseShares + x.tShares) * (todayBars.get(x.code)?.rawClose ?? x.lastBar.rawClose),
                  0,
                ),
            ),
            detail: `共享现金池仅余 ${(cash / 10000).toFixed(2)} 万，需 ${(gross / 10000).toFixed(2)} 万（缺口 ${(deficit / 10000).toFixed(2)} 万）`,
          });
        }
      }
    }

    if (boughtTodayCount >= 2) {
      coBuyDays += 1;
    }

    // 7. End-of-day Unidirectional Ratchet & advance lastBar
    for (const st of states) {
      const row = todayBars.get(st.code);
      const prev = prevBars.get(st.code)!;
      if (!row) continue;
      if (st.tier === 0 && row.rawHigh > st.waveHigh) {
        st.waveHigh = row.rawHigh;
        const m = prev.isBearMa60 ? params.bearMult : 1.0;
        const cand = buildLadderLevels(row.rawHigh, params.steps, m);
        st.locked = [
          Math.max(st.locked[0], cand[0]),
          Math.max(st.locked[1], cand[1]),
          Math.max(st.locked[2], cand[2]),
          Math.max(st.locked[3], cand[3]),
        ];
      }
      st.lastBar = row;
    }

    // 8. Daily portfolio mark-to-market equity & cash floor tracking
    if (cash < minCash) {
      minCash = cash;
      minCashDate = dt;
    }
    if (cash < cashFloor) {
      cashFloorHit = true;
      cashFloorDays += 1;
    }

    const equity =
      cash + states.reduce((sum, st) => sum + (st.baseShares + st.tShares) * st.lastBar.rawClose, 0);
    const bhEquity =
      bhCash + states.reduce((sum, st) => sum + st.bhShares * st.lastBar.rawClose, 0);

    if (equity > peakEquity) {
      peakEquity = equity;
      peakDate = dt;
    }
    const dd = peakEquity > 0 ? ((equity - peakEquity) / peakEquity) * 100 : 0;
    if (dd < maxDd) {
      maxDd = dd;
      ddPeakDate = peakDate;
      ddTroughDate = dt;
    }

    if (bhEquity > bhPeakEquity) bhPeakEquity = bhEquity;
    const bhDd = bhPeakEquity > 0 ? ((bhEquity - bhPeakEquity) / bhPeakEquity) * 100 : 0;
    if (bhDd < bhMaxDd) bhMaxDd = bhDd;

    equityCurve.push({
      time: dt,
      strategyEquity: round2(equity),
      bhEquity: round2(bhEquity),
      strategyReturnPct: round2(((equity - initialCapital) / initialCapital) * 100),
      bhReturnPct: round2(((bhEquity - initialCapital) / initialCapital) * 100),
      cash: round2(cash),
      drawdownPct: round2(dd),
      activeTierSum: states.reduce((sum, st) => sum + st.tier, 0),
      eventKind: dayEvent,
    });
  }

  const lastPt = equityCurve[equityCurve.length - 1];
  const finalEquity = lastPt.strategyEquity;
  const bhFinalEquity = lastPt.bhEquity;
  const netProfit = finalEquity - initialCapital;
  const totalReturnPct = (netProfit / initialCapital) * 100;
  const bhReturnPct = ((bhFinalEquity - initialCapital) / initialCapital) * 100;

  const tradingDays = Math.max(1, timelineDates.length - 1);
  const calendarDays = Math.max(
    1,
    Math.round((parseDateMs(endDate) - parseDateMs(entryDate)) / 86_400_000),
  );
  const years = calendarDays / 365;
  const annualizedReturnPct =
    tradingDays >= 20 && finalEquity > 0
      ? round2((Math.pow(finalEquity / initialCapital, 1 / Math.max(years, 0.05)) - 1) * 100)
      : null;
  const bhAnnualizedReturnPct =
    tradingDays >= 20 && bhFinalEquity > 0
      ? round2((Math.pow(bhFinalEquity / initialCapital, 1 / Math.max(years, 0.05)) - 1) * 100)
      : null;

  const sharpe = calcAnnualizedSharpe(equityCurve.map((p) => p.strategyEquity));
  const bhSharpe = calcAnnualizedSharpe(equityCurve.map((p) => p.bhEquity));

  const maxCashUsed = Math.max(0, initCash - minCash);
  const peakCashUtilPct = initCash > 0 ? round2((maxCashUsed / initCash) * 100) : 0;

  const stockResults: PortfolioStockContribution[] = states.map((st) => {
    const endPx = st.lastBar.rawClose;
    const endVal = (st.baseShares + st.tShares) * endPx;
    return {
      code: st.code,
      name: st.name,
      entryPrice: round2(st.entryPrice),
      endPrice: round2(endPx),
      stockReturnPct: round2(((endPx - st.entryPrice) / Math.max(0.01, st.entryPrice)) * 100),
      initBaseShares: st.initBaseShares,
      finalBaseShares: st.baseShares,
      finalTShares: st.tShares,
      extraBaseFromKeep: st.extraBaseFromKeep,
      buyCount: st.buyCount,
      sellCount: st.sellCount,
      r4BuyCount: st.r4BuyCount,
      r4SellCount: st.r4SellCount,
      maxTierReached: st.maxTierReached,
      realizedTPnl: round2(st.realizedTPnl),
      dividends: round2(st.dividends),
      shortfallCount: st.shortfallCount,
      endValue: round2(endVal),
      endWeightPct: finalEquity > 0 ? round2((endVal / finalEquity) * 100) : 0,
    };
  });

  const correlation = computeCorrelationMatrix(validStocks, entryDate, endDate);

  return {
    entryDate,
    endDate,
    tradingDays,
    calendarDays,
    stockCount: states.length,

    initialCapital: round2(initialCapital),
    initBaseCost: round2(initBaseCost),
    initCash: round2(initCash),
    cashFloor: round2(cashFloor),

    finalEquity: round2(finalEquity),
    netProfit: round2(netProfit),
    totalReturnPct: round2(totalReturnPct),
    annualizedReturnPct,
    maxDrawdownPct: round2(maxDd),
    maxDrawdownPeakDate: ddPeakDate,
    maxDrawdownTroughDate: ddTroughDate,
    sharpe,

    bhFinalEquity: round2(bhFinalEquity),
    bhReturnPct: round2(bhReturnPct),
    bhAnnualizedReturnPct,
    bhMaxDrawdownPct: round2(bhMaxDd),
    bhSharpe,
    alphaReturnPct: round2(totalReturnPct - bhReturnPct),
    drawdownSavedPct: round2(Math.abs(bhMaxDd) - Math.abs(maxDd)),

    finalCash: round2(cash),
    minCash: round2(minCash),
    minCashDate,
    maxCashUsed: round2(maxCashUsed),
    peakCashUtilPct,
    cashFloorHit,
    cashFloorDays,
    coBuyDays,
    r4BlockedByReserveCount,
    shortfallCount,
    maxShortfall: round2(maxShortfall),

    totalDividends: round2(totalDividends),
    totalMmfInterest: round2(totalMmfInterest),
    totalFees: round2(totalFees),
    realizedTPnl: round2(realizedTPnl),
    buyCount: states.reduce((sum, s) => sum + s.buyCount, 0),
    sellCount: states.reduce((sum, s) => sum + s.sellCount, 0),
    r4Count: states.reduce((sum, s) => sum + s.r4BuyCount + s.r4SellCount, 0),
    extraBaseSharesTotal: states.reduce((sum, s) => sum + s.extraBaseFromKeep, 0),

    stockResults,
    correlation,
    equityCurve,
    trades,
  };
}
