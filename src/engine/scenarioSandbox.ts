import type { StockAnalysis, StrategyParams } from '../types/stock';
import { buildLadderLevels } from './s5ProR4';

export type ScenarioScope = 'single' | 'portfolio';

export type ScenarioPathShape = 'step_down' | 'v_shape' | 'w_bottom' | 'wave' | 'shock';

export type ScenarioPresetId =
  | 'slow_bleed_25'
  | 'flash_crash_30'
  | 'deep_bear_40'
  | 'sideways_wave'
  | 'bull_rally_40'
  | 'custom';

export interface ScenarioConfig {
  scope: ScenarioScope;
  presetId: ScenarioPresetId;
  /** Primary target move % (e.g. -25 means -25% drawdown; +40 means +40% rally; in 'wave' mode sets ±amplitude) */
  phase1Pct: number;
  /** Secondary phase move % measured from phase 1 bottom/peak (e.g. +15 means bounce +15% off the trough) */
  phase2Pct: number;
  pathShape: ScenarioPathShape;
  horizonDays: number;
  simulateBearBreaker: boolean;
  enableR4Reserve: boolean;
  includeDividends: boolean;
}

export interface ScenarioPreset {
  id: Exclude<ScenarioPresetId, 'custom'>;
  label: string;
  shortLabel: string;
  description: string;
  phase1Pct: number;
  phase2Pct: number;
  pathShape: ScenarioPathShape;
  horizonDays: number;
}

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 'slow_bleed_25',
    label: '阴跌 25%（半年压测）',
    shortLabel: '阴跌 -25%',
    description: '120 个交易日阶梯阴跌 25%，验证现金池是否撑得住、摊薄均价与回本门槛',
    phase1Pct: -25,
    phase2Pct: 0,
    pathShape: 'step_down',
    horizonDays: 120,
  },
  {
    id: 'flash_crash_30',
    label: '急跌 30% + V反',
    shortLabel: '闪崩 -30% V反',
    description: '前半程快速深跌 30% 触发深档与熔断，后半程从低点反弹 +25% 检验止盈与卖三留一',
    phase1Pct: -30,
    phase2Pct: 25,
    pathShape: 'v_shape',
    horizonDays: 120,
  },
  {
    id: 'deep_bear_40',
    label: '极端深熊 40%（2021 级）',
    shortLabel: '深熊 -40%',
    description: '180 个交易日双底深跌 40%，极限考验 L4 档、R4 黄金坑预留机制与子弹底线',
    phase1Pct: -40,
    phase2Pct: 0,
    pathShape: 'w_bottom',
    horizonDays: 180,
  },
  {
    id: 'sideways_wave',
    label: '箱体宽幅震荡 ±12%',
    shortLabel: '箱体 ±12%',
    description: '120 个交易日 3 轮上下震荡原地踏步，检验高频宽漏斗做 T 差价增益',
    phase1Pct: -12,
    phase2Pct: 0,
    pathShape: 'wave',
    horizonDays: 120,
  },
  {
    id: 'bull_rally_40',
    label: '估值修复牛市 +40%',
    shortLabel: '牛市 +40%',
    description: '120 个交易日趋势上涨 40%，检验单向棘轮上移与 R4 过热（DY < 3.2%）主动落袋',
    phase1Pct: 40,
    phase2Pct: 0,
    pathShape: 'step_down',
    horizonDays: 120,
  },
];

export const DEFAULT_SCENARIO_CONFIG: ScenarioConfig = {
  scope: 'single',
  presetId: 'slow_bleed_25',
  phase1Pct: -25,
  phase2Pct: 0,
  pathShape: 'step_down',
  horizonDays: 120,
  simulateBearBreaker: true,
  enableR4Reserve: true,
  includeDividends: true,
};

export type SandboxEventKind =
  | 'B_S5'
  | 'S_SHALLOW'
  | 'S_KEEP1'
  | 'S_FLOOR'
  | 'B_R4'
  | 'S_R4'
  | 'DIVIDEND'
  | 'BEAR_ON'
  | 'SHORTFALL';

export interface SandboxEvent {
  id: string;
  day: number;
  code: string;
  name: string;
  kind: SandboxEventKind;
  badge: string;
  price: number;
  dyPct: number;
  shares: number;
  amount: number;
  tAvgAfter: number | null;
  cashAfter: number;
  detail: string;
}

export interface SandboxDayPoint {
  day: number;
  pricePct: number;
  primaryPrice: number;
  primaryDyPct: number;
  primaryTier: number;
  primaryTAvgCost: number | null;
  primarySellTarget: number | null;
  cash: number;
  strategyEquity: number;
  holdEquity: number;
  strategyReturnPct: number;
  holdReturnPct: number;
  eventKind: SandboxEventKind | null;
  eventBadge: string | null;
}

export interface SandboxStockSnapshot {
  code: string;
  name: string;
  startPrice: number;
  endPrice: number;
  priceChangePct: number;
  endDyPct: number;
  startBaseShares: number;
  startTShares: number;
  endBaseShares: number;
  endTShares: number;
  extraBaseFromKeep: number;
  endTier: number;
  maxTierHit: number;
  tAvgCost: number | null;
  nextSellPrice: number | null;
  reboundToTPct: number | null;
  buyCount: number;
  sellCount: number;
  r4Count: number;
  cashSpentNet: number;
  dividendsReceived: number;
  annualDividendAtEnd: number;
  shortfallCount: number;
  maxShortfall: number;
  isBearAtEnd: boolean;
}

