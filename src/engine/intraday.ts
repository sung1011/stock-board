import type {
  AlertRecord,
  IntradayCrossing,
  IntradayPoint,
  LiveOrderPlan,
  StockAnalysis,
  StockPosition,
} from '../types/stock';

/**
 * Scans intraday minute points and detects downward crossings of active B-L{n}
 * and upward crossings of active take-profit S, using a 0.3% hysteresis band to avoid chop spam.
 */
export function detectIntradayCrossings(
  points: IntradayPoint[],
  orderPlan: LiveOrderPlan,
): IntradayCrossing[] {
  if (points.length === 0) return [];
  const crossings: IntradayCrossing[] = [];

  const buyTarget = orderPlan.nextBuy;
  const sellTarget = orderPlan.nextSell;
  const pauseBuyL1 =
    orderPlan.dividendNotice?.type === 'pre_record' && buyTarget?.tier === 1;

  let buyArmed = true;
  let sellArmed = true;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = i > 0 ? points[i - 1] : null;

    // Reset arming on new trading day in 5D intraday mode
    if (prev && prev.date !== p.date) {
      buyArmed = true;
      sellArmed = true;
    }

    if (buyTarget && !pauseBuyL1) {
      const target = buyTarget.price;
      const crossedDown =
        (prev !== null && prev.price > target && p.price <= target) ||
        (prev === null && p.price <= target) ||
        (prev !== null && prev.date !== p.date && p.price <= target);

      if (buyArmed && (crossedDown || p.price <= target)) {
        crossings.push({
          time: p.time,
          date: p.date,
          hhmm: p.hhmm,
          kind: 'BUY_CROSS',
          label: `B-L${buyTarget.tier}`,
          price: p.price,
          targetPrice: target,
          tier: buyTarget.tier,
          detail: `${p.hhmm} 下穿买点 B-L${buyTarget.tier} ${target.toFixed(2)}（现价 ${p.price.toFixed(2)} · 挂 ${buyTarget.shares} 股）`,
        });
        buyArmed = false;
      } else if (!buyArmed && p.price > target * 1.003) {
        buyArmed = true;
      }
    }

    if (sellTarget) {
      const target = sellTarget.price;
      const crossedUp =
        (prev !== null && prev.price < target && p.price >= target) ||
        (prev === null && p.price >= target) ||
        (prev !== null && prev.date !== p.date && p.price >= target);

      if (sellArmed && (crossedUp || p.price >= target)) {
        crossings.push({
          time: p.time,
          date: p.date,
          hhmm: p.hhmm,
          kind: 'SELL_CROSS',
          label: 'S止盈',
          price: p.price,
          targetPrice: target,
          detail: `${p.hhmm} 上穿止盈线 S ${target.toFixed(2)}（现价 ${p.price.toFixed(2)} · ${sellTarget.modeLabel} ${sellTarget.sellShares} 股）`,
        });
        sellArmed = false;
      } else if (!sellArmed && p.price < target * 0.997) {
        sellArmed = true;
      }
    }
  }

  return crossings;
}

export interface IntradayVisibleLine {
  kind: 'buy' | 'sell' | 'preview_sell' | 'r4_sell' | 'cost';
  price: number;
  title: string;
}

export interface IntradayLevelVisibility {
  visibleLines: IntradayVisibleLine[];
  offscreenHints: string[];
}

/**
 * Decides which S5-Pro price levels fall comfortably inside the intraday chart's visual band
 * so deep L3/L4 wide-funnel targets (-18% ~ -41%) do not squash the intraday price curve.
 */
