export type CashPoolInputMode = 'broker_total' | 'broker_cash' | 'direct';

export interface CashPoolInputPrefs {
  mode: CashPoolInputMode;
  otherStockValue: number;
  mmfCash: number;
  offExchangeCash: number;
}

export const DEFAULT_CASH_POOL_INPUT_PREFS: CashPoolInputPrefs = {
  mode: 'broker_total',
  otherStockValue: 0,
  mmfCash: 0,
  offExchangeCash: 0,
};

export interface HoldingValuationItem {
  code: string;
  name: string;
  baseShares: number;
  tShares: number;
  price: number;
}

export interface HoldingValuationComputed extends HoldingValuationItem {
  totalShares: number;
  marketValue: number;
  missingQuote: boolean;
}

export interface BrokerTotalCalcResult {
  items: HoldingValuationComputed[];
  boardStockValue: number;
  hasMissingQuote: boolean;
  rawDerivedCash: number;
  derivedCash: number;
  deficit: number;
  totalPortfolioEquity: number;
}

export interface BrokerCashCalcResult {
  availableCash: number;
  mmfCash: number;
  offExchangeCash: number;
  derivedCash: number;
  totalPortfolioEquity: number;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function sanitizeMoney(n: number): number {
  return Number.isFinite(n) ? Math.max(0, round2(n)) : 0;
}

export function computeHoldingValuations(items: HoldingValuationItem[]): {
  items: HoldingValuationComputed[];
  boardStockValue: number;
  hasMissingQuote: boolean;
} {
  let sum = 0;
  let hasMissingQuote = false;
  const computed: HoldingValuationComputed[] = items.map((item) => {
    const baseShares = Math.max(0, Math.round(Number(item.baseShares) || 0));
    const tShares = Math.max(0, Math.round(Number(item.tShares) || 0));
    const totalShares = baseShares + tShares;
    const price = Number.isFinite(item.price) && item.price > 0 ? item.price : 0;
    const missingQuote = totalShares > 0 && price <= 0;
    if (missingQuote) hasMissingQuote = true;
    const marketValue = round2(totalShares * price);
    sum += marketValue;
    return {
      ...item,
      baseShares,
      tShares,
      price,
      totalShares,
      marketValue,
      missingQuote,
    };
  });

  return {
    items: computed,
    boardStockValue: round2(sum),
    hasMissingQuote,
  };
}

/**
 * Inverse formula for initializing the broker total assets box from an existing sharedCash
 * without drifting when prices or trades update between modal opens.
 */
export function deriveBrokerTotalFromSharedCash(
  sharedCash: number,
  boardStockValue: number,
  otherStockValue = 0,
  offExchangeCash = 0,
): number {
  const raw =
    sanitizeMoney(sharedCash) +
    sanitizeMoney(boardStockValue) +
    sanitizeMoney(otherStockValue) -
    sanitizeMoney(offExchangeCash);
  return Math.max(0, round2(raw));
}

/**
 * Computes sharedCash from broker app's headline Total Assets figure:
 *   sharedCash = brokerTotalAssets - boardStockValue - otherStockValue + offExchangeCash
 *
 * When any held stock is missing a live price quote, falls back to `fallbackSharedCash`
 * (if provided) to prevent mistakenly treating stock holdings as cash.
 */
export function computeFromBrokerTotal(
  brokerTotalAssets: number,
  items: HoldingValuationItem[],
  otherStockValue = 0,
  offExchangeCash = 0,
  fallbackSharedCash?: number,
): BrokerTotalCalcResult {
  const { items: computedItems, boardStockValue, hasMissingQuote } = computeHoldingValuations(items);
  const totalIn = sanitizeMoney(brokerTotalAssets);
  const otherVal = sanitizeMoney(otherStockValue);
  const offEx = sanitizeMoney(offExchangeCash);

  const rawDerivedCash = round2(totalIn - boardStockValue - otherVal + offEx);

  if (hasMissingQuote && fallbackSharedCash !== undefined) {
    const safeCash = sanitizeMoney(fallbackSharedCash);
    return {
      items: computedItems,
      boardStockValue,
      hasMissingQuote: true,
      rawDerivedCash,
      derivedCash: safeCash,
      deficit: 0,
      totalPortfolioEquity: round2(safeCash + boardStockValue),
    };
  }

  const derivedCash = Math.max(0, rawDerivedCash);
  const deficit = rawDerivedCash < 0 ? round2(-rawDerivedCash) : 0;

  return {
    items: computedItems,
    boardStockValue,
    hasMissingQuote,
    rawDerivedCash,
    derivedCash,
    deficit,
    totalPortfolioEquity: round2(derivedCash + boardStockValue),
  };
}

/**
 * Decomposes an existing sharedCash into 3 broker-app cash buckets (Tier 1 available -> Tier 2 MMF -> Tier 3 off-exchange)
 * while preserving the exact sum === sharedCash.
 * Keeps Tier 3 and Tier 2 sticky first so routine Tier 1 trades naturally reflect in `availableCash`.
 */
export function decomposeSharedCashToBrokerCash(
  sharedCash: number,
  preferredMmfCash = 0,
  preferredOffExchangeCash = 0,
): { availableCash: number; mmfCash: number; offExchangeCash: number } {
  const total = sanitizeMoney(sharedCash);
  const offExchangeCash = Math.min(total, sanitizeMoney(preferredOffExchangeCash));
  const remAfterOff = round2(total - offExchangeCash);
  const mmfCash = Math.min(remAfterOff, sanitizeMoney(preferredMmfCash));
  const availableCash = Math.max(0, round2(remAfterOff - mmfCash));
  return { availableCash, mmfCash, offExchangeCash };
}

/**
 * Sums the 3 broker-app cash tiers into sharedCash.
 */
export function computeFromBrokerCash(
  availableCash: number,
  mmfCash: number,
  offExchangeCash: number,
  boardStockValue: number,
): BrokerCashCalcResult {
  const a = sanitizeMoney(availableCash);
  const m = sanitizeMoney(mmfCash);
  const o = sanitizeMoney(offExchangeCash);
  const derivedCash = round2(a + m + o);
  return {
    availableCash: a,
    mmfCash: m,
    offExchangeCash: o,
    derivedCash,
    totalPortfolioEquity: round2(derivedCash + sanitizeMoney(boardStockValue)),
  };
}

/**
 * Suggests a practical ~50% cash-floor redline rounded to clean 1万 / 1千 / 1百 increments
 * when a user's sharedCash is smaller than their current cashFloor.
 */
export function suggestCashFloor(sharedCash: number): number | null {
  const cash = sanitizeMoney(sharedCash);
  if (cash < 1000) return null;
  const half = cash * 0.5;
  let suggested: number;
  if (half >= 20000) {
    suggested = Math.round(half / 10000) * 10000;
  } else if (half >= 2000) {
    suggested = Math.round(half / 1000) * 1000;
  } else {
    suggested = Math.round(half / 100) * 100;
  }
  return Math.max(0, Math.min(suggested, Math.floor(cash)));
}