export type SurvivalVerdict = 'safe' | 'floor_breach' | 'exhausted';

export interface ScenarioResult {
  config: ScenarioConfig;
  primaryCode: string;
  primaryName: string;
  stockCount: number;

  // Cash survival scorecard
  survivalVerdict: SurvivalVerdict;
  startCash: number;
  cashFloor: number;
  minCash: number;
  minCashDay: number;
  endCash: number;
  peakCashUsed: number;
  cashFloorHit: boolean;
  cashExhausted: boolean;
  cashShortfallMax: number;
  shortfallEventCount: number;

  // Equity & comparison vs Hold-Only
  startEquity: number;
  strategyEndEquity: number;
  strategyReturnPct: number;
  strategyMaxDdPct: number;
  holdEndEquity: number;
  holdReturnPct: number;
  holdMaxDdPct: number;
  excessReturnPct: number;
  drawdownSavedPct: number;

  // Breakeven & dilution answers
  portfolioBreakevenReboundPct: number;
  holdBreakevenReboundPct: number;
  breakevenAdvantagePct: number;
  primaryBreakevenPrice: number | null;
  primaryEndPrice: number;
  primaryStartPrice: number;
  primaryTAvgCost: number | null;
  primaryNextSellPrice: number | null;
  primaryReboundToTPct: number | null;
  primaryEndDyPct: number;
  totalAnnualDividendAtEnd: number;
  totalDividendsReceived: number;

  // Activity stats
  maxTierHitOverall: number;
  totalBuyCount: number;
  totalSellCount: number;
  totalR4Count: number;
  totalExtraBaseFromKeep: number;
  realizedTPnl: number;

  stockSnapshots: SandboxStockSnapshot[];
  timeline: SandboxDayPoint[];
  events: SandboxEvent[];
}