export function selectVisibleIntradayLevels(
  points: IntradayPoint[],
  prevClose: number,
  orderPlan: LiveOrderPlan,
  position: StockPosition,
): IntradayLevelVisibility {
  const visibleLines: IntradayVisibleLine[] = [];
  const offscreenHints: string[] = [];

  const prices = points.map((p) => p.price);
  if (prevClose > 0) prices.push(prevClose);
  if (prices.length === 0) return { visibleLines, offscreenHints };

  const minPx = Math.min(...prices);
  const maxPx = Math.max(...prices);
  const ref = prevClose > 0 ? prevClose : prices[prices.length - 1];
  const daySpan = maxPx - minPx;
  // Allow lines within ±6.5% of intraday extremes (or 2.5× day span) to render directly on the Y-axis
  const margin = Math.max(ref * 0.065, daySpan * 2.5);
  const bandLow = minPx - margin;
  const bandHigh = maxPx + margin;

  if (orderPlan.nextBuy) {
    const b = orderPlan.nextBuy;
    if (b.price >= bandLow && b.price <= bandHigh) {
      visibleLines.push({
        kind: 'buy',
        price: b.price,
        title: `▶ B-L${b.tier} (${b.shares}股)`,
      });
    } else {
      offscreenHints.push(
        `待买 B-L${b.tier} ${b.price.toFixed(2)} (-${(b.distancePct * 100).toFixed(1)}%，超出分时可视区)`,
      );
    }
  }

  if (position.tShares > 0 && position.tAvgCost > 0) {
    if (position.tAvgCost >= bandLow && position.tAvgCost <= bandHigh) {
      visibleLines.push({
        kind: 'cost',
        price: position.tAvgCost,
        title: 'T仓均价',
      });
    }
  }

  if (orderPlan.nextSell) {
    const s = orderPlan.nextSell;
    if (s.price >= bandLow && s.price <= bandHigh) {
      visibleLines.push({
        kind: 'sell',
        price: s.price,
        title: `▶ S止盈 (+${(s.tpRate * 100).toFixed(0)}%)`,
      });
    } else {
      offscreenHints.push(
        `待卖 S ${s.price.toFixed(2)} (+${(s.distancePct * 100).toFixed(1)}%，超出分时可视区)`,
      );
    }
  } else if (orderPlan.previewSellPrice !== null) {
    const pSell = orderPlan.previewSellPrice;
    const tpPct = (orderPlan.previewSellTpRate * 100).toFixed(0);
    if (pSell >= bandLow && pSell <= bandHigh) {
      visibleLines.push({
        kind: 'preview_sell',
        price: pSell,
        title: `预S (L1+${tpPct}%)`,
      });
    }
  }

  if (orderPlan.r4SellPrice !== null) {
    const r4Sell = orderPlan.r4SellPrice;
    if (r4Sell >= bandLow && r4Sell <= bandHigh) {
      visibleLines.push({
        kind: 'r4_sell',
        price: r4Sell,
        title: orderPlan.r4Zone === 'overheated' ? '▶ S·R4 减底仓' : 'S·R4 (DY<3.2%)',
      });
    }
  }

  return { visibleLines, offscreenHints };
}

export interface IntradayOrderLineStatus {
  buyText: string;
  buyState: 'active' | 'offscreen' | 'none';
  sellText: string;
  sellState: 'active' | 'offscreen' | 'empty';
}

/**
 * Builds concise buy-line and sell-line explanations for the intraday / 5D chart footer
 * so users immediately understand why a sell line (or buy line) is absent or offscreen.
 */
export function buildIntradayOrderLineStatus(
  orderPlan: LiveOrderPlan,
  position: StockPosition,
  levelVis: IntradayLevelVisibility,
): IntradayOrderLineStatus {
  const buyVisible = levelVis.visibleLines.some((l) => l.kind === 'buy');
  const sellVisible = levelVis.visibleLines.some((l) => l.kind === 'sell');

  let buyText = '';
  let buyState: IntradayOrderLineStatus['buyState'] = 'none';
  if (orderPlan.nextBuy) {
    const b = orderPlan.nextBuy;
    if (buyVisible) {
      buyText = `买线 B-L${b.tier} ${b.price.toFixed(2)}（${b.shares}股）`;
      buyState = 'active';
    } else {
      buyText = `待买 B-L${b.tier} ${b.price.toFixed(2)}（-${(b.distancePct * 100).toFixed(1)}%，超出分时可视区）`;
      buyState = 'offscreen';
    }
  } else {
    buyText = `无待买线（已达当前允许最高档位 L${orderPlan.maxTier}）`;
    buyState = 'none';
  }

  const r4SellSuffix =
    orderPlan.r4SellPrice !== null
      ? ` · R4减仓价 ${orderPlan.r4SellPrice.toFixed(2)}`
      : '';

  let sellText = '';
  let sellState: IntradayOrderLineStatus['sellState'] = 'empty';
  if (orderPlan.nextSell) {
    const s = orderPlan.nextSell;
    const tpPct = (s.tpRate * 100).toFixed(0);
    if (sellVisible) {
      sellText = `卖线 S ${s.price.toFixed(2)}（T仓 +${tpPct}% · ${s.modeLabel}）${r4SellSuffix}`;
      sellState = 'active';
    } else {
      sellText = `待卖 S ${s.price.toFixed(2)}（+${(s.distancePct * 100).toFixed(1)}%，超出分时可视区）${r4SellSuffix}`;
      sellState = 'offscreen';
    }
  } else if (position.tShares <= 0 && orderPlan.previewSellPrice !== null) {
    const tpPct = (orderPlan.previewSellTpRate * 100).toFixed(0);
    sellText = `T仓空仓 · 预S(L1+${tpPct}%) ${orderPlan.previewSellPrice.toFixed(2)}（买L1后转实盘卖单）${r4SellSuffix}`;
    sellState = 'empty';
  } else {
    const baseNote =
      orderPlan.r4Action.action === 'sell_base' && !orderPlan.r4Action.withinBuffer
        ? '；当前 R4 过热，可在右侧查看减底仓建议'
        : '；买入 B-L1 成交后自动生成 +4% 止盈 S 线';
    sellText =
      position.tShares <= 0
        ? `无卖出线：当前机动 T 仓为空（底仓锁仓吃息${baseNote}）${r4SellSuffix}`
        : `无卖出线：请补充 T 仓成本均价以生成止盈 S 线${r4SellSuffix}`;
    sellState = 'empty';
  }

  return { buyText, buyState, sellText, sellState };
}

