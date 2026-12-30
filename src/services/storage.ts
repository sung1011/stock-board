import {
  DEFAULT_PORTFOLIO,
  DEFAULT_STRATEGY_PARAMS,
  LEGACY_STORAGE_KEYS,
  MAX_HOLDINGS,
  STORAGE_KEY,
  enforceCoreHoldings,
} from '../config/defaults';
import {
  DEFAULT_CASH_POOL_INPUT_PREFS,
  type CashPoolInputMode,
  type CashPoolInputPrefs,
  sanitizeMoney,
} from '../engine/cashPoolInput';
import { sanitizeCustomBuyLevels } from '../engine/s7Ratchet';
import type {
  AlertRecord,
  AlertSettings,
  PortfolioConfig,
  StockPosition,
  TradeJournalEntry,
  TradeJournalKind,
} from '../types/stock';

const ALERT_SETTINGS_KEY = 's7_ratchet_alert_settings_v1';
const LEGACY_ALERT_SETTINGS_KEYS = [
  's6_ratchet_alert_settings_v1',
  's5_pro_r4_alert_settings_v1',
] as const;
const ALERT_RECORDS_KEY = 's7_ratchet_alert_records_v1';
const LEGACY_ALERT_RECORDS_KEYS = [
  's6_ratchet_alert_records_v1',
  's5_pro_r4_alert_records_v1',
] as const;

export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  enabled: true,
  soundEnabled: true,
  browserNotifyEnabled: false,
  tailConfirmReminder: true,
};

function getItemWithLegacyFallback(primaryKey: string, legacyKeys: readonly string[] = []): string | null {
  const current = window.localStorage.getItem(primaryKey);
  if (current !== null) return current;
  for (const legacyKey of legacyKeys) {
    const legacy = window.localStorage.getItem(legacyKey);
    if (legacy !== null) return legacy;
  }
  return null;
}

function parseNonNegativeNumber(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
}

export function loadPortfolioConfig(): PortfolioConfig {
  try {
    const raw = getItemWithLegacyFallback(STORAGE_KEY, LEGACY_STORAGE_KEYS);
    if (!raw) return structuredClone(DEFAULT_PORTFOLIO);
    const parsed = JSON.parse(raw) as Partial<PortfolioConfig>;
    if (!Array.isArray(parsed.stocks) || parsed.stocks.length === 0) {
      return structuredClone(DEFAULT_PORTFOLIO);
    }
    const validStocks: StockPosition[] = parsed.stocks
      .slice(0, MAX_HOLDINGS)
      .filter((s): s is StockPosition => Boolean(s && typeof s.code === 'string' && /^\d{6}$/.test(s.code)))
      .map((s) => ({
        code: s.code,
        market: s.market === 'sz' || s.market === 'bj' ? s.market : 'sh',
        name: s.name || s.code,
        baseShares: Math.max(0, Number(s.baseShares) || 0),
        unitShares: Math.max(100, Math.round((Number(s.unitShares) || 500) / 100) * 100),
        tShares: Math.max(0, Number(s.tShares) || 0),
        tAvgCost: Math.max(0, Number(s.tAvgCost) || 0),
        tier: ([0, 1, 2, 3, 4].includes(Number(s.tier)) ? Number(s.tier) : 0) as 0 | 1 | 2 | 3 | 4,
        lockedHigh:
          s.lockedHigh !== null && s.lockedHigh !== undefined && Number(s.lockedHigh) > 0
            ? Number(s.lockedHigh)
            : null,
        expectedAnnualDiv:
          s.expectedAnnualDiv !== null &&
          s.expectedAnnualDiv !== undefined &&
          Number(s.expectedAnnualDiv) > 0
            ? Number(s.expectedAnnualDiv)
            : null,
        divsPerYear:
          s.divsPerYear === null
            ? null
            : [1, 2, 4].includes(Number(s.divsPerYear))
              ? Number(s.divsPerYear)
              : s.code === '601318' || s.code === '600036'
                ? 2
                : null,
        baseCostPrice:
          s.baseCostPrice !== null && s.baseCostPrice !== undefined && Number(s.baseCostPrice) > 0
            ? Number(s.baseCostPrice)
            : null,
        priorDivReceived:
          s.priorDivReceived !== null &&
          s.priorDivReceived !== undefined &&
          Number.isFinite(Number(s.priorDivReceived)) &&
          Number(s.priorDivReceived) >= 0
            ? Number(s.priorDivReceived)
            : 0,
        priorTPnl:
          s.priorTPnl !== null &&
          s.priorTPnl !== undefined &&
          Number.isFinite(Number(s.priorTPnl))
            ? Number(s.priorTPnl)
            : 0,
        ...(sanitizeCustomBuyLevels(s.customBuyLevels)
          ? { customBuyLevels: sanitizeCustomBuyLevels(s.customBuyLevels) }
          : {}),
      }));

    if (validStocks.length === 0) return structuredClone(DEFAULT_PORTFOLIO);

    return {
      sharedCash: parseNonNegativeNumber(parsed.sharedCash, DEFAULT_PORTFOLIO.sharedCash),
      cashFloor: parseNonNegativeNumber(parsed.cashFloor, DEFAULT_PORTFOLIO.cashFloor),
      stocks: enforceCoreHoldings(validStocks),
      params: {
        ...DEFAULT_STRATEGY_PARAMS,
        ...(parsed.params ?? {}),
        steps:
          Array.isArray(parsed.params?.steps) && parsed.params.steps.length === 4
            ? (parsed.params.steps.map(Number) as [number, number, number, number])
            : [...DEFAULT_STRATEGY_PARAMS.steps],
        mults:
          Array.isArray(parsed.params?.mults) && parsed.params.mults.length === 4
            ? (parsed.params.mults.map(Number) as [number, number, number, number])
            : [...DEFAULT_STRATEGY_PARAMS.mults],
      },
    };
  } catch {
    return structuredClone(DEFAULT_PORTFOLIO);
  }
}

