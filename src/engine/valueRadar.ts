import type { PortfolioReserveSummary, StockAnalysis, StrategyParams } from '../types/stock';

export type RadarWeightProfile = 'balanced' | 'dividend' | 'sniper' | 'deep_value';

export interface RadarWeights {
  yield: number;
  spread: number;
  valuation: number;
  proximity: number;
  macro: number;
}

export const RADAR_WEIGHT_PROFILES: Record<
  RadarWeightProfile,
  { id: RadarWeightProfile; label: string; desc: string; weights: RadarWeights }
> = {
  balanced: {
    id: 'balanced',
    label: '均衡红利',
    desc: '股息率 28% · 利差 17% · 估值低温 20% · 买点贴近 20% · R4空间 15%',
    weights: { yield: 0.28, spread: 0.17, valuation: 0.2, proximity: 0.2, macro: 0.15 },
  },
  dividend: {
    id: 'dividend',
    label: '高息吃息优先',
    desc: '股息率 40% · 利差 25% · 估值低温 15% · 买点贴近 5% · R4空间 15%',
    weights: { yield: 0.4, spread: 0.25, valuation: 0.15, proximity: 0.05, macro: 0.15 },
  },
  sniper: {
    id: 'sniper',
    label: '抄底买点优先',
    desc: '买点贴近 40% · 股息率 20% · 估值低温 15% · R4空间 15% · 利差 10%',
    weights: { yield: 0.2, spread: 0.1, valuation: 0.15, proximity: 0.4, macro: 0.15 },
  },
  deep_value: {
    id: 'deep_value',
    label: '低估安全优先',
    desc: '估值低温 35% · 股息率 20% · 利差 20% · R4空间 15% · 买点贴近 10%',
    weights: { yield: 0.2, spread: 0.2, valuation: 0.35, proximity: 0.1, macro: 0.15 },
  },
};

export type RadarTier = 'excellent' | 'good' | 'neutral' | 'expensive';

export interface RadarAxisScores {
  yieldScore: number;
  spreadScore: number;
  valuationScore: number;
  proximityScore: number;
  macroSafetyScore: number;
}

export interface ValueRadarItem {
  rank: number;
  code: string;
  name: string;
  price: number;
  changePct: number;

  // Composite score & 5-axis breakdown (0..100)
  totalScore: number;
  tier: RadarTier;
  tierLabel: string;
  axes: RadarAxisScores;

  // Raw financial & strategy metrics
  dyPct: number;
  divTtm: number;
  dividendSpread: number | null;
  pb: number | null;
  pbPct: number | null; // 0..100
  dyPctRank: number | null; // 0..100
  valTemp: number | null; // 0..100 (lower = cheaper)
  r4Zone: StockAnalysis['orderPlan']['r4Zone'];
  r3Zone: StockAnalysis['orderPlan']['r3Zone'];
  isBearMa60: boolean;
  preRecordTaxGuard: boolean;

  // Live S5-Pro order plan context
  currentTier: number;
  baseShares: number;
  tShares: number;
  positionValue: number;
  baseWeightPct: number; // 0..100
  annualDivIncome: number;

  nextBuyTier: number | null;
  nextBuyPrice: number | null;
  nextBuyDistancePct: number | null; // % drop needed (<=0 means triggered)
  nextBuyAmount: number | null;
  nextBuyTriggered: boolean;

  nextSellPrice: number | null;
  nextSellDistancePct: number | null;
  nextSellTriggered: boolean;
  previewSellPrice: number | null;
  r4SellPrice: number | null;
  r4BuyPrice: number | null;

  actionTag: string;
  actionTone: 'buy' | 'sell' | 'r4_buy' | 'r4_sell' | 'neutral';
  actionReason: string;
  eligibleForBuyAlloc: boolean;
}

export interface CashAllocationSlice {
  code: string;
  name: string;
  rank: number;
  totalScore: number;
  price: number;
  dyPct: number;
  suggestedRmb: number;
  suggestedShares: number;
  unitGrids: number;
  expectedAnnualDivAdded: number;
  weightSharePct: number;
  note: string;
}

export interface CashAllocationPlan {
  budgetRmb: number;
  allocatedRmb: number;
  unallocatedRmb: number;
  expectedTotalAnnualDivAdded: number;
  slices: CashAllocationSlice[];
  summary: string;
}

