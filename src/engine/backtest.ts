import type { EnrichedBar, StockPosition, StrategyParams } from '../types/stock';
import { buildLadderLevels } from './s5ProR4';

export type BacktestTradeKind =
  | 'INIT_BASE'
  | 'B_S5'
  | 'S_SHALLOW'
  | 'S_KEEP1'
  | 'S_FLOOR'
  | 'B_R4'
  | 'S_R4'
  | 'DIVIDEND';

export interface BacktestTradeRow {
  id: string;
  date: string;
  kind: BacktestTradeKind;
  badge: string;
  title: string;
  price: number; // unadjusted raw execution price (or per-share dividend for DIVIDEND)
  shares: number; // shares bought/sold (or total shares receiving dividend)
  amount: number; // gross trade amount or dividend cash credited (RMB)
  fee: number; // commission + stamp duty (RMB)
  realizedPnl: number | null; // realized P&L on sells or cash dividend
  baseSharesAfter: number;
  tSharesAfter: number;
  cashAfter: number;
  equityAfter: number;
  detail: string;
}

export interface BacktestEquityPoint {
  time: string;
  strategyEquity: number;
  bhEquity: number;
  strategyReturnPct: number;
  bhReturnPct: number;
  drawdownPct: number;
  eventKind?: BacktestTradeKind;
}

export interface BacktestOptions {
  entryDate: string; // YYYY-MM-DD
  /** YYYY-MM-DD end date, or null/undefined for latest available trading day ("至今") */
  endDate?: string | null;
  entryPriceMode: 'close' | 'open';
  initBaseShares: number;
  unitShares: number;
  initCash: number;
  cashFloor: number;
  enableR4: boolean;
  enableMmfYield: boolean;
}

export interface BacktestResult {
  entryDate: string;
  endDate: string;
  entryRawPrice: number;
  endRawPrice: number;
  entryDy: number; // decimal
  entryPb: number | null;
  tradingDays: number;
  calendarDays: number;
  ma60WarmupPartial: boolean;

  initialCapital: number;
  initBaseCost: number;
  initCash: number;
  finalEquity: number;
  netProfit: number;
  totalReturnPct: number;
  annualizedReturnPct: number | null;
  maxDrawdownPct: number;
  maxDrawdownPeakDate: string;
  maxDrawdownTroughDate: string;

  bhFinalEquity: number;
  bhNetProfit: number;
  bhReturnPct: number;
  bhAnnualizedReturnPct: number | null;
  bhMaxDrawdownPct: number;
  alphaReturnPct: number;
  drawdownSavedPct: number; // positive means strategy had shallower drawdown than Buy & Hold

  totalDividends: number;
  totalMmfInterest: number;
  totalFees: number;
  realizedTPnl: number;

  buyCount: number;
  tierBuyCounts: [number, number, number, number];
  maxTierReached: number;
  shallowSellCount: number;
  deepKeepCount: number;
  floorSellCount: number;
  r4BuyCount: number;
  r4SellCount: number;
  dividendCount: number;

  sharpe: number | null;
  bhSharpe: number | null;
  minCash: number;
  maxCashUsed: number;
  cashFloorHit: boolean;

  initBaseShares: number;
  finalBaseShares: number;
  finalTShares: number;
  finalCash: number;
  finalBaseValue: number;
  finalTValue: number;
  extraBaseSharesFromKeep: number;

