import type {
  PortfolioConfig,
  StockPosition,
  TradeJournalEntry,
  TradeJournalSummary,
} from '../types/stock';

export interface QuickBuyDraft {
  code: string;
  name: string;
  tier: number;
  price: number;
  shares: number;
  fee: number;
  anchorHigh: number;
  note?: string;
  timestamp?: string;
}

export interface QuickSellDraft {
  code: string;
  name: string;
  price: number;
  sellShares: number;
  keepShares: number;
  fee: number;
  modeLabel: string;
  note?: string;
  timestamp?: string;
}

export interface ExDivAdjustDraft {
  code: string;
  name: string;
  exDate: string;
  cashPerShare: number;
  anchorHigh: number;
  creditDividendCash: boolean;
  /** Net dividend cash (RMB) credited to sharedCash when creditDividendCash is true */
  dividendCashAmount: number;
  note?: string;
  timestamp?: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatNowTimestamp(): { timestamp: string; date: string } {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  return { timestamp: `${date} ${time}`, date };
}

function makeEntryId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Estimates standard A-share transaction fees:
 * - Broker commission: 0.015% (万1.5), minimum 5 RMB
 * - Stamp duty (sell only): 0.05% (万5)
 */
export function estimateAShareTradeFee(kind: 'BUY_S7' | 'SELL_S7', grossAmount: number): number {
  if (!Number.isFinite(grossAmount) || grossAmount <= 0) return 0;
  const commission = Math.max(5, grossAmount * 0.00015);
  const stampDuty = kind === 'SELL_S7' ? grossAmount * 0.0005 : 0;
  return round2(commission + stampDuty);
}

/**
 * Applies a confirmed S7棘轮 buy fill to portfolio config and produces a reversible journal entry.
 */
export function applyQuickBuyToConfig(
  config: PortfolioConfig,
  draft: QuickBuyDraft,
): { nextConfig: PortfolioConfig; entry: TradeJournalEntry } | null {
  const pos = config.stocks.find((s) => s.code === draft.code);
  if (!pos || draft.price <= 0 || draft.shares <= 0) return null;

  const gross = draft.price * draft.shares;
  const fee = Math.max(0, round2(draft.fee));
  const totalOutlay = gross + fee;
  const newTShares = pos.tShares + draft.shares;
  // Include commission in effective T average cost for honest P&L accounting
  const newTotalCost = pos.tShares * pos.tAvgCost + totalOutlay;
  const newAvg = newTShares > 0 ? round2(newTotalCost / newTShares) : 0;
  const nextTier = Math.min(4, Math.max(pos.tier, draft.tier)) as 0 | 1 | 2 | 3 | 4;

  const { timestamp: nowTs, date: nowDate } = formatNowTimestamp();
  const timestamp = draft.timestamp ?? nowTs;
  const date = timestamp.slice(0, 10) || nowDate;

  const entry: TradeJournalEntry = {
    id: makeEntryId('buy'),
    timestamp,
    date,
    code: pos.code,
    name: draft.name || pos.name,
    kind: 'BUY_S7',
    tier: draft.tier,
    price: round2(draft.price),
    shares: draft.shares,
    keepShares: 0,
    fee,
    realizedPnl: null,
    note:
      draft.note?.trim() ||
      `L${draft.tier} 限价买入 ${draft.shares} 股 @ ${draft.price.toFixed(2)}（含税费 ${fee.toFixed(2)}）`,
    beforeSnapshot: {
      sharedCash: config.sharedCash,
      position: structuredClone(pos),
    },
  };

  const nextCustomBuyLevels = (() => {
    const idx = Math.max(0, Math.min(3, draft.tier - 1));
    const base: [number | null, number | null, number | null, number | null] =
      pos.customBuyLevels ? [...pos.customBuyLevels] : [null, null, null, null];
    base[idx] = round2(draft.price);
    return base;
  })();

  const nextConfig: PortfolioConfig = {
    ...config,
    sharedCash: Math.max(0, round2(config.sharedCash - totalOutlay)),
    stocks: config.stocks.map((s) =>
      s.code === pos.code
        ? {
            ...s,
            tShares: newTShares,
            tAvgCost: newAvg,
            tier: nextTier,
            lockedHigh: s.lockedHigh ?? round2(draft.anchorHigh),
            customBuyLevels: nextCustomBuyLevels,
          }
        : s,
    ),
  };

  return { nextConfig, entry };
}

/**
 * Applies a confirmed S7棘轮 take-profit sell (100% full sell or 卖三留一) to portfolio config
 * and produces a reversible journal entry with net realized P&L.
 */
export function applyQuickSellToConfig(
  config: PortfolioConfig,
  draft: QuickSellDraft,
): { nextConfig: PortfolioConfig; entry: TradeJournalEntry } | null {
  const pos = config.stocks.find((s) => s.code === draft.code);
  if (!pos || draft.price <= 0 || draft.sellShares <= 0) return null;

  const fee = Math.max(0, round2(draft.fee));
  const grossProceeds = draft.price * draft.sellShares;
  const netProceeds = Math.max(0, grossProceeds - fee);
  const keepShares = Math.max(0, Math.min(pos.tShares - draft.sellShares, draft.keepShares));

  // Realized P&L on sold shares (+ unrealized value locked into kept base shares at execution price)
  const costBasisOfT = pos.tShares * pos.tAvgCost;
  const soldAndKeptValue = netProceeds + keepShares * draft.price;
  const realizedPnl = pos.tAvgCost > 0 ? round2(soldAndKeptValue - costBasisOfT) : null;

  const { timestamp: nowTs, date: nowDate } = formatNowTimestamp();
  const timestamp = draft.timestamp ?? nowTs;
  const date = timestamp.slice(0, 10) || nowDate;

  const entry: TradeJournalEntry = {
    id: makeEntryId('sell'),
    timestamp,
    date,
    code: pos.code,
    name: draft.name || pos.name,
    kind: 'SELL_S7',
    tier: pos.tier,
    price: round2(draft.price),
    shares: draft.sellShares,
    keepShares,
    fee,
    realizedPnl,
    note:
      draft.note?.trim() ||
      (keepShares > 0
        ? `${draft.modeLabel}：卖 ${draft.sellShares} 股 @ ${draft.price.toFixed(2)}，留 ${keepShares} 股转底仓`
        : `${draft.modeLabel}：卖 ${draft.sellShares} 股 @ ${draft.price.toFixed(2)}（T均价 ${pos.tAvgCost.toFixed(2)}）`),
    beforeSnapshot: {
      sharedCash: config.sharedCash,
      position: structuredClone(pos),
    },
  };

  const nextConfig: PortfolioConfig = {
    ...config,
    sharedCash: round2(config.sharedCash + netProceeds),
    stocks: config.stocks.map((s) =>
      s.code === pos.code
        ? {
            ...s,
            baseShares: s.baseShares + keepShares,
            tShares: 0,
            tAvgCost: 0,
            tier: 0,
            lockedHigh: null,
            customBuyLevels: undefined,
          }
        : s,
    ),
  };

  return { nextConfig, entry };
}

/**
 * Rule #4 Ex-Dividend One-Click Adjustment:
 * Deducts `cashPerShare` equally from lockedHigh (fixing from current anchorHigh if unlocked)
 * and T-position average cost (if holding T-shares), and optionally credits dividend cash to sharedCash.
 */
export function applyExDivAdjustToConfig(
  config: PortfolioConfig,
  draft: ExDivAdjustDraft,
): { nextConfig: PortfolioConfig; entry: TradeJournalEntry } | null {
  const pos = config.stocks.find((s) => s.code === draft.code);
  if (!pos || draft.cashPerShare <= 0) return null;

  const baseAnchor = pos.lockedHigh !== null && pos.lockedHigh > 0 ? pos.lockedHigh : draft.anchorHigh;
  const nextLockedHigh = baseAnchor > 0 ? round2(Math.max(0.01, baseAnchor - draft.cashPerShare)) : pos.lockedHigh;
  const nextTAvgCost =
    pos.tShares > 0 && pos.tAvgCost > 0
      ? round2(Math.max(0.01, pos.tAvgCost - draft.cashPerShare))
      : pos.tAvgCost;
  const nextCustomBuyLevels = pos.customBuyLevels
    ? ([0, 1, 2, 3].map((i) => {
        const v = pos.customBuyLevels?.[i];
        return v !== null && v !== undefined && v > 0
          ? round2(Math.max(0.01, v - draft.cashPerShare))
          : null;
      }) as [number | null, number | null, number | null, number | null])
    : undefined;
  const divCash = draft.creditDividendCash ? Math.max(0, round2(draft.dividendCashAmount)) : 0;

  const { timestamp: nowTs, date: nowDate } = formatNowTimestamp();
  const timestamp = draft.timestamp ?? nowTs;
  const date = timestamp.slice(0, 10) || nowDate;

  const parts: string[] = [`除息(${draft.exDate})派息 ${draft.cashPerShare.toFixed(3)} 元/股`];
  if (nextLockedHigh !== null) {
    parts.push(`锁定高点 ${baseAnchor.toFixed(2)} → ${nextLockedHigh.toFixed(2)}`);
  }
  if (pos.tShares > 0 && pos.tAvgCost > 0) {
    parts.push(`T均价 ${pos.tAvgCost.toFixed(2)} → ${nextTAvgCost.toFixed(2)}`);
  }
  if (divCash > 0) {
    parts.push(`分红入现金池 +${divCash.toFixed(0)} 元`);
  }

  const entry: TradeJournalEntry = {
    id: makeEntryId('exdiv'),
    timestamp,
    date,
    code: pos.code,
    name: draft.name || pos.name,
    kind: 'EX_DIV_ADJUST',
    price: round2(draft.cashPerShare),
    shares: pos.baseShares + pos.tShares,
    keepShares: 0,
    fee: 0,
    realizedPnl: divCash > 0 ? divCash : null,
    note: draft.note?.trim() || parts.join(' · '),
    beforeSnapshot: {
      sharedCash: config.sharedCash,
      position: structuredClone(pos),
    },
  };

  const nextConfig: PortfolioConfig = {
    ...config,
    sharedCash: round2(config.sharedCash + divCash),
    stocks: config.stocks.map((s) =>
      s.code === pos.code
        ? {
            ...s,
            lockedHigh: nextLockedHigh,
            tAvgCost: nextTAvgCost,
            ...(nextCustomBuyLevels ? { customBuyLevels: nextCustomBuyLevels } : {}),
          }
        : s,
    ),
  };

  return { nextConfig, entry };
}

/**
 * Undoes the latest journal entry, restoring exact sharedCash and stock position snapshot.
 */
export function undoLatestJournalEntry(
  config: PortfolioConfig,
  journal: TradeJournalEntry[],
  entryId: string,
): { nextConfig: PortfolioConfig; nextJournal: TradeJournalEntry[]; undone: TradeJournalEntry } | null {
  if (journal.length === 0 || journal[0].id !== entryId) return null;
  const target = journal[0];
  const exists = config.stocks.some((s) => s.code === target.code);

  const nextStocks: StockPosition[] = exists
    ? config.stocks.map((s) =>
        s.code === target.code ? structuredClone(target.beforeSnapshot.position) : s,
      )
    : [...config.stocks, structuredClone(target.beforeSnapshot.position)];

  const nextConfig: PortfolioConfig = {
    ...config,
    sharedCash: target.beforeSnapshot.sharedCash,
    stocks: nextStocks,
  };

  return {
    nextConfig,
    nextJournal: journal.slice(1),
    undone: target,
  };
}

export function summarizeTradeJournal(journal: TradeJournalEntry[]): TradeJournalSummary {
  let buyCount = 0;
  let sellCount = 0;
  let exDivCount = 0;
  let realizedTPnl = 0;
  let totalFees = 0;
  let totalDivCredited = 0;
  let keptBaseShares = 0;

  for (const e of journal) {
    totalFees += e.fee;
    if (e.kind === 'BUY_S7') {
      buyCount++;
    } else if (e.kind === 'SELL_S7') {
      sellCount++;
      keptBaseShares += e.keepShares;
      if (e.realizedPnl !== null) realizedTPnl += e.realizedPnl;
    } else if (e.kind === 'EX_DIV_ADJUST') {
      exDivCount++;
      if (e.realizedPnl !== null) totalDivCredited += e.realizedPnl;
    }
  }

  return {
    totalEntries: journal.length,
    buyCount,
    sellCount,
    exDivCount,
    realizedTPnl: round2(realizedTPnl),
    totalFees: round2(totalFees),
    totalDivCredited: round2(totalDivCredited),
    keptBaseShares,
  };
}