export interface ValueRadarReport {
  profile: RadarWeightProfile;
  items: ValueRadarItem[];
  topBuyCandidate: ValueRadarItem | null;
  topSellCandidate: ValueRadarItem | null;
  avgScore: number;
  portfolioWeightedDyPct: number;
  totalPositionValue: number;
  totalAnnualDivIncome: number;
  sharedCash: number;
  availableR4Cash: number;
  totalReservedCash: number;
  headline: string;
  subHeadline: string;
}

function clamp(v: number, lo = 0, hi = 100): number {
  return Math.max(lo, Math.min(hi, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function lerp(x: number, x0: number, x1: number, y0: number, y1: number): number {
  if (Math.abs(x1 - x0) < 1e-9) return y1;
  const t = clamp((x - x0) / (x1 - x0), 0, 1);
  return y0 + (y1 - y0) * t;
}

function scoreYield(dy: number, dyPctRank: number | null, params: StrategyParams): number {
  const dyPct = dy * 100;
  const sellTh = params.dyR4Sell * 100; // 3.2
  const gateTh = params.dyGateDeep * 100; // 4.0
  const buyTh = params.dyR4Buy * 100; // 5.0

  let base = 0;
  if (dyPct <= 1.8) {
    base = 0;
  } else if (dyPct < sellTh) {
    base = lerp(dyPct, 1.8, sellTh, 2, 26);
  } else if (dyPct < gateTh) {
    base = lerp(dyPct, sellTh, gateTh, 26, 52);
  } else if (dyPct < buyTh) {
    base = lerp(dyPct, gateTh, buyTh, 52, 80);
  } else {
    base = lerp(dyPct, buyTh, buyTh + 1.8, 80, 96);
  }

  // Historical DY percentile bonus if currently near multi-year high yield
  const histBonus = dyPctRank !== null && dyPctRank >= 0.65 ? lerp(dyPctRank, 0.65, 1.0, 0, 7) : 0;
  return round1(clamp(base + histBonus));
}

function scoreSpread(spread: number | null, dy: number): number {
  const effSpread = spread !== null ? spread : dy * 100 - 1.8;
  if (effSpread <= 0) return 5;
  if (effSpread < 1.5) return round1(lerp(effSpread, 0, 1.5, 5, 36));
  if (effSpread < 3.0) return round1(lerp(effSpread, 1.5, 3.0, 36, 76));
  return round1(clamp(lerp(effSpread, 3.0, 4.8, 76, 100)));
}

function scoreValuation(
  valTemp: number | null,
  pbPct: number | null,
  pb: number | null,
): number {
  if (valTemp !== null && Number.isFinite(valTemp)) {
    return round1(clamp(100 - valTemp));
  }
  if (pbPct !== null && Number.isFinite(pbPct)) {
    return round1(clamp((1 - pbPct) * 100));
  }
  if (pb !== null && pb > 0) {
    if (pb <= 0.55) return 88;
    if (pb <= 1.0) return round1(lerp(pb, 0.55, 1.0, 88, 60));
    if (pb <= 2.2) return round1(lerp(pb, 1.0, 2.2, 60, 24));
    return 18;
  }
  return 50;
}

function scoreProximity(
  analysis: StockAnalysis,
  params: StrategyParams,
): number {
  const { orderPlan, position } = analysis;
  const preRecordTaxGuard = orderPlan.dividendNotice?.type === 'pre_record';

  let score = 18;
  if (orderPlan.nextBuy) {
    if (preRecordTaxGuard && orderPlan.nextBuy.tier === 1) {
      // Rule #4: avoid 20% short-term dividend tax right before ex-dividend
      score = 28;
    } else if (orderPlan.nextBuy.triggered) {
      score = 96;
    } else {
      const distPct = Math.max(0, orderPlan.nextBuy.distancePct * 100);
      if (distPct <= 1.5) {
        score = lerp(distPct, 0, 1.5, 94, 84);
      } else if (distPct <= 5.0) {
        score = lerp(distPct, 1.5, 5.0, 84, 56);
      } else if (distPct <= 12.0) {
        score = lerp(distPct, 5.0, 12.0, 56, 26);
      } else {
        score = lerp(distPct, 12.0, 24.0, 26, 10);
      }
      if (position.tier >= 2 && orderPlan.dy >= params.dyGateDeep) {
        score += 5;
      }
    }
  } else {
    // No open buy tier (e.g., max tier reached or DY < 4% gate blocks L3/L4)
    score = 15;
  }

  if (orderPlan.nextSell?.triggered) {
    score -= 22;
  } else if (orderPlan.nextSell && orderPlan.nextSell.distancePct <= 0.015) {
    score -= 10;
  }

  return round1(clamp(score));
}

function scoreMacroSafety(analysis: StockAnalysis, params: StrategyParams): number {
  const { orderPlan } = analysis;
  const preRecordTaxGuard = orderPlan.dividendNotice?.type === 'pre_record';

  let score = 56;
  if (orderPlan.r4Zone === 'golden_pit') {
    score = 86;
    if (orderPlan.r4Action.action === 'buy_base') score += 10;
    else if (orderPlan.baseWeightPct < 0.35) score += 4;
  } else if (orderPlan.r4Zone === 'overheated') {
    score = orderPlan.r4Action.action === 'sell_base' ? 6 : 16;
  } else {
    // Neutral R4 zone: reward higher DY margin & lighter current weight headroom
    score = 54;
    if (orderPlan.dy >= params.dyGateDeep) score += 8;
    if (orderPlan.baseWeightPct < 0.24) score += 9;
    else if (orderPlan.baseWeightPct > 0.42) score -= 10;
  }

  if (orderPlan.r3Zone === 'bear_expensive') score -= 16;
  if (preRecordTaxGuard && analysis.position.tier === 0) score -= 22;

  return round1(clamp(score));
}

function classifyTier(score: number): { tier: RadarTier; label: string } {
  if (score >= 75) return { tier: 'excellent', label: '极佳性价比' };
  if (score >= 60) return { tier: 'good', label: '优先关注' };
  if (score >= 42) return { tier: 'neutral', label: '中性持有' };
  return { tier: 'expensive', label: '偏贵/观望' };
}

function buildActionAdvice(
  analysis: StockAnalysis,
  totalScore: number,
  preRecordTaxGuard: boolean,
): { tag: string; tone: ValueRadarItem['actionTone']; reason: string; eligible: boolean } {
  const { orderPlan, position } = analysis;

  if (orderPlan.nextSell?.triggered) {
    return {
      tag: `触发 S 止盈 (${orderPlan.nextSell.modeLabel})`,
      tone: 'sell',
      reason: `现价已触及 T 仓止盈价 ${orderPlan.nextSell.price.toFixed(2)}，优先执行卖出回笼现金池`,
      eligible: false,
    };
  }
  if (orderPlan.r4Zone === 'overheated') {
    return {
      tag: orderPlan.r4Action.action === 'sell_base' ? 'R4 过热·优先减底仓' : 'R4 过热区·不追高',
      tone: 'r4_sell',
      reason: `干净股息率 ${(orderPlan.dy * 100).toFixed(2)}% 低于过热红线，严禁追高加仓`,
      eligible: false,
    };
  }
  if (preRecordTaxGuard && position.tier === 0) {
    return {
      tag: '临近除息·暂缓 L1',
      tone: 'neutral',
      reason: '铁律4：股权登记日前 2~3 日停买新 L1，规避 20% 短线红利税',
      eligible: false,
    };
  }
  if (orderPlan.nextBuy?.triggered) {
    return {
      tag: `已触达 B-L${orderPlan.nextBuy.tier} 挂单`,
      tone: 'buy',
      reason: `现价已到 L${orderPlan.nextBuy.tier} 目标位 ${orderPlan.nextBuy.price.toFixed(2)}（需 ${(orderPlan.nextBuy.amount / 10000).toFixed(2)}万），优先分配现金`,
      eligible: true,
    };
  }
  if (orderPlan.r4Action.action === 'buy_base') {
    return {
      tag: 'R4 黄金坑·可加底仓',
      tone: 'r4_buy',
      reason: `DY 达 ${(orderPlan.dy * 100).toFixed(2)}% 黄金坑，可优先用富余现金增厚长期底仓`,
      eligible: true,
    };
  }
  if (orderPlan.nextBuy && orderPlan.nextBuy.distancePct <= 0.025) {
    return {
      tag: `逼近 B-L${orderPlan.nextBuy.tier} (-${(orderPlan.nextBuy.distancePct * 100).toFixed(1)}%)`,
      tone: 'buy',
      reason: `距 L${orderPlan.nextBuy.tier} 仅差 ${(orderPlan.nextBuy.distancePct * 100).toFixed(1)}%，提前备好 ${(orderPlan.nextBuy.amount / 10000).toFixed(2)} 万挂限价单`,
      eligible: true,
    };
  }
  if (totalScore >= 60) {
    return {
      tag: orderPlan.nextBuy
        ? `候补优先 · 距 B-L${orderPlan.nextBuy.tier} -${(orderPlan.nextBuy.distancePct * 100).toFixed(1)}%`
        : '高息低估 · 持有吃息',
      tone: 'r4_buy',
      reason: `综合性价比居前，适合作为现金池优先配置与早盘挂单标的`,
      eligible: true,
    };
  }
  return {
    tag: orderPlan.nextBuy
      ? `耐心等待 B-L${orderPlan.nextBuy.tier} (-${(orderPlan.nextBuy.distancePct * 100).toFixed(1)}%)`
      : '合理区间 · 稳拿分红',
    tone: 'neutral',
    reason: `当前性价比中性，维持底仓吃息并按计划挂好限价单即可`,
    eligible: totalScore >= 45,
  };
}

/**
 * Evaluates and ranks all holdings side-by-side on 5 dividend-strategy value axes,
 * answering "Which stock deserves priority from the shared cash pool right now?"
 */
export function buildValueRadarReport(
  analyses: StockAnalysis[],
  params: StrategyParams,
  sharedCash: number,
  portfolioReserve: PortfolioReserveSummary,
  profile: RadarWeightProfile = 'balanced',
): ValueRadarReport {
  const weights = RADAR_WEIGHT_PROFILES[profile].weights;

  const scored: ValueRadarItem[] = analyses.map((a) => {
    const { position, quote, orderPlan, dailyBars } = a;
    const lastBar = dailyBars.length > 0 ? dailyBars[dailyBars.length - 1] : null;
    const price = orderPlan.lastPrice;
    const preRecordTaxGuard = orderPlan.dividendNotice?.type === 'pre_record';

    const pb = quote.pb > 0 ? quote.pb : (lastBar?.pb ?? null);
    const pbPct = lastBar?.pbPct ?? null;
    const dyPctRank = lastBar?.dyPct ?? null;
    const valTemp = lastBar?.valTemp ?? null;
    const dividendSpread = lastBar?.dividendSpread ?? null;

    const axes: RadarAxisScores = {
      yieldScore: scoreYield(orderPlan.dy, dyPctRank, params),
      spreadScore: scoreSpread(dividendSpread, orderPlan.dy),
      valuationScore: scoreValuation(valTemp, pbPct, pb),
      proximityScore: scoreProximity(a, params),
      macroSafetyScore: scoreMacroSafety(a, params),
    };

    const totalScore = round1(
      axes.yieldScore * weights.yield +
        axes.spreadScore * weights.spread +
        axes.valuationScore * weights.valuation +
        axes.proximityScore * weights.proximity +
        axes.macroSafetyScore * weights.macro,
    );

    const { tier, label: tierLabel } = classifyTier(totalScore);
    const advice = buildActionAdvice(a, totalScore, preRecordTaxGuard);
    const positionValue = (position.baseShares + position.tShares) * price;
    const annualDivIncome = (position.baseShares + position.tShares) * orderPlan.divTtm;

    return {
      rank: 0,
      code: position.code,
      name: position.name,
      price: round2(price),
      changePct: round2(quote.changePct),
      totalScore,
      tier,
      tierLabel,
      axes,
      dyPct: round2(orderPlan.dy * 100),
      divTtm: orderPlan.divTtm,
      dividendSpread: dividendSpread !== null ? round2(dividendSpread) : null,
      pb: pb !== null ? round2(pb) : null,
      pbPct: pbPct !== null ? round1(pbPct * 100) : null,
      dyPctRank: dyPctRank !== null ? round1(dyPctRank * 100) : null,
      valTemp: valTemp !== null ? round1(valTemp) : null,
      r4Zone: orderPlan.r4Zone,
      r3Zone: orderPlan.r3Zone,
      isBearMa60: orderPlan.isBearMa60,
      preRecordTaxGuard,
      currentTier: position.tier,
      baseShares: position.baseShares,
      tShares: position.tShares,
      positionValue: round2(positionValue),
      baseWeightPct: round1(orderPlan.baseWeightPct * 100),
      annualDivIncome: round2(annualDivIncome),
      nextBuyTier: orderPlan.nextBuy?.tier ?? null,
      nextBuyPrice: orderPlan.nextBuy?.price ?? null,
      nextBuyDistancePct:
        orderPlan.nextBuy !== null ? round2(orderPlan.nextBuy.distancePct * 100) : null,
      nextBuyAmount: orderPlan.nextBuy ? round2(orderPlan.nextBuy.amount) : null,
      nextBuyTriggered: Boolean(orderPlan.nextBuy?.triggered),
      nextSellPrice: orderPlan.nextSell?.price ?? null,
      nextSellDistancePct:
        orderPlan.nextSell !== null ? round2(orderPlan.nextSell.distancePct * 100) : null,
      nextSellTriggered: Boolean(orderPlan.nextSell?.triggered),
      previewSellPrice: orderPlan.previewSellPrice,
      r4SellPrice: orderPlan.r4SellPrice,
      r4BuyPrice: orderPlan.r4BuyPrice,
      actionTag: advice.tag,
      actionTone: advice.tone,
      actionReason: advice.reason,
      eligibleForBuyAlloc: advice.eligible,
    };
  });

  // Sort highest composite value score first (tie-break by DY desc)
  scored.sort((a, b) => b.totalScore - a.totalScore || b.dyPct - a.dyPct);
  scored.forEach((item, idx) => {
    item.rank = idx + 1;
  });

  const topBuyCandidate = scored.find((item) => item.eligibleForBuyAlloc) ?? null;
  const topSellCandidate =
    scored.find((item) => item.nextSellTriggered || item.actionTone === 'r4_sell') ?? null;

  const totalPositionValue = scored.reduce((sum, s) => sum + s.positionValue, 0);
  const totalAnnualDivIncome = scored.reduce((sum, s) => sum + s.annualDivIncome, 0);
  const portfolioWeightedDyPct =
    totalPositionValue > 0 ? round2((totalAnnualDivIncome / totalPositionValue) * 100) : 0;
  const avgScore =
    scored.length > 0
      ? round1(scored.reduce((sum, s) => sum + s.totalScore, 0) / scored.length)
      : 0;

  let headline = '当前全部持仓处于常规吃息区间，按早盘限价计划执行即可';
  let subHeadline = `共享现金池 ${(sharedCash / 10000).toFixed(2)}万（扣除在途救命子弹后 R4 富余 ${(portfolioReserve.availableR4Cash / 10000).toFixed(2)}万）`;

  if (topSellCandidate?.nextSellTriggered) {
    headline = `优先落袋：${topSellCandidate.name} 已触及止盈价 ${topSellCandidate.nextSellPrice?.toFixed(2)}，先卖回血`;
    subHeadline = topBuyCandidate
      ? `买侧性价比排位第一：${topBuyCandidate.name}（${topBuyCandidate.totalScore.toFixed(1)} 分 · DY ${topBuyCandidate.dyPct.toFixed(2)}%）`
      : subHeadline;
  } else if (topBuyCandidate?.nextBuyTriggered) {
    headline = `今日首选：${topBuyCandidate.name} 性价比第 1（${topBuyCandidate.totalScore.toFixed(1)} 分）且已触及 B-L${topBuyCandidate.nextBuyTier}`;
    subHeadline = `${topBuyCandidate.actionReason} · 当前共享现金池 ${(sharedCash / 10000).toFixed(2)}万`;
  } else if (topBuyCandidate) {
    const gapTxt =
      !topBuyCandidate.actionReason.includes('距 L') &&
      topBuyCandidate.nextBuyTier !== null &&
      topBuyCandidate.nextBuyDistancePct !== null
        ? `，距 B-L${topBuyCandidate.nextBuyTier} 还差 ${topBuyCandidate.nextBuyDistancePct.toFixed(1)}%`
        : '';
    headline = `性价比排位第 1：${topBuyCandidate.name}（${topBuyCandidate.totalScore.toFixed(1)} 分 · DY ${topBuyCandidate.dyPct.toFixed(2)}%）`;
    subHeadline = `${topBuyCandidate.tierLabel}${gapTxt} · ${topBuyCandidate.actionReason}`;
  } else if (topSellCandidate) {
    headline = `全持仓偏贵警示：${topSellCandidate.name} 处于过热区，暂不建议新增买入`;
    subHeadline = `建议保留现金池吃货基息，等待估值回落或按 R4 纪律兑现超额底仓`;
  }

  return {
    profile,
    items: scored,
    topBuyCandidate,
    topSellCandidate,
    avgScore,
    portfolioWeightedDyPct,
    totalPositionValue: round2(totalPositionValue),
    totalAnnualDivIncome: round2(totalAnnualDivIncome),
    sharedCash: round2(sharedCash),
    availableR4Cash: round2(portfolioReserve.availableR4Cash),
    totalReservedCash: round2(portfolioReserve.totalReservedCash),
    headline,
    subHeadline,
  };
}

/**
 * Computes a disciplined incremental cash allocation plan across ranked eligible holdings,
 * weighted by their value-radar excess score and rounded cleanly to A-share 100-share lots.
 */
export function computeCashAllocationPlan(
  items: ValueRadarItem[],
  budgetRmb: number,
  analysesByCode?: Record<string, StockAnalysis>,
): CashAllocationPlan {
  const budget = Math.max(0, budgetRmb);
  const eligible = items.filter((item) => item.eligibleForBuyAlloc && item.price > 0);

  if (budget < 1000 || eligible.length === 0) {
    return {
      budgetRmb: round2(budget),
      allocatedRmb: 0,
      unallocatedRmb: round2(budget),
      expectedTotalAnnualDivAdded: 0,
      slices: [],
      summary:
        eligible.length === 0
          ? '当前无符合买入纪律的标的（处于过热区、止盈触发或除息避税期），建议资金暂留货基吃息。'
          : '请输入至少 0.5 万元以上的模拟投入资金。',
    };
  }

  // Score-tilt weighting: emphasize top-ranked stocks via (score - 30)^1.5
  const rawWeights = eligible.map((item) => {
    const base = Math.pow(Math.max(5, item.totalScore - 30), 1.5);
    const triggerBoost = item.nextBuyTriggered ? 1.45 : 1.0;
    return base * triggerBoost;
  });
  const totalWeight = rawWeights.reduce((a, b) => a + b, 0);

  const slices: CashAllocationSlice[] = [];
  let remaining = budget;

  for (let i = 0; i < eligible.length; i++) {
    const item = eligible[i];
    const ratio = totalWeight > 0 ? rawWeights[i] / totalWeight : 1 / eligible.length;
    const idealRmb = Math.min(remaining, budget * ratio);
    const shares = Math.floor(idealRmb / item.price / 100) * 100;
    if (shares < 100) continue;

    const actualRmb = shares * item.price;
    remaining -= actualRmb;
    const unitShares = analysesByCode?.[item.code]?.position.unitShares ?? 500;
    const unitGrids = unitShares > 0 ? round1(shares / unitShares) : 0;
    const addedDiv = shares * item.divTtm;

    slices.push({
      code: item.code,
      name: item.name,
      rank: item.rank,
      totalScore: item.totalScore,
      price: item.price,
      dyPct: item.dyPct,
      suggestedRmb: round2(actualRmb),
      suggestedShares: shares,
      unitGrids,
      expectedAnnualDivAdded: round2(addedDiv),
      weightSharePct: budget > 0 ? round1((actualRmb / budget) * 100) : 0,
      note: item.nextBuyTriggered
        ? `已触达 B-L${item.nextBuyTier}，建议按限价直接承接`
        : item.nextBuyPrice !== null
          ? `可拆挂至 B-L${item.nextBuyTier} (${item.nextBuyPrice.toFixed(2)}) 附近分批承接`
          : `高性价比标的，逢回踩分批增厚底仓`,
    });
  }

  const allocatedRmb = round2(budget - remaining);
  const expectedTotalAnnualDivAdded = round2(
    slices.reduce((sum, s) => sum + s.expectedAnnualDivAdded, 0),
  );
  const blendedDy = allocatedRmb > 0 ? (expectedTotalAnnualDivAdded / allocatedRmb) * 100 : 0;

  return {
    budgetRmb: round2(budget),
    allocatedRmb,
    unallocatedRmb: round2(Math.max(0, remaining)),
    expectedTotalAnnualDivAdded,
    slices,
    summary:
      slices.length > 0
        ? `建议重点分配给 ${slices[0].name} 等 ${slices.length} 只高性价比标的，合计动用 ${(allocatedRmb / 10000).toFixed(2)} 万，预计新增年股息 +${Math.round(expectedTotalAnnualDivAdded).toLocaleString('zh-CN')} 元（综合股息率 ${blendedDy.toFixed(2)}%）。`
        : '当前预算不足以凑足 1 手（100 股），建议先留存共享现金池。',
  };
}