  equityCurve: BacktestEquityPoint[];
  trades: BacktestTradeRow[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function floorLots(rawShares: number): number {
  return Math.max(0, Math.floor(rawShares / 100) * 100);
}

function parseDateMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/**
 * Computes default 1-year lookback start date (YYYY-MM-DD) relative to the latest trading date.
 */
export function computeDefaultOneYearStartDate(latestDate: string): string {
  const m = latestDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    const dt = new Date();
    dt.setUTCFullYear(dt.getUTCFullYear() - 1);
    return dt.toISOString().slice(0, 10);
  }
  const y = Number(m[1]) - 1;
  const mon = Number(m[2]);
  const day = Number(m[3]);
  // Clamp Feb 29 on leap years to Feb 28 in non-leap prior year
  const maxDay = new Date(Date.UTC(y, mon, 0)).getUTCDate();
  const safeDay = Math.min(day, maxDay);
  return `${String(y).padStart(4, '0')}-${String(mon).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

/**
 * Computes sensible default backtest options from the user's current position and portfolio setup.
 */
export function buildDefaultBacktestOptions(
  bars: EnrichedBar[],
  entryDate: string,
  position: StockPosition,
  sharedCash: number,
  cashFloor: number,
  stockCount: number,
  endDate: string | null = null,
): BacktestOptions {
  const entryBar = findEntryBar(bars, entryDate);
  const px = entryBar ? entryBar.rawClose : 50;

  const unitShares = Math.max(100, Math.round(position.unitShares / 100) * 100);
  const initBaseShares =
    position.baseShares >= 100
      ? Math.round(position.baseShares / 100) * 100
      : Math.max(100, Math.round(150000 / Math.max(1, px) / 100) * 100);

  // Per-stock cash allocation: max of equal share of portfolio cash or 7.5× single grid unit
  const perStockCash = sharedCash / Math.max(1, stockCount);
  const funnelNeed = unitShares * px * 7.5;
  const initCash = Math.max(50000, Math.round(Math.max(perStockCash, funnelNeed) / 10000) * 10000);
  const floorRatio = sharedCash > 0 ? Math.min(0.85, Math.max(0.25, cashFloor / sharedCash)) : 0.5;
  const localCashFloor = Math.round((initCash * floorRatio) / 10000) * 10000;

  return {
    entryDate: entryBar?.time ?? entryDate,
    endDate,
    entryPriceMode: 'close',
    initBaseShares,
    unitShares,
    initCash,
    cashFloor: localCashFloor,
    enableR4: true,
    enableMmfYield: true,
  };
}

export function findEntryBarIndex(bars: EnrichedBar[], entryDate: string): number {
  if (bars.length === 0) return -1;
  // Exact match first
  const exact = bars.findIndex((b) => b.time === entryDate);
  if (exact >= 0) return exact;
  // Closest trading day <= entryDate (ideal when user clicks a weekly bar's Friday date)
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i].time <= entryDate) return i;
  }
  return 0;
}

export function findEndBarIndex(bars: EnrichedBar[], endDate?: string | null): number {
  if (bars.length === 0) return -1;
  if (!endDate) return bars.length - 1;
  const exact = bars.findIndex((b) => b.time === endDate);
  if (exact >= 0) return exact;
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i].time <= endDate) return i;
  }
  return 0;
}

export function findEntryBar(bars: EnrichedBar[], entryDate: string): EnrichedBar | null {
  const idx = findEntryBarIndex(bars, entryDate);
  return idx >= 0 ? bars[idx] : null;
}

/**
 * Runs a full S5-Pro × R4-Reserve point-in-time backtest between `entryDate` and `endDate` (default: latest bar),
 * recording every trade, dividend, equity curve point, and Buy & Hold benchmark comparison.
 */
export function runBacktestFromDate(
  bars: EnrichedBar[],
  options: BacktestOptions,
  params: StrategyParams,
): BacktestResult | null {
  if (bars.length < 2) return null;
  const startIdx = findEntryBarIndex(bars, options.entryDate);
  const endIdx = findEndBarIndex(bars, options.endDate);
  if (startIdx < 0 || endIdx < 0 || startIdx >= bars.length || endIdx >= bars.length) return null;
  if (endIdx <= startIdx) return null;

  const entryBar = bars[startIdx];
  const lastBar = bars[endIdx];
  const entryRawPrice =
    options.entryPriceMode === 'open' && entryBar.rawOpen > 0
      ? entryBar.rawOpen
      : entryBar.rawClose;
  if (entryRawPrice <= 0) return null;

  const comm = 0.00015;
  const stamp = 0.0005;
  const dailyMmf = options.enableMmfYield ? 0.02 / 252 : 0;

  const initBaseShares = Math.max(0, floorLots(options.initBaseShares));
  const unitShares = Math.max(100, floorLots(options.unitShares));
  const initBaseGross = initBaseShares * entryRawPrice;
  const initBaseFee = initBaseShares > 0 ? Math.max(5, initBaseGross * comm) : 0;
  const initBaseCost = initBaseGross + initBaseFee;
  const initCash = Math.max(0, options.initCash);
  const initialCapital = initBaseCost + initCash;
  if (initialCapital <= 0) return null;

  const localCashFloor = Math.max(0, options.cashFloor);

  // Strategy state
  let baseShares = initBaseShares;
  let tShares = 0;
  let tCost = 0;
  let tier = 0;
  let cash = initCash;
  let waveHigh = entryBar.rawHigh > 0 ? entryBar.rawHigh : entryRawPrice;
  let bearApplied = entryBar.isBearMa60;
  let locked = buildLadderLevels(waveHigh, params.steps, bearApplied ? params.bearMult : 1.0);

  // Cumulative telemetry
  let totalDividends = 0;
  let totalMmfInterest = 0;
  let totalFees = initBaseFee;
  let realizedTPnl = 0;
  let buyCount = 0;
  const tierBuyCounts: [number, number, number, number] = [0, 0, 0, 0];
  let maxTierReached = 0;
  let minCash = initCash;
  let cashFloorHit = initCash < localCashFloor;
  let shallowSellCount = 0;
  let deepKeepCount = 0;
  let floorSellCount = 0;
  let r4BuyCount = 0;
  let r4SellCount = 0;
  let dividendCount = 0;
  let extraBaseSharesFromKeep = 0;

  // Buy & Hold benchmark: 100% of initialCapital invested at entryRawPrice (with cash dividends credited)
  const bhBuyFee = Math.max(5, (initialCapital / (1 + comm)) * comm);
  const bhShares = Math.max(0, (initialCapital - bhBuyFee) / entryRawPrice);
  let bhCash = 0;

  const trades: BacktestTradeRow[] = [];
  const equityCurve: BacktestEquityPoint[] = [];

  const startEquity = cash + baseShares * entryBar.rawClose;
  const startBhEquity = bhCash + bhShares * entryBar.rawClose;

  trades.push({
    id: `init-${entryBar.time}`,
    date: entryBar.time,
    kind: 'INIT_BASE',
    badge: '建底仓',
    title: `按${options.entryPriceMode === 'open' ? '开盘价' : '收盘价'}建立初始底仓`,
    price: round2(entryRawPrice),
    shares: initBaseShares,
    amount: round2(initBaseGross),
    fee: round2(initBaseFee),
    realizedPnl: null,
    baseSharesAfter: baseShares,
    tSharesAfter: 0,
    cashAfter: round2(cash),
    equityAfter: round2(startEquity),
    detail: `底仓 ${initBaseShares} 股 + 初始现金池 ${(initCash / 10000).toFixed(2)} 万（总投入 ${(initialCapital / 10000).toFixed(2)} 万）`,
  });

  let peakEquity = startEquity;
  let peakDate = entryBar.time;
  let maxDd = 0;
  let ddPeakDate = entryBar.time;
  let ddTroughDate = entryBar.time;

  let bhPeakEquity = startBhEquity;
  let bhMaxDd = 0;

  equityCurve.push({
    time: entryBar.time,
    strategyEquity: round2(startEquity),
    bhEquity: round2(startBhEquity),
    strategyReturnPct: round2(((startEquity - initialCapital) / initialCapital) * 100),
    bhReturnPct: round2(((startBhEquity - initialCapital) / initialCapital) * 100),
    drawdownPct: 0,
    eventKind: 'INIT_BASE',
  });

  for (let i = startIdx + 1; i <= endIdx; i++) {
    const row = bars[i];
    const prev = bars[i - 1];
    const o = row.rawOpen;
    const h = row.rawHigh;
    const l = row.rawLow;
    const c = row.rawClose;
    const div = row.div;
    let dayEvent: BacktestTradeKind | undefined;

    // 1. Idle cash MMF yield
    if (dailyMmf > 0 && cash > 0) {
      const mmfGain = cash * dailyMmf;
      cash += mmfGain;
      totalMmfInterest += mmfGain;
    }

    // 2. Ex-dividend cash credit & ladder drop
    if (div > 0) {
      const holdingShares = baseShares + tShares;
      if (holdingShares > 0) {
        const divCash = holdingShares * div;
        cash += divCash;
        totalDividends += divCash;
        dividendCount++;
        dayEvent = 'DIVIDEND';
        trades.push({
          id: `div-${row.time}`,
          date: row.time,
          kind: 'DIVIDEND',
          badge: '分红',
          title: '除息现金分红到账',
          price: round2(div),
          shares: holdingShares,
          amount: round2(divCash),
          fee: 0,
          realizedPnl: round2(divCash),
          baseSharesAfter: baseShares,
          tSharesAfter: tShares,
          cashAfter: round2(cash),
          equityAfter: round2(cash + holdingShares * c),
          detail: `每股派息 ${div.toFixed(3)} 元 × ${holdingShares} 股，挂单线同步等额下移`,
        });
      }
      if (bhShares > 0) {
        bhCash += bhShares * div;
      }
      waveHigh = Math.max(0.01, waveHigh - div);
      locked = [
        Math.max(0.01, locked[0] - div),
        Math.max(0.01, locked[1] - div),
        Math.max(0.01, locked[2] - div),
        Math.max(0.01, locked[3] - div),
      ];
      if (tShares > 0) {
        tCost = Math.max(0, tCost - tShares * div);
      }
    }

    // 3. R4-Reserve Dividend Yield Cycle Base-Position Rebalance (deducting in-flight rescue bullets)
    if (options.enableR4 && prev.dy > 0) {
      const curTotPrev = cash + (baseShares + tShares) * prev.rawClose;
      if (prev.dy >= params.dyR4Buy) {
        const targetVal = curTotPrev * 0.4;
        if (baseShares * o < targetVal * 0.85) {
          let reserved = 0;
          if (tier > 0 && tier < 4) {
            for (let k = tier; k < 4; k++) {
              reserved += locked[k] * unitShares * params.mults[k];
            }
          }
          const availCash = Math.max(0, cash - reserved);
          const maxAffordable = Math.max(0, availCash - 5) / (1 + comm);
          const needCash = Math.min(targetVal - baseShares * o, maxAffordable);
          const addShares = floorLots(needCash / o);
          const gross = addShares * o;
          if (addShares >= 100 && gross > 10000) {
            const fee = Math.max(5, gross * comm);
            if (availCash >= gross + fee) {
              baseShares += addShares;
              cash -= gross + fee;
              totalFees += fee;
              r4BuyCount++;
              dayEvent = 'B_R4';
              trades.push({
                id: `r4b-${row.time}`,
                date: row.time,
                kind: 'B_R4',
                badge: 'B·R4',
                title: 'R4-Reserve 深熊黄金坑加底仓',
                price: round2(o),
                shares: addShares,
                amount: round2(gross),
                fee: round2(fee),
                realizedPnl: null,
                baseSharesAfter: baseShares,
                tSharesAfter: tShares,
                cashAfter: round2(cash),
                equityAfter: round2(cash + (baseShares + tShares) * c),
                detail: `前日股息率 ${(prev.dy * 100).toFixed(2)}% ≥ ${(params.dyR4Buy * 100).toFixed(1)}%，扣除在途马丁救命子弹预留后推高底仓向 40% 靠拢`,
              });
            }
          }
        }
      } else if (prev.dy < params.dyR4Sell) {
        const targetVal = curTotPrev * 0.15;
        if (baseShares * o > targetVal * 1.15) {
          const trimShares = Math.min(baseShares, floorLots((baseShares * o - targetVal) / o));
          const gross = trimShares * o;
          if (trimShares >= 100 && gross > 10000) {
            const fee = Math.max(5, gross * comm) + gross * stamp;
            baseShares -= trimShares;
            cash += gross - fee;
            totalFees += fee;
            r4SellCount++;
            dayEvent = 'S_R4';
            trades.push({
              id: `r4s-${row.time}`,
              date: row.time,
              kind: 'S_R4',
              badge: 'S·R4',
              title: 'R4 估值过热减底仓',
              price: round2(o),
              shares: trimShares,
              amount: round2(gross),
              fee: round2(fee),
              realizedPnl: null,
              baseSharesAfter: baseShares,
              tSharesAfter: tShares,
              cashAfter: round2(cash),
              equityAfter: round2(cash + (baseShares + tShares) * c),
              detail: `前日股息率 ${(prev.dy * 100).toFixed(2)}% < ${(params.dyR4Sell * 100).toFixed(1)}%，开盘价主动减底仓落袋`,
            });
          }
        }
      }
    }

    // 4. MA60 Bear Circuit Breaker
    const isBearMa60 = prev.isBearMa60;
    if (isBearMa60 && !bearApplied) {
      bearApplied = true;
      if (tier === 0) {
        locked = buildLadderLevels(waveHigh, params.steps, params.bearMult);
      } else {
        let anc = locked[tier - 1];
        const nextLocked: [number, number, number, number] = [...locked];
        for (let k = tier; k < 4; k++) {
          anc = anc * (1 - params.steps[k] * params.bearMult);
          nextLocked[k] = anc;
        }
        locked = nextLocked;
      }
    }

    // 5. T+1 Sell Take-Profit
    const sellable = tShares;
    let soldToday = false;
    if (sellable > 0) {
      const avgCost = tCost / sellable;
      const tp = tier <= 2 ? params.tpShallow : params.tpDeep;
      const targetSell = avgCost * (1 + tp);
      if (h >= targetSell) {
        const fill = Math.max(o, targetSell);
        const doKeep = tier >= 3 && cash >= localCashFloor;

        if (!doKeep) {
          const gross = sellable * fill;
          const fee = Math.max(5, gross * comm) + gross * stamp;
          const net = gross - fee;
          const pnl = net - tCost;
          cash += net;
          totalFees += fee;
          realizedTPnl += pnl;

          const isFloor = tier >= 3;
          if (isFloor) floorSellCount++;
          else shallowSellCount++;

          const kind: BacktestTradeKind = isFloor ? 'S_FLOOR' : 'S_SHALLOW';
          dayEvent = kind;
          trades.push({
            id: `sell-${row.time}`,
            date: row.time,
            kind,
            badge: isFloor ? 'S·全卖' : 'S全卖',
            title: isFloor ? `S5-Pro L${tier} 红线全卖回血` : `S5-Pro L${tier} 浅T止盈`,
            price: round2(fill),
            shares: sellable,
            amount: round2(gross),
            fee: round2(fee),
            realizedPnl: round2(pnl),
            baseSharesAfter: baseShares,
            tSharesAfter: 0,
            cashAfter: round2(cash),
            equityAfter: round2(cash + baseShares * c),
            detail: `触及 T 均价 ${avgCost.toFixed(2)} × +${(tp * 100).toFixed(0)}%，${isFloor ? '现金低于保护红线触发 100% 全卖回血' : '100% 全卖复位'}`,
          });
        } else {
          // 卖三留一: keep ~25% in 100-share lots, sell remainder (~75%)
          const keepQty = Math.max(100, floorLots(sellable * 0.25));
          const sellQty = Math.max(0, sellable - keepQty);
          const gross = sellQty * fill;
          const fee = sellQty > 0 ? Math.max(5, gross * comm) + gross * stamp : 0;
          const net = gross - fee;
          const soldCostBasis = tCost * (sellQty / sellable);
          const pnl = net - soldCostBasis;

          cash += net;
          baseShares += keepQty;
          extraBaseSharesFromKeep += keepQty;
          totalFees += fee;
          realizedTPnl += pnl;
          deepKeepCount++;
          dayEvent = 'S_KEEP1';

          trades.push({
            id: `keep-${row.time}`,
            date: row.time,
            kind: 'S_KEEP1',
            badge: 'S·留1',
            title: `S5-Pro L${tier} 深T卖三留一`,
            price: round2(fill),
            shares: sellQty,
            amount: round2(gross),
            fee: round2(fee),
            realizedPnl: round2(pnl),
            baseSharesAfter: baseShares,
            tSharesAfter: 0,
            cashAfter: round2(cash),
            equityAfter: round2(cash + baseShares * c),
            detail: `触及 T 均价 ${avgCost.toFixed(2)} × +${(tp * 100).toFixed(0)}%，卖 ${sellQty} 股回笼现金，留 ${keepQty} 股永久转底仓`,
          });
        }

        tShares = 0;
        tCost = 0;
        tier = 0;
        bearApplied = isBearMa60;
        waveHigh = h;
        const m = isBearMa60 ? params.bearMult : 1.0;
        locked = buildLadderLevels(h, params.steps, m);
        soldToday = true;
      }
    }

    // 6. Buy Ladder Execution (max 1 tier/day, DY >= 4% gate for L3/L4)
    if (!soldToday) {
      const maxTier = prev.dy >= params.dyGateDeep ? 4 : 2;
      if (tier < maxTier && l <= locked[tier]) {
        const fill = Math.min(o, locked[tier]);
        const targetShares = unitShares * params.mults[tier];
        const gross = targetShares * fill;
        const fee = Math.max(5, gross * comm);
        if (cash >= gross + fee) {
          cash -= gross + fee;
          tShares += targetShares;
          tCost += gross + fee;
          totalFees += fee;
          tier += 1;
          buyCount++;
          if (tier >= 1 && tier <= 4) {
            tierBuyCounts[tier - 1] += 1;
            if (tier > maxTierReached) maxTierReached = tier;
          }
          dayEvent = 'B_S5';

          trades.push({
            id: `buy-${row.time}-L${tier}`,
            date: row.time,
            kind: 'B_S5',
            badge: `B${tier}`,
            title: `S5-Pro L${tier} 限价买入`,
            price: round2(fill),
            shares: targetShares,
            amount: round2(gross),
            fee: round2(fee),
            realizedPnl: null,
            baseSharesAfter: baseShares,
            tSharesAfter: tShares,
            cashAfter: round2(cash),
            equityAfter: round2(cash + (baseShares + tShares) * c),
            detail: `触及 L${tier} 档位 ${locked[tier - 1].toFixed(2)}（${params.mults[tier - 1]}格 · ${isBearMa60 ? '熊市熔断×1.5' : '常规步长'}）`,
          });

          if (tier === 1) {
            const m = isBearMa60 ? params.bearMult : 1.0;
            const l2 = fill * (1 - params.steps[1] * m);
            const l3 = l2 * (1 - params.steps[2] * m);
            const l4 = l3 * (1 - params.steps[3] * m);
            locked = [fill, l2, l3, l4];
          }
        }
      }
    }

    // 7. End-of-day Unidirectional Ratchet (only when flat & new wave high)
    if (tier === 0 && h > waveHigh) {
      waveHigh = h;
      const m = isBearMa60 ? params.bearMult : 1.0;
      const cand = buildLadderLevels(h, params.steps, m);
      locked = [
        Math.max(locked[0], cand[0]),
        Math.max(locked[1], cand[1]),
        Math.max(locked[2], cand[2]),
        Math.max(locked[3], cand[3]),
      ];
    }

    // 8. Daily equity, cash stress & drawdown tracking
    if (cash < minCash) minCash = cash;
    if (cash < localCashFloor) cashFloorHit = true;

    const equity = cash + (baseShares + tShares) * c;
    const bhEquity = bhCash + bhShares * c;

    if (equity > peakEquity) {
      peakEquity = equity;
      peakDate = row.time;
    }
    const dd = peakEquity > 0 ? ((equity - peakEquity) / peakEquity) * 100 : 0;
    if (dd < maxDd) {
      maxDd = dd;
      ddPeakDate = peakDate;
      ddTroughDate = row.time;
    }

    if (bhEquity > bhPeakEquity) {
      bhPeakEquity = bhEquity;
    }
    const bhDd = bhPeakEquity > 0 ? ((bhEquity - bhPeakEquity) / bhPeakEquity) * 100 : 0;
    if (bhDd < bhMaxDd) {
      bhMaxDd = bhDd;
    }

    equityCurve.push({
      time: row.time,
      strategyEquity: round2(equity),
      bhEquity: round2(bhEquity),
      strategyReturnPct: round2(((equity - initialCapital) / initialCapital) * 100),
      bhReturnPct: round2(((bhEquity - initialCapital) / initialCapital) * 100),
      drawdownPct: round2(dd),
      eventKind: dayEvent,
    });
  }

  // Annualized Sharpe Ratio (risk-free = 2.0%/yr ≈ MMF baseline)
  const calcAnnualizedSharpe = (series: number[]): number | null => {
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
  };

  const sharpe = calcAnnualizedSharpe(equityCurve.map((pt) => pt.strategyEquity));
  const bhSharpe = calcAnnualizedSharpe(equityCurve.map((pt) => pt.bhEquity));
  const maxCashUsed = Math.max(0, initCash - minCash);

  const finalBaseValue = baseShares * lastBar.rawClose;
  const finalTValue = tShares * lastBar.rawClose;
  const finalEquity = cash + finalBaseValue + finalTValue;
  const netProfit = finalEquity - initialCapital;
  const totalReturnPct = (netProfit / initialCapital) * 100;

  const bhFinalEquity = bhCash + bhShares * lastBar.rawClose;
  const bhNetProfit = bhFinalEquity - initialCapital;
  const bhReturnPct = (bhNetProfit / initialCapital) * 100;

  const tradingDays = Math.max(1, endIdx - startIdx);
  const calendarDays = Math.max(
    1,
    Math.round((parseDateMs(lastBar.time) - parseDateMs(entryBar.time)) / 86_400_000),
  );
  const years = calendarDays / 365;
  const annualizedReturnPct =
    tradingDays >= 20 && finalEquity > 0
      ? (Math.pow(finalEquity / initialCapital, 1 / Math.max(years, 0.05)) - 1) * 100
      : null;
  const bhAnnualizedReturnPct =
    tradingDays >= 20 && bhFinalEquity > 0
      ? (Math.pow(bhFinalEquity / initialCapital, 1 / Math.max(years, 0.05)) - 1) * 100
      : null;

  return {
    entryDate: entryBar.time,
    endDate: lastBar.time,
    entryRawPrice: round2(entryRawPrice),
    endRawPrice: round2(lastBar.rawClose),
    entryDy: entryBar.dy,
    entryPb: entryBar.pb,
    tradingDays,
    calendarDays,
    ma60WarmupPartial: entryBar.ma60 === null,

    initialCapital: round2(initialCapital),
    initBaseCost: round2(initBaseCost),
    initCash: round2(initCash),
    finalEquity: round2(finalEquity),
    netProfit: round2(netProfit),
    totalReturnPct: round2(totalReturnPct),
    annualizedReturnPct: annualizedReturnPct !== null ? round2(annualizedReturnPct) : null,
    maxDrawdownPct: round2(maxDd),
    maxDrawdownPeakDate: ddPeakDate,
    maxDrawdownTroughDate: ddTroughDate,

    bhFinalEquity: round2(bhFinalEquity),
    bhNetProfit: round2(bhNetProfit),
    bhReturnPct: round2(bhReturnPct),
    bhAnnualizedReturnPct: bhAnnualizedReturnPct !== null ? round2(bhAnnualizedReturnPct) : null,
    bhMaxDrawdownPct: round2(bhMaxDd),
    alphaReturnPct: round2(totalReturnPct - bhReturnPct),
    drawdownSavedPct: round2(Math.abs(bhMaxDd) - Math.abs(maxDd)),

    totalDividends: round2(totalDividends),
    totalMmfInterest: round2(totalMmfInterest),
    totalFees: round2(totalFees),
    realizedTPnl: round2(realizedTPnl),

    buyCount,
    tierBuyCounts,
    maxTierReached,
    shallowSellCount,
    deepKeepCount,
    floorSellCount,
    r4BuyCount,
    r4SellCount,
    dividendCount,

    sharpe,
    bhSharpe,
    minCash: round2(minCash),
    maxCashUsed: round2(maxCashUsed),
    cashFloorHit,

    initBaseShares,
    finalBaseShares: baseShares,
    finalTShares: tShares,
    finalCash: round2(cash),
    finalBaseValue: round2(finalBaseValue),
    finalTValue: round2(finalTValue),
    extraBaseSharesFromKeep,

    equityCurve,
    trades,
  };
}