interface SyntheticDayBar {
  day: number;
  openMult: number;
  highMult: number;
  lowMult: number;
  closeMult: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Generates a deterministic synthetic price multiplier path (day 0 = 1.0)
 * with realistic intraday high/low envelopes so limit fills trigger cleanly.
 */
export function generateSyntheticPath(config: Pick<ScenarioConfig, 'phase1Pct' | 'phase2Pct' | 'pathShape' | 'horizonDays'>): SyntheticDayBar[] {
  const days = Math.max(10, Math.min(360, Math.round(config.horizonDays)));
  const m1 = Math.max(0.25, 1 + config.phase1Pct / 100);
  const m2 = Math.max(0.25, m1 * (1 + config.phase2Pct / 100));
  const hasPhase2 = Math.abs(config.phase2Pct) >= 0.01;

  const closes: number[] = new Array(days + 1).fill(1.0);

  for (let d = 1; d <= days; d++) {
    const t = d / days;
    let c = 1.0;

    if (config.pathShape === 'wave') {
      const amp = Math.max(0.05, Math.min(0.35, Math.abs(config.phase1Pct) / 100));
      const driftTarget = Math.max(0.4, 1 + config.phase2Pct / 100);
      const baseTrend = 1 + (driftTarget - 1) * t;
      // 3 full oscillations starting downward (so L1/L2 get tested first, then bounce to take profit)
      const wave = -Math.sin(t * Math.PI * 6) * amp;
      c = Math.max(0.25, baseTrend + wave);
    } else if (config.pathShape === 'shock') {
      const split = hasPhase2 ? 0.28 : 0.35;
      if (t <= split) {
        const u = t / split;
        // Steep front-loaded move
        const eased = 1 - Math.pow(1 - u, 1.8);
        c = 1 + (m1 - 1) * eased;
      } else {
        const u = (t - split) / (1 - split);
        const ripple = Math.sin(u * Math.PI * 3) * 0.014 * Math.sin(u * Math.PI);
        c = hasPhase2 ? m1 + (m2 - m1) * u + ripple : m1 + ripple;
      }
    } else if (config.pathShape === 'v_shape') {
      const split = hasPhase2 ? 0.45 : 0.72;
      if (t <= split) {
        const u = t / split;
        const ripple = Math.sin(u * Math.PI * 3) * 0.012 * Math.sin(u * Math.PI);
        c = 1 + (m1 - 1) * u + ripple;
      } else {
        const u = (t - split) / (1 - split);
        const ripple = Math.sin(u * Math.PI * 2) * 0.012 * Math.sin(u * Math.PI);
        const targetEnd = hasPhase2 ? m2 : m1;
        c = m1 + (targetEnd - m1) * u + ripple;
      }
    } else if (config.pathShape === 'w_bottom') {
      // 0..0.35: drop to m1; 0.35..0.55: bounce 40% back toward 1.0; 0.55..0.75: retest m1; 0.75..1.0: move to m2
      const bounceMid = m1 + (1 - m1) * 0.42;
      if (t <= 0.35) {
        const u = t / 0.35;
        c = 1 + (m1 - 1) * u + Math.sin(u * Math.PI * 2) * 0.01 * Math.sin(u * Math.PI);
      } else if (t <= 0.55) {
        const u = (t - 0.35) / 0.2;
        c = m1 + (bounceMid - m1) * u;
      } else if (t <= 0.75) {
        const u = (t - 0.55) / 0.2;
        c = bounceMid + (m1 - bounceMid) * u;
      } else {
        const u = (t - 0.75) / 0.25;
        const targetEnd = hasPhase2 ? m2 : m1;
        c = m1 + (targetEnd - m1) * u;
      }
    } else {
      // 'step_down' (natural terraced drift with mild pullbacks/bounces)
      if (!hasPhase2) {
        const ripple = Math.sin(t * Math.PI * 5) * 0.016 * Math.sin(t * Math.PI);
        c = 1 + (m1 - 1) * t + ripple;
      } else {
        const split = 0.6;
        if (t <= split) {
          const u = t / split;
          const ripple = Math.sin(u * Math.PI * 3) * 0.014 * Math.sin(u * Math.PI);
          c = 1 + (m1 - 1) * u + ripple;
        } else {
          const u = (t - split) / (1 - split);
          const ripple = Math.sin(u * Math.PI * 2) * 0.012 * Math.sin(u * Math.PI);
          c = m1 + (m2 - m1) * u + ripple;
        }
      }
    }

    closes[d] = Math.max(0.22, c);
  }

  // Pin final close exactly to expected endpoint (for wave, driftTarget)
  closes[days] =
    config.pathShape === 'wave'
      ? Math.max(0.25, 1 + config.phase2Pct / 100)
      : Math.max(0.25, hasPhase2 ? m2 : m1);

  const out: SyntheticDayBar[] = [
    { day: 0, openMult: 1, highMult: 1, lowMult: 1, closeMult: 1 },
  ];

  for (let d = 1; d <= days; d++) {
    const o = closes[d - 1];
    const c = closes[d];
    const h = Math.max(o, c) * 1.008;
    const l = Math.max(0.2, Math.min(o, c) * 0.992);
    out.push({ day: d, openMult: o, highMult: h, lowMult: l, closeMult: c });
  }

  return out;
}

interface SimStockState {
  code: string;
  name: string;
  p0: number;
  divTtm: number;
  divsPerYear: number;
  unitShares: number;
  startBaseShares: number;
  startTShares: number;
  baseShares: number;
  tShares: number;
  tCost: number;
  tier: number;
  maxTierHit: number;
  waveHigh: number;
  locked: [number, number, number, number];
  bearApplied: boolean;
  isBearMa60: boolean;
  /** Rolling history of price-continuous closes for true 60-day SMA + slope */
  maHistory: number[];
  prevMa60: number | null;
  bhShares: number;
  buyCount: number;
  sellCount: number;
  r4Count: number;
  extraBaseFromKeep: number;
  cashSpentNet: number;
  dividendsReceived: number;
  shortfallCount: number;
  maxShortfall: number;
  warnedShortfallTiers: Set<number>;
}

function calcSmaTail(arr: number[], period: number): number | null {
  if (arr.length < period) return null;
  let sum = 0;
  for (let i = arr.length - period; i < arr.length; i++) {
    sum += arr[i];
  }
  return sum / period;
}

function buildInitialStockState(analysis: StockAnalysis): SimStockState {
  const { position, orderPlan, dailyBars } = analysis;
  const p0 = Math.max(0.01, orderPlan.lastPrice);
  const lastQfq = dailyBars.length > 0 ? dailyBars[dailyBars.length - 1].close : p0;
  const scale = lastQfq > 0 ? p0 / lastQfq : 1;

  // Build continuous 61-bar close history scaled to current live raw price space
  const maHistory =
    dailyBars.length > 0
      ? dailyBars.slice(-61).map((b) => Math.max(0.01, b.close * scale))
      : [p0];
  if (maHistory.length > 0) {
    maHistory[maHistory.length - 1] = p0;
  }

  const prevMa60 =
    maHistory.length >= 61
      ? calcSmaTail(maHistory.slice(0, maHistory.length - 1), 60)
      : calcSmaTail(maHistory, 60);

  const tShares = Math.max(0, position.tShares);
  const tCost = tShares > 0 && position.tAvgCost > 0 ? tShares * position.tAvgCost : 0;

  return {
    code: position.code,
    name: position.name,
    p0,
    divTtm: Math.max(0, orderPlan.divTtm),
    divsPerYear: Math.max(1, orderPlan.divsPerYearUsed ?? 2),
    unitShares: Math.max(100, Math.round(position.unitShares / 100) * 100),
    startBaseShares: position.baseShares,
    startTShares: tShares,
    baseShares: position.baseShares,
    tShares,
    tCost,
    tier: position.tier,
    maxTierHit: position.tier,
    waveHigh: orderPlan.anchorHigh,
    locked: [...orderPlan.levels] as [number, number, number, number],
    bearApplied: orderPlan.isBearMa60,
    isBearMa60: orderPlan.isBearMa60,
    maHistory,
    prevMa60,
    bhShares: position.baseShares + tShares,
    buyCount: 0,
    sellCount: 0,
    r4Count: 0,
    extraBaseFromKeep: 0,
    cashSpentNet: 0,
    dividendsReceived: 0,
    shortfallCount: 0,
    maxShortfall: 0,
    warnedShortfallTiers: new Set<number>(),
  };
}

function computeReservedRescueForAll(
  states: SimStockState[],
  params: StrategyParams,
): number {
  let total = 0;
  for (const st of states) {
    if (st.tier > 0 && st.tier < 4) {
      for (let k = st.tier; k < 4; k++) {
        total += st.locked[k] * st.unitShares * params.mults[k];
      }
    }
  }
  return total;
}

/**
 * Forward What-If Scenario Sandbox Simulator starting from the user's ACTUAL live holdings,
 * locked ladder levels, and shared cash pool. Supports both single-stock and full-portfolio
 * correlated stress testing under exact S5-Pro × R4-Reserve rules.
 */
export function runScenarioSandbox(
  analyses: StockAnalysis[],
  primaryCode: string,
  params: StrategyParams,
  sharedCash: number,
  cashFloor: number,
  config: ScenarioConfig,
): ScenarioResult | null {
  if (analyses.length === 0) return null;

  const primaryAnalysis =
    analyses.find((a) => a.position.code === primaryCode) ?? analyses[0];

  const activeAnalyses =
    config.scope === 'portfolio' ? analyses : [primaryAnalysis];

  const states = activeAnalyses.map(buildInitialStockState);
  const primaryState =
    states.find((s) => s.code === primaryAnalysis.position.code) ?? states[0];

  const path = generateSyntheticPath(config);
  const comm = 0.00015;
  const stamp = 0.0005;
  const dailyMmf = 0.02 / 252;

  const startCash = Math.max(0, sharedCash);
  let cash = startCash;
  let bhCash = startCash;

  const startStockEquity = states.reduce(
    (sum, s) => sum + (s.startBaseShares + s.startTShares) * s.p0,
    0,
  );
  const startEquity = Math.max(1, startCash + startStockEquity);

  let minCash = cash;
  let minCashDay = 0;
  let cashFloorHit = cash < cashFloor;
  let cashShortfallMax = 0;
  let shortfallEventCount = 0;

  let peakEquity = startEquity;
  let maxDdPct = 0;
  let bhPeakEquity = startEquity;
  let bhMaxDdPct = 0;
  let realizedTPnl = 0;
  let totalDividendsReceived = 0;

  const events: SandboxEvent[] = [];
  const timeline: SandboxDayPoint[] = [
    {
      day: 0,
      pricePct: 0,
      primaryPrice: round2(primaryState.p0),
      primaryDyPct: primaryState.p0 > 0 ? round2((primaryState.divTtm / primaryState.p0) * 100) : 0,
      primaryTier: primaryState.tier,
      primaryTAvgCost:
        primaryState.tShares > 0 ? round2(primaryState.tCost / primaryState.tShares) : null,
      primarySellTarget:
        primaryState.tShares > 0
          ? round2(
              (primaryState.tCost / primaryState.tShares) *
                (1 + (primaryState.tier <= 2 ? params.tpShallow : params.tpDeep)),
            )
          : null,
      cash: round2(cash),
      strategyEquity: round2(startEquity),
      holdEquity: round2(startEquity),
      strategyReturnPct: 0,
      holdReturnPct: 0,
      eventKind: null,
      eventBadge: null,
    },
  ];

  // Schedule deterministic future dividend ex-dates (e.g. day 63 & 189 for 2x/yr, day 126 for 1x/yr)
  const isDividendDay = (day: number, divsPerYear: number): boolean => {
    if (!config.includeDividends || day < 45) return false;
    if (divsPerYear >= 4) return day % 63 === 0;
    if (divsPerYear === 2) return day === 63 || day === 189 || day === 315;
    return day === 126 || day === 252;
  };

  for (let d = 1; d < path.length; d++) {
    const bar = path[d];
    let dayEventKind: SandboxEventKind | null = null;
    let dayEventBadge: string | null = null;

    const markDayEvent = (kind: SandboxEventKind, badge: string) => {
      // Prioritize actionable trade / warning events over dividend/bear notices on the chart dot
      const priority: Record<SandboxEventKind, number> = {
        SHORTFALL: 5,
        S_KEEP1: 4,
        S_FLOOR: 4,
        S_SHALLOW: 4,
        B_S5: 3,
        B_R4: 2,
        S_R4: 2,
        DIVIDEND: 1,
        BEAR_ON: 0,
      };
      if (!dayEventKind || priority[kind] >= priority[dayEventKind]) {
        dayEventKind = kind;
        dayEventBadge = badge;
      }
    };

    // Daily MMF interest on idle cash
    cash *= 1 + dailyMmf;
    bhCash *= 1 + dailyMmf;

    // 1. Optional projected dividend payouts (Rule #4)
    for (const st of states) {
      if (st.divTtm > 0 && isDividendDay(d, st.divsPerYear)) {
        const divPerShare = st.divTtm / st.divsPerYear;
        const stratDiv = (st.baseShares + st.tShares) * divPerShare;
        const bhDiv = st.bhShares * divPerShare;
        cash += stratDiv;
        bhCash += bhDiv;
        st.dividendsReceived += stratDiv;
        totalDividendsReceived += stratDiv;

        st.waveHigh = Math.max(0.01, st.waveHigh - divPerShare);
        st.locked = [
          Math.max(0.01, st.locked[0] - divPerShare),
          Math.max(0.01, st.locked[1] - divPerShare),
          Math.max(0.01, st.locked[2] - divPerShare),
          Math.max(0.01, st.locked[3] - divPerShare),
        ];
        if (st.tShares > 0) {
          st.tCost = Math.max(0, st.tCost - st.tShares * divPerShare);
        }

        const px = st.p0 * bar.closeMult;
        events.push({
          id: `div-${d}-${st.code}`,
          day: d,
          code: st.code,
          name: st.name,
          kind: 'DIVIDEND',
          badge: '分红',
          price: round2(px),
          dyPct: px > 0 ? round2((st.divTtm / px) * 100) : 0,
          shares: st.baseShares + st.tShares,
          amount: round2(stratDiv),
          tAvgAfter: st.tShares > 0 ? round2(st.tCost / st.tShares) : null,
          cashAfter: round2(cash),
          detail: `预计免税派息 ${divPerShare.toFixed(3)} 元/股，入账现金池 +${(stratDiv / 10000).toFixed(2)} 万，挂单同步下移`,
        });
        if (st.code === primaryState.code || config.scope === 'portfolio') {
          markDayEvent('DIVIDEND', '息');
        }
      }
    }

    // 2. R4-Reserve Macro Base-Position Rebalance (before S5 intraday fills, respecting rescue reserves!)
    if (config.enableR4Reserve) {
      const prevCloseMult = path[d - 1].closeMult;
      const portfolioEquityPrev =
        cash +
        states.reduce(
          (sum, st) => sum + (st.baseShares + st.tShares) * (st.p0 * prevCloseMult),
          0,
        );

      for (const st of states) {
        const prevPx = st.p0 * prevCloseMult;
        const openPx = st.p0 * bar.openMult;
        const prevDy = prevPx > 0 ? st.divTtm / prevPx : 0;

        if (prevDy >= params.dyR4Buy) {
          const targetVal = portfolioEquityPrev * 0.4;
          if (st.baseShares * openPx < targetVal * 0.85) {
            const reservedAll = computeReservedRescueForAll(states, params);
            const availCash = Math.max(0, cash - reservedAll);
            const addAmt = Math.min(targetVal - st.baseShares * openPx, availCash);
            if (addAmt >= 10000) {
              const qty = Math.floor(addAmt / (openPx * (1 + comm)) / 100) * 100;
              const gross = qty * openPx;
              const fee = Math.max(5, gross * comm);
              if (qty >= 100 && cash >= gross + fee) {
                cash -= gross + fee;
                st.baseShares += qty;
                st.r4Count += 1;
                st.cashSpentNet += gross + fee;
                events.push({
                  id: `r4b-${d}-${st.code}`,
                  day: d,
                  code: st.code,
                  name: st.name,
                  kind: 'B_R4',
                  badge: 'R4加仓',
                  price: round2(openPx),
                  dyPct: round2(prevDy * 100),
                  shares: qty,
                  amount: round2(gross),
                  tAvgAfter: st.tShares > 0 ? round2(st.tCost / st.tShares) : null,
                  cashAfter: round2(cash),
                  detail: `DY 升至 ${(prevDy * 100).toFixed(2)}% ≥ ${(params.dyR4Buy * 100).toFixed(1)}% 黄金坑，扣除在途救命子弹后增厚底仓 +${qty} 股`,
                });
                if (st.code === primaryState.code || config.scope === 'portfolio') {
                  markDayEvent('B_R4', 'R4买');
                }
              }
            }
          }
        } else if (prevDy > 0 && prevDy < params.dyR4Sell) {
          const targetVal = portfolioEquityPrev * 0.15;
          if (st.baseShares * openPx > targetVal * 1.15 && st.baseShares >= 100) {
            const excess = st.baseShares * openPx - targetVal;
            if (excess >= 10000) {
              const qty = Math.min(st.baseShares, Math.floor(excess / openPx / 100) * 100);
              if (qty >= 100) {
                const gross = qty * openPx;
                const fee = Math.max(5, gross * comm) + gross * stamp;
                cash += gross - fee;
                st.baseShares -= qty;
                st.r4Count += 1;
                st.cashSpentNet -= gross - fee;
                events.push({
                  id: `r4s-${d}-${st.code}`,
                  day: d,
                  code: st.code,
                  name: st.name,
                  kind: 'S_R4',
                  badge: 'R4减仓',
                  price: round2(openPx),
                  dyPct: round2(prevDy * 100),
                  shares: qty,
                  amount: round2(gross),
                  tAvgAfter: st.tShares > 0 ? round2(st.tCost / st.tShares) : null,
                  cashAfter: round2(cash),
                  detail: `DY 降至 ${(prevDy * 100).toFixed(2)}% < ${(params.dyR4Sell * 100).toFixed(1)}% 过热区，主动兑现底仓 -${qty} 股回笼 ${(gross / 10000).toFixed(2)} 万`,
                });
                if (st.code === primaryState.code || config.scope === 'portfolio') {
                  markDayEvent('S_R4', 'R4卖');
                }
              }
            }
          }
        }
      }
    }

    // 3. Per-stock S5-Pro Bear Breaker, Take-Profit Sell, Buy Ladder, and Ratchet
    for (const st of states) {
      const o = st.p0 * bar.openMult;
      const h = st.p0 * bar.highMult;
      const l = st.p0 * bar.lowMult;
      const c = st.p0 * bar.closeMult;
      const prevPx = st.p0 * path[d - 1].closeMult;
      const prevDy = prevPx > 0 ? st.divTtm / prevPx : 0;

      // Bear breaker check (based on yesterday's completed simulated MA60)
      if (config.simulateBearBreaker && st.isBearMa60 && !st.bearApplied) {
        for (let k = st.tier; k < 4; k++) {
          const prevRef = k === 0 ? st.waveHigh : st.locked[k - 1];
          st.locked[k] = prevRef * (1 - params.steps[k] * params.bearMult);
        }
        st.bearApplied = true;
        events.push({
          id: `bear-${d}-${st.code}`,
          day: d,
          code: st.code,
          name: st.name,
          kind: 'BEAR_ON',
          badge: '熔断×1.5',
          price: round2(o),
          dyPct: round2(prevDy * 100),
          shares: 0,
          amount: 0,
          tAvgAfter: st.tShares > 0 ? round2(st.tCost / st.tShares) : null,
          cashAfter: round2(cash),
          detail: `跌破向下 MA60，未成交档位步长一次性 ×${params.bearMult} 拉宽以防半山腰打光子弹`,
        });
      }

      // Take-profit Sell execution
      let soldToday = false;
      if (st.tShares > 0 && st.tCost > 0) {
        const avgCost = st.tCost / st.tShares;
        const tp = st.tier <= 2 ? params.tpShallow : params.tpDeep;
        const target = avgCost * (1 + tp);
        if (h >= target) {
          const fill = Math.max(o, target);
          let kind: SandboxEventKind = 'S_SHALLOW';
          let badge = 'S·复位';
          let sellQty = st.tShares;
          let keepQty = 0;

          if (st.tier >= 3 && cash >= cashFloor) {
            const candidate = Math.floor((st.tShares * 0.75) / 100) * 100;
            if (candidate >= 100 && candidate < st.tShares) {
              sellQty = candidate;
              keepQty = st.tShares - sellQty;
              kind = 'S_KEEP1';
              badge = 'S·留1';
            }
          } else if (st.tier >= 3 && cash < cashFloor) {
            kind = 'S_FLOOR';
            badge = 'S·红线';
          }

          const gross = sellQty * fill;
          const fee = Math.max(5, gross * comm) + gross * stamp;
          const pnl = gross - fee - avgCost * sellQty;
          cash += gross - fee;
          st.cashSpentNet -= gross - fee;
          realizedTPnl += pnl;
          st.sellCount += 1;
          if (keepQty > 0) {
            st.baseShares += keepQty;
            st.extraBaseFromKeep += keepQty;
          }

          const tierSold = st.tier;
          st.tShares = 0;
          st.tCost = 0;
          st.tier = 0;
          st.warnedShortfallTiers.clear();
          st.bearApplied = config.simulateBearBreaker && st.isBearMa60;
          st.waveHigh = h;
          const m = config.simulateBearBreaker && st.isBearMa60 ? params.bearMult : 1.0;
          st.locked = buildLadderLevels(h, params.steps, m);
          soldToday = true;

          events.push({
            id: `sell-${d}-${st.code}`,
            day: d,
            code: st.code,
            name: st.name,
            kind,
            badge,
            price: round2(fill),
            dyPct: fill > 0 ? round2((st.divTtm / fill) * 100) : 0,
            shares: sellQty,
            amount: round2(gross),
            tAvgAfter: null,
            cashAfter: round2(cash),
            detail:
              kind === 'S_KEEP1'
                ? `L${tierSold} 深T止盈 +${(tp * 100).toFixed(0)}%，卖 ${sellQty} 股回笼 ${(gross / 10000).toFixed(2)} 万，留 ${keepQty} 股永久转底仓`
                : kind === 'S_FLOOR'
                  ? `低于 ${(cashFloor / 10000).toFixed(0)} 万红线触发保护，L${tierSold} 止盈 100% 全卖 ${sellQty} 股回血`
                  : `L${tierSold} 浅T止盈 +${(tp * 100).toFixed(0)}%，全卖 ${sellQty} 股获利 +${Math.round(pnl)} 元并复位漏斗`,
          });
          if (st.code === primaryState.code || config.scope === 'portfolio') {
            markDayEvent(kind, badge);
          }
        }
      }

      // Buy Ladder Execution (max 1 tier/day per stock; DY >= 4% gate for L3/L4)
      if (!soldToday) {
        const maxTier = prevDy >= params.dyGateDeep ? 4 : 2;
        if (st.tier < maxTier && l <= st.locked[st.tier]) {
          const fill = Math.min(o, st.locked[st.tier]);
          const nextLv = st.tier + 1;
          const qty = st.unitShares * params.mults[st.tier];
          const gross = qty * fill;
          const fee = Math.max(5, gross * comm);

          if (cash >= gross + fee) {
            cash -= gross + fee;
            st.tShares += qty;
            st.tCost += gross + fee;
            st.tier = nextLv;
            if (nextLv > st.maxTierHit) st.maxTierHit = nextLv;
            st.buyCount += 1;
            st.cashSpentNet += gross + fee;

            if (st.tier === 1) {
              const m = config.simulateBearBreaker && st.isBearMa60 ? params.bearMult : 1.0;
              const l2 = fill * (1 - params.steps[1] * m);
              const l3 = l2 * (1 - params.steps[2] * m);
              const l4 = l3 * (1 - params.steps[3] * m);
              st.locked = [fill, l2, l3, l4];
            }

            const newAvg = st.tCost / st.tShares;
            events.push({
              id: `buy-${d}-${st.code}-L${nextLv}`,
              day: d,
              code: st.code,
              name: st.name,
              kind: 'B_S5',
              badge: `B-L${nextLv}`,
              price: round2(fill),
              dyPct: fill > 0 ? round2((st.divTtm / fill) * 100) : 0,
              shares: qty,
              amount: round2(gross),
              tAvgAfter: round2(newAvg),
              cashAfter: round2(cash),
              detail: `触及 L${nextLv} 档（${params.mults[nextLv - 1]}格 · ${qty}股），摊薄后 T 均价 ${newAvg.toFixed(2)} 元`,
            });
            if (st.code === primaryState.code || config.scope === 'portfolio') {
              markDayEvent('B_S5', `B${nextLv}`);
            }
          } else {
            // Cash exhausted — record explicit shortfall so user sees exact funding gap!
            const deficit = gross + fee - cash;
            if (deficit > cashShortfallMax) cashShortfallMax = deficit;
            if (deficit > st.maxShortfall) st.maxShortfall = deficit;
            if (!st.warnedShortfallTiers.has(nextLv)) {
              st.warnedShortfallTiers.add(nextLv);
              st.shortfallCount += 1;
              shortfallEventCount += 1;
              events.push({
                id: `short-${d}-${st.code}-L${nextLv}`,
                day: d,
                code: st.code,
                name: st.name,
                kind: 'SHORTFALL',
                badge: `缺子弹 L${nextLv}`,
                price: round2(fill),
                dyPct: fill > 0 ? round2((st.divTtm / fill) * 100) : 0,
                shares: qty,
                amount: round2(gross),
                tAvgAfter: st.tShares > 0 ? round2(st.tCost / st.tShares) : null,
                cashAfter: round2(cash),
                detail: `触发 B-L${nextLv} 需 ${(gross / 10000).toFixed(2)} 万，当前仅余 ${(cash / 10000).toFixed(2)} 万（资金缺口 ${(deficit / 10000).toFixed(2)} 万）`,
              });
              markDayEvent('SHORTFALL', '缺弹');
            }
          }
        }
      }

      // Unidirectional Ratchet (only when flat & new wave high)
      if (st.tier === 0 && h > st.waveHigh) {
        st.waveHigh = h;
        const m = config.simulateBearBreaker && st.isBearMa60 ? params.bearMult : 1.0;
        const cand = buildLadderLevels(h, params.steps, m);
        st.locked = [
          Math.max(st.locked[0], cand[0]),
          Math.max(st.locked[1], cand[1]),
          Math.max(st.locked[2], cand[2]),
          Math.max(st.locked[3], cand[3]),
        ];
      }

      // End-of-day MA60 update for next trading day
      st.maHistory.push(c);
      if (st.maHistory.length > 62) st.maHistory.shift();
      const curMa60 = calcSmaTail(st.maHistory, 60);
      if (curMa60 !== null && st.prevMa60 !== null) {
        st.isBearMa60 = c < curMa60 && curMa60 < st.prevMa60;
      }
      st.prevMa60 = curMa60;
    }

    // 4. End-of-day portfolio metrics & cash runway tracking
    if (cash < minCash) {
      minCash = cash;
      minCashDay = d;
    }
    if (cash < cashFloor) {
      cashFloorHit = true;
    }

    const stratEquity =
      cash +
      states.reduce(
        (sum, st) => sum + (st.baseShares + st.tShares) * (st.p0 * bar.closeMult),
        0,
      );
    const holdEquity =
      bhCash +
      states.reduce((sum, st) => sum + st.bhShares * (st.p0 * bar.closeMult), 0);

    if (stratEquity > peakEquity) peakEquity = stratEquity;
    const dd = peakEquity > 0 ? ((stratEquity - peakEquity) / peakEquity) * 100 : 0;
    if (dd < maxDdPct) maxDdPct = dd;

    if (holdEquity > bhPeakEquity) bhPeakEquity = holdEquity;
    const bhDd = bhPeakEquity > 0 ? ((holdEquity - bhPeakEquity) / bhPeakEquity) * 100 : 0;
    if (bhDd < bhMaxDdPct) bhMaxDdPct = bhDd;

    const pClose = primaryState.p0 * bar.closeMult;
    const pTAvg = primaryState.tShares > 0 ? primaryState.tCost / primaryState.tShares : null;
    const pSellTarget =
      pTAvg !== null
        ? pTAvg * (1 + (primaryState.tier <= 2 ? params.tpShallow : params.tpDeep))
        : null;

    timeline.push({
      day: d,
      pricePct: round2((bar.closeMult - 1) * 100),
      primaryPrice: round2(pClose),
      primaryDyPct: pClose > 0 ? round2((primaryState.divTtm / pClose) * 100) : 0,
      primaryTier: primaryState.tier,
      primaryTAvgCost: pTAvg !== null ? round2(pTAvg) : null,
      primarySellTarget: pSellTarget !== null ? round2(pSellTarget) : null,
      cash: round2(cash),
      strategyEquity: round2(stratEquity),
      holdEquity: round2(holdEquity),
      strategyReturnPct: round2(((stratEquity - startEquity) / startEquity) * 100),
      holdReturnPct: round2(((holdEquity - startEquity) / startEquity) * 100),
      eventKind: dayEventKind,
      eventBadge: dayEventBadge,
    });
  }

  // Final summaries
  const lastMult = path[path.length - 1].closeMult;
  const strategyEndEquity = timeline[timeline.length - 1].strategyEquity;
  const holdEndEquity = timeline[timeline.length - 1].holdEquity;
  const strategyReturnPct = ((strategyEndEquity - startEquity) / startEquity) * 100;
  const holdReturnPct = ((holdEndEquity - startEquity) / startEquity) * 100;

  const endStockVal = states.reduce(
    (sum, st) => sum + (st.baseShares + st.tShares) * (st.p0 * lastMult),
    0,
  );
  const holdEndStockVal = states.reduce(
    (sum, st) => sum + st.bhShares * (st.p0 * lastMult),
    0,
  );

  const portfolioBreakevenReboundPct =
    strategyEndEquity >= startEquity || endStockVal <= 0
      ? 0
      : ((startEquity - strategyEndEquity) / endStockVal) * 100;
  const holdBreakevenReboundPct =
    holdEndEquity >= startEquity || holdEndStockVal <= 0
      ? 0
      : ((startEquity - holdEndEquity) / holdEndStockVal) * 100;

  const primaryEndPrice = primaryState.p0 * lastMult;
  const primaryBreakevenPrice =
    config.scope === 'single' && primaryEndPrice > 0
      ? round2(primaryEndPrice * (1 + portfolioBreakevenReboundPct / 100))
      : null;

  const primaryTAvgCost =
    primaryState.tShares > 0 ? round2(primaryState.tCost / primaryState.tShares) : null;
  const primaryNextSellPrice =
    primaryTAvgCost !== null
      ? round2(
          primaryTAvgCost *
            (1 + (primaryState.tier <= 2 ? params.tpShallow : params.tpDeep)),
        )
      : null;
  const primaryReboundToTPct =
    primaryNextSellPrice !== null && primaryEndPrice > 0
      ? round2(Math.max(0, ((primaryNextSellPrice - primaryEndPrice) / primaryEndPrice) * 100))
      : null;

  const stockSnapshots: SandboxStockSnapshot[] = states.map((st) => {
    const endPx = st.p0 * lastMult;
    const tAvg = st.tShares > 0 ? round2(st.tCost / st.tShares) : null;
    const sellPx =
      tAvg !== null
        ? round2(tAvg * (1 + (st.tier <= 2 ? params.tpShallow : params.tpDeep)))
        : null;
    const rebT =
      sellPx !== null && endPx > 0
        ? round2(Math.max(0, ((sellPx - endPx) / endPx) * 100))
        : null;
    return {
      code: st.code,
      name: st.name,
      startPrice: round2(st.p0),
      endPrice: round2(endPx),
      priceChangePct: round2((lastMult - 1) * 100),
      endDyPct: endPx > 0 ? round2((st.divTtm / endPx) * 100) : 0,
      startBaseShares: st.startBaseShares,
      startTShares: st.startTShares,
      endBaseShares: st.baseShares,
      endTShares: st.tShares,
      extraBaseFromKeep: st.extraBaseFromKeep,
      endTier: st.tier,
      maxTierHit: st.maxTierHit,
      tAvgCost: tAvg,
      nextSellPrice: sellPx,
      reboundToTPct: rebT,
      buyCount: st.buyCount,
      sellCount: st.sellCount,
      r4Count: st.r4Count,
      cashSpentNet: round2(st.cashSpentNet),
      dividendsReceived: round2(st.dividendsReceived),
      annualDividendAtEnd: round2((st.baseShares + st.tShares) * st.divTtm),
      shortfallCount: st.shortfallCount,
      maxShortfall: round2(st.maxShortfall),
      isBearAtEnd: st.isBearMa60,
    };
  });

  const cashExhausted = shortfallEventCount > 0;
  const survivalVerdict: SurvivalVerdict = cashExhausted
    ? 'exhausted'
    : cashFloorHit
      ? 'floor_breach'
      : 'safe';

  return {
    config,
    primaryCode: primaryState.code,
    primaryName: primaryState.name,
    stockCount: states.length,

    survivalVerdict,
    startCash: round2(startCash),
    cashFloor: round2(cashFloor),
    minCash: round2(minCash),
    minCashDay,
    endCash: round2(cash),
    peakCashUsed: round2(Math.max(0, startCash - minCash)),
    cashFloorHit,
    cashExhausted,
    cashShortfallMax: round2(cashShortfallMax),
    shortfallEventCount,

    startEquity: round2(startEquity),
    strategyEndEquity: round2(strategyEndEquity),
    strategyReturnPct: round2(strategyReturnPct),
    strategyMaxDdPct: round2(maxDdPct),
    holdEndEquity: round2(holdEndEquity),
    holdReturnPct: round2(holdReturnPct),
    holdMaxDdPct: round2(bhMaxDdPct),
    excessReturnPct: round2(strategyReturnPct - holdReturnPct),
    drawdownSavedPct: round2(Math.abs(bhMaxDdPct) - Math.abs(maxDdPct)),

    portfolioBreakevenReboundPct: round2(portfolioBreakevenReboundPct),
    holdBreakevenReboundPct: round2(holdBreakevenReboundPct),
    breakevenAdvantagePct: round2(holdBreakevenReboundPct - portfolioBreakevenReboundPct),
    primaryBreakevenPrice,
    primaryEndPrice: round2(primaryEndPrice),
    primaryStartPrice: round2(primaryState.p0),
    primaryTAvgCost,
    primaryNextSellPrice,
    primaryReboundToTPct,
    primaryEndDyPct:
      primaryEndPrice > 0 ? round2((primaryState.divTtm / primaryEndPrice) * 100) : 0,
    totalAnnualDividendAtEnd: round2(
      stockSnapshots.reduce((sum, s) => sum + s.annualDividendAtEnd, 0),
    ),
    totalDividendsReceived: round2(totalDividendsReceived),

    maxTierHitOverall: stockSnapshots.reduce((mx, s) => Math.max(mx, s.maxTierHit), 0),
    totalBuyCount: stockSnapshots.reduce((sum, s) => sum + s.buyCount, 0),
    totalSellCount: stockSnapshots.reduce((sum, s) => sum + s.sellCount, 0),
    totalR4Count: stockSnapshots.reduce((sum, s) => sum + s.r4Count, 0),
    totalExtraBaseFromKeep: stockSnapshots.reduce((sum, s) => sum + s.extraBaseFromKeep, 0),
    realizedTPnl: round2(realizedTPnl),

    stockSnapshots,
    timeline,
    events,
  };
}