/**
 * Evaluates all held stocks on each live quote refresh to emit deduplicated Buy/Sell crossing alerts.
 */
export function evaluateLiveCrossingAlerts(
  analyses: StockAnalysis[],
  prevPrices: Record<string, number>,
  seenAlertIds: Set<string>,
  nowTimeStr: string,
): AlertRecord[] {
  const newlyTriggered: AlertRecord[] = [];

  for (const a of analyses) {
    const { position, quote, orderPlan } = a;
    if (!quote || quote.price <= 0) continue;
    const tradeDate = quote.tradeDate || orderPlan.lastDate;
    const prevPx = prevPrices[position.code];

    // 1. Buy crossing check
    const buy = orderPlan.nextBuy;
    const pauseL1 = orderPlan.dividendNotice?.type === 'pre_record' && buy?.tier === 1;
    if (buy && !pauseL1) {
      const crossedLive = prevPx !== undefined && prevPx > buy.price && quote.price <= buy.price;
      const isBelowTarget = quote.price <= buy.price;
      if (crossedLive || isBelowTarget) {
        const id = `${tradeDate}:${position.code}:BUY_CROSS:L${buy.tier}:${buy.price.toFixed(2)}`;
        if (!seenAlertIds.has(id)) {
          newlyTriggered.push({
            id,
            timestamp: nowTimeStr,
            date: tradeDate,
            code: position.code,
            name: position.name,
            kind: 'BUY_CROSS',
            label: `B-L${buy.tier}`,
            price: quote.price,
            targetPrice: buy.price,
            tier: buy.tier,
            message: `${position.name} (${position.code}) ${crossedLive ? '下穿' : '触及'}买点 B-L${buy.tier} ${buy.price.toFixed(2)}（现价 ${quote.price.toFixed(2)}，计划买入 ${buy.shares} 股）`,
            read: false,
          });
        }
      }
    }

    // 2. Sell crossing check
    const sell = orderPlan.nextSell;
    if (sell) {
      const crossedLive = prevPx !== undefined && prevPx < sell.price && quote.price >= sell.price;
      const isAboveTarget = quote.price >= sell.price;
      if (crossedLive || isAboveTarget) {
        const id = `${tradeDate}:${position.code}:SELL_CROSS:TP:${sell.price.toFixed(2)}`;
        if (!seenAlertIds.has(id)) {
          newlyTriggered.push({
            id,
            timestamp: nowTimeStr,
            date: tradeDate,
            code: position.code,
            name: position.name,
            kind: 'SELL_CROSS',
            label: 'S止盈',
            price: quote.price,
            targetPrice: sell.price,
            message: `${position.name} (${position.code}) ${crossedLive ? '上穿' : '触及'}止盈卖点 ${sell.price.toFixed(2)}（现价 ${quote.price.toFixed(2)}，${sell.modeLabel} ${sell.sellShares} 股）`,
            read: false,
          });
        }
      }
    }
  }

  return newlyTriggered;
}