export function savePortfolioConfig(config: PortfolioConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors in restricted browsers
  }
}

export function getSystemTheme(): 'light' | 'dark' {
  try {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
  } catch {
    // ignore
  }
  return 'light';
}

const THEME_OVERRIDE_KEY = 's7_theme_override';
const LEGACY_THEME_OVERRIDE_KEYS = ['s6_theme_override', 's5_theme_override'] as const;

export function loadSavedThemeOverride(): 'light' | 'dark' | null {
  try {
    const saved = getItemWithLegacyFallback(THEME_OVERRIDE_KEY, LEGACY_THEME_OVERRIDE_KEYS);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return null;
}

export function loadThemePreference(): 'light' | 'dark' {
  return loadSavedThemeOverride() ?? getSystemTheme();
}

export function saveThemePreference(theme: 'light' | 'dark'): void {
  try {
    window.localStorage.setItem(THEME_OVERRIDE_KEY, theme);
  } catch {
    // ignore
  }
}

export function loadAlertSettings(): AlertSettings {
  try {
    const raw = getItemWithLegacyFallback(ALERT_SETTINGS_KEY, LEGACY_ALERT_SETTINGS_KEYS);
    if (!raw) return { ...DEFAULT_ALERT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AlertSettings>;
    return {
      ...DEFAULT_ALERT_SETTINGS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_ALERT_SETTINGS };
  }
}

export function saveAlertSettings(settings: AlertSettings): void {
  try {
    window.localStorage.setItem(ALERT_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function loadAlertRecords(): AlertRecord[] {
  try {
    const raw = getItemWithLegacyFallback(ALERT_RECORDS_KEY, LEGACY_ALERT_RECORDS_KEYS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AlertRecord[]).slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function saveAlertRecords(records: AlertRecord[]): void {
  try {
    window.localStorage.setItem(ALERT_RECORDS_KEY, JSON.stringify(records.slice(0, 50)));
  } catch {
    // ignore
  }
}

const SEEN_RELEASE_KEY = 's7_ratchet_seen_release_v1';
const LEGACY_SEEN_RELEASE_KEYS = [
  's6_ratchet_seen_release_v1',
  's5_pro_r4_seen_release_v1',
] as const;
const BACKTEST_RANGE_KEY = 's7_ratchet_backtest_range_v1';
const LEGACY_BACKTEST_RANGE_KEYS = [
  's6_ratchet_backtest_range_v1',
  's5_pro_r4_backtest_range_v1',
] as const;
const TRADE_JOURNAL_KEY = 's7_ratchet_trade_journal_v1';
const LEGACY_TRADE_JOURNAL_KEYS = [
  's6_ratchet_trade_journal_v1',
  's5_pro_r4_trade_journal_v1',
] as const;
const CASH_INPUT_PREFS_KEY = 's7_ratchet_cash_input_prefs_v1';
const LEGACY_CASH_INPUT_PREFS_KEYS = [
  's6_ratchet_cash_input_prefs_v1',
  's5_pro_r4_cash_input_prefs_v1',
] as const;

export function loadCashPoolInputPrefs(): CashPoolInputPrefs {
  try {
    const raw = getItemWithLegacyFallback(CASH_INPUT_PREFS_KEY, LEGACY_CASH_INPUT_PREFS_KEYS);
    if (!raw) return { ...DEFAULT_CASH_POOL_INPUT_PREFS };
    const parsed = JSON.parse(raw) as Partial<CashPoolInputPrefs>;
    const mode: CashPoolInputMode =
      parsed.mode === 'broker_total' || parsed.mode === 'broker_cash' || parsed.mode === 'direct'
        ? parsed.mode
        : DEFAULT_CASH_POOL_INPUT_PREFS.mode;
    return {
      mode,
      otherStockValue: sanitizeMoney(Number(parsed.otherStockValue) || 0),
      mmfCash: sanitizeMoney(Number(parsed.mmfCash) || 0),
      offExchangeCash: sanitizeMoney(Number(parsed.offExchangeCash) || 0),
    };
  } catch {
    return { ...DEFAULT_CASH_POOL_INPUT_PREFS };
  }
}

export function saveCashPoolInputPrefs(prefs: CashPoolInputPrefs): void {
  try {
    window.localStorage.setItem(
      CASH_INPUT_PREFS_KEY,
      JSON.stringify({
        mode: prefs.mode,
        otherStockValue: sanitizeMoney(prefs.otherStockValue),
        mmfCash: sanitizeMoney(prefs.mmfCash),
        offExchangeCash: sanitizeMoney(prefs.offExchangeCash),
      }),
    );
  } catch {
    // ignore
  }
}

export interface PersistedBacktestRange {
  startDate: string; // YYYY-MM-DD
  /** YYYY-MM-DD for fixed end date, or null meaning "至今" (latest trading day) */
  endDate: string | null;
}

export function loadBacktestRange(): PersistedBacktestRange | null {
  try {
    const raw = getItemWithLegacyFallback(BACKTEST_RANGE_KEY, LEGACY_BACKTEST_RANGE_KEYS);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedBacktestRange>;
    if (typeof parsed.startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(parsed.startDate)) {
      return null;
    }
    const endDate =
      parsed.endDate === null || parsed.endDate === undefined
        ? null
        : typeof parsed.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.endDate)
          ? parsed.endDate
          : null;
    return { startDate: parsed.startDate, endDate };
  } catch {
    return null;
  }
}

export function saveBacktestRange(range: PersistedBacktestRange): void {
  try {
    window.localStorage.setItem(BACKTEST_RANGE_KEY, JSON.stringify(range));
  } catch {
    // ignore
  }
}

function normalizeJournalKind(kind: unknown): TradeJournalKind {
  if (kind === 'BUY_S7' || kind === 'BUY_S6' || kind === 'BUY_S5') return 'BUY_S7';
  if (kind === 'SELL_S7' || kind === 'SELL_S6' || kind === 'SELL_S5') return 'SELL_S7';
  return 'EX_DIV_ADJUST';
}

export function loadTradeJournal(): TradeJournalEntry[] {
  try {
    const raw = getItemWithLegacyFallback(TRADE_JOURNAL_KEY, LEGACY_TRADE_JOURNAL_KEYS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as TradeJournalEntry[])
      .filter((e) => Boolean(e && typeof e.id === 'string' && typeof e.code === 'string'))
      .slice(0, 200)
      .map((e) => ({
        ...e,
        kind: normalizeJournalKind(e.kind),
      }));
  } catch {
    return [];
  }
}

export function saveTradeJournal(entries: TradeJournalEntry[]): void {
  try {
    window.localStorage.setItem(TRADE_JOURNAL_KEY, JSON.stringify(entries.slice(0, 200)));
  } catch {
    // ignore
  }
}

export function loadSeenReleaseVersion(): string | null {
  try {
    return getItemWithLegacyFallback(SEEN_RELEASE_KEY, LEGACY_SEEN_RELEASE_KEYS);
  } catch {
    return null;
  }
}

export function saveSeenReleaseVersion(version: string): void {
  try {
    window.localStorage.setItem(SEEN_RELEASE_KEY, version);
  } catch {
    // ignore
  }
}

export function clearAllLocalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove = [
      STORAGE_KEY,
      ...LEGACY_STORAGE_KEYS,
      's5_theme',
      THEME_OVERRIDE_KEY,
      ...LEGACY_THEME_OVERRIDE_KEYS,
      ALERT_SETTINGS_KEY,
      ...LEGACY_ALERT_SETTINGS_KEYS,
      ALERT_RECORDS_KEY,
      ...LEGACY_ALERT_RECORDS_KEYS,
      SEEN_RELEASE_KEY,
      ...LEGACY_SEEN_RELEASE_KEYS,
      BACKTEST_RANGE_KEY,
      ...LEGACY_BACKTEST_RANGE_KEYS,
      TRADE_JOURNAL_KEY,
      ...LEGACY_TRADE_JOURNAL_KEYS,
      CASH_INPUT_PREFS_KEY,
      ...LEGACY_CASH_INPUT_PREFS_KEYS,
    ];
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export async function clearPwaCacheStorage(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(
          (k) =>
            k.startsWith('s7-stock-board') ||
            k.startsWith('s6-stock-board') ||
            k.startsWith('s5-stock-board'),
        )
        .map((k) => caches.delete(k)),
    );
  } catch {
    // ignore
  }
}
