import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PORTFOLIO, STORAGE_KEY } from '../config/defaults';
import { DEFAULT_CASH_POOL_INPUT_PREFS } from '../engine/cashPoolInput';
import {
  DEFAULT_ALERT_SETTINGS,
  clearAllLocalStorage,
  loadAlertRecords,
  loadAlertSettings,
  loadBacktestRange,
  loadCashPoolInputPrefs,
  loadPortfolioConfig,
  loadSeenReleaseVersion,
  loadThemePreference,
  loadTradeJournal,
  saveAlertRecords,
  saveAlertSettings,
  saveBacktestRange,
  saveCashPoolInputPrefs,
  savePortfolioConfig,
  saveSeenReleaseVersion,
  saveThemePreference,
  saveTradeJournal,
} from './storage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('storage clearAllLocalStorage', () => {
  it('removes all persisted keys and restores default portfolio, theme, alerts, release, backtest range, and journal state', () => {
    const localStorageMock = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: localStorageMock });

    try {
      const customPingAn = {
        ...structuredClone(DEFAULT_PORTFOLIO.stocks[0]),
        baseShares: 4200,
        baseCostPrice: 48.5,
        customBuyLevels: [54.2, null, 46.8, 40.5] as [number | null, number | null, number | null, number | null],
      };
      savePortfolioConfig({
        ...structuredClone(DEFAULT_PORTFOLIO),
        sharedCash: 123456,
        stocks: [customPingAn],
      });
      saveThemePreference('dark');
      saveAlertSettings({ ...DEFAULT_ALERT_SETTINGS, enabled: false, soundEnabled: false });
      saveAlertRecords([
        {
          id: 'test-1',
          timestamp: '10:00:00',
          date: '2026-12-27',
          code: '601318',
          name: '中国平安',
          kind: 'BUY_CROSS',
          label: 'B-L1',
          price: 54.3,
          targetPrice: 54.31,
          message: 'test',
          read: false,
        },
      ]);
      saveSeenReleaseVersion('v1.12');
      saveBacktestRange({ startDate: '2025-07-24', endDate: '2026-06-30' });
      saveTradeJournal([
        {
          id: 'buy-1',
          timestamp: '2026-12-27 09:35:00',
          date: '2026-12-27',
          code: '601318',
          name: '中国平安',
          kind: 'BUY_S7',
          tier: 1,
          price: 54.31,
          shares: 500,
          keepShares: 0,
          fee: 5,
          realizedPnl: null,
          note: 'L1 buy',
          beforeSnapshot: {
            sharedCash: DEFAULT_PORTFOLIO.sharedCash,
            position: DEFAULT_PORTFOLIO.stocks[0],
          },
        },
      ]);

      expect(localStorageMock.getItem(STORAGE_KEY)).not.toBeNull();
      const loaded = loadPortfolioConfig();
      expect(loaded.sharedCash).toBe(123456);
      // Core holdings lock always enforces Ping An (601318) + CMB (600036) while keeping custom shares/cost
      expect(loaded.stocks.map((s) => s.code)).toEqual(['601318', '600036']);
      expect(loaded.stocks[0].baseShares).toBe(4200);
      expect(loaded.stocks[0].baseCostPrice).toBe(48.5);
      expect(loaded.stocks[0].customBuyLevels).toEqual([54.2, null, 46.8, 40.5]);
      expect(loadThemePreference()).toBe('dark');
      expect(loadAlertSettings().enabled).toBe(false);
      expect(loadAlertRecords()).toHaveLength(1);
      expect(loadSeenReleaseVersion()).toBe('v1.12');
      expect(loadBacktestRange()).toEqual({ startDate: '2025-07-24', endDate: '2026-06-30' });
      expect(loadTradeJournal()).toHaveLength(1);

      saveBacktestRange({ startDate: '2025-12-25', endDate: null });
      expect(loadBacktestRange()).toEqual({ startDate: '2025-12-25', endDate: null });

      clearAllLocalStorage();

      expect(localStorageMock.getItem(STORAGE_KEY)).toBeNull();
      expect(loadPortfolioConfig()).toEqual(DEFAULT_PORTFOLIO);
      expect(loadThemePreference()).toBe('light');
      expect(loadAlertSettings()).toEqual(DEFAULT_ALERT_SETTINGS);
      expect(loadAlertRecords()).toEqual([]);
      expect(loadSeenReleaseVersion()).toBeNull();
      expect(loadBacktestRange()).toBeNull();
      expect(loadTradeJournal()).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('strips extra non-core stocks and restores locked Ping An & CMB holdings while keeping custom fields', () => {
    const localStorageMock = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: localStorageMock });

    try {
      savePortfolioConfig({
        ...structuredClone(DEFAULT_PORTFOLIO),
        stocks: [
          {
            ...structuredClone(DEFAULT_PORTFOLIO.stocks[0]),
            baseShares: 3200,
            priorDivReceived: 28000,
            priorTPnl: 12000,
          },
          {
            code: '600900',
            market: 'sh',
            name: '长江电力',
            baseShares: 1000,
            unitShares: 500,
            tShares: 0,
            tAvgCost: 0,
            tier: 0,
            lockedHigh: null,
            expectedAnnualDiv: null,
            divsPerYear: 1,
          },
        ],
      });

      const loaded = loadPortfolioConfig();
      expect(loaded.stocks.map((s) => s.code)).toEqual(['601318', '600036']);
      expect(loaded.stocks[0].baseShares).toBe(3200);
      expect(loaded.stocks[0].priorDivReceived).toBe(28000);
      expect(loaded.stocks[0].priorTPnl).toBe(12000);
      expect(loaded.stocks[1].baseShares).toBe(DEFAULT_PORTFOLIO.stocks[1].baseShares);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('follows system prefers-color-scheme initially and respects explicit manual override', () => {
    const localStorageMock = createMemoryStorage();
    let darkSystem = true;
    vi.stubGlobal('window', {
      localStorage: localStorageMock,
      matchMedia: (query: string) => ({
        matches: query === '(prefers-color-scheme: dark)' ? darkSystem : false,
      }),
    });

    try {
      // Legacy auto-written s5_theme='light' must not block OS dark detection
      localStorageMock.setItem('s5_theme', 'light');
      expect(loadThemePreference()).toBe('dark');

      // System flips to light -> still follows light
      darkSystem = false;
      expect(loadThemePreference()).toBe('light');

      // System dark again, but user manually saves light -> manual override wins
      darkSystem = true;
      saveThemePreference('light');
      expect(loadThemePreference()).toBe('light');

      // Clearing storage restores following system (dark)
      clearAllLocalStorage();
      expect(loadThemePreference()).toBe('dark');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('preserves explicit zero sharedCash/cashFloor and persists/clears cash pool input prefs', () => {
    const localStorageMock = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: localStorageMock });

    try {
      savePortfolioConfig({
        ...structuredClone(DEFAULT_PORTFOLIO),
        sharedCash: 0,
        cashFloor: 0,
      });
      const loaded = loadPortfolioConfig();
      expect(loaded.sharedCash).toBe(0);
      expect(loaded.cashFloor).toBe(0);

      expect(loadCashPoolInputPrefs()).toEqual(DEFAULT_CASH_POOL_INPUT_PREFS);
      saveCashPoolInputPrefs({
        mode: 'broker_cash',
        otherStockValue: 35000,
        mmfCash: 80000,
        offExchangeCash: 50000,
      });
      expect(loadCashPoolInputPrefs()).toEqual({
        mode: 'broker_cash',
        otherStockValue: 35000,
        mmfCash: 80000,
        offExchangeCash: 50000,
      });

      clearAllLocalStorage();
      expect(loadCashPoolInputPrefs()).toEqual(DEFAULT_CASH_POOL_INPUT_PREFS);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('seamlessly migrates legacy s5_pro_r4_* keys, theme override, and BUY_S5/SELL_S5 journal kinds', () => {
    const localStorageMock = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: localStorageMock });

    try {
      const legacyCfg = {
        ...structuredClone(DEFAULT_PORTFOLIO),
        sharedCash: 288888,
      };
      localStorageMock.setItem('s5_pro_r4_portfolio_v1', JSON.stringify(legacyCfg));
      localStorageMock.setItem('s5_theme_override', 'dark');
      localStorageMock.setItem('s5_pro_r4_seen_release_v1', 'v1.32');
      localStorageMock.setItem(
        's5_pro_r4_trade_journal_v1',
        JSON.stringify([
          {
            id: 'legacy-buy',
            timestamp: '2026-12-27 10:00:00',
            date: '2026-12-27',
            code: '601318',
            name: '中国平安',
            kind: 'BUY_S5',
            tier: 1,
            price: 54,
            shares: 500,
            keepShares: 0,
            fee: 5,
            realizedPnl: null,
            note: 'legacy buy',
            beforeSnapshot: { sharedCash: 300000, position: DEFAULT_PORTFOLIO.stocks[0] },
          },
          {
            id: 'legacy-sell',
            timestamp: '2026-12-27 14:00:00',
            date: '2026-12-27',
            code: '601318',
            name: '中国平安',
            kind: 'SELL_S5',
            tier: 1,
            price: 56.5,
            shares: 500,
            keepShares: 0,
            fee: 20,
            realizedPnl: 1225,
            note: 'legacy sell',
            beforeSnapshot: { sharedCash: 273000, position: DEFAULT_PORTFOLIO.stocks[0] },
          },
        ]),
      );

      expect(loadPortfolioConfig().sharedCash).toBe(288888);
      expect(loadThemePreference()).toBe('dark');
      expect(loadSeenReleaseVersion()).toBe('v1.32');
      const journal = loadTradeJournal();
      expect(journal.map((j) => j.kind)).toEqual(['BUY_S7', 'SELL_S7']);

      clearAllLocalStorage();
      expect(localStorageMock.getItem('s5_pro_r4_portfolio_v1')).toBeNull();
      expect(loadPortfolioConfig()).toEqual(DEFAULT_PORTFOLIO);
      expect(loadTradeJournal()).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('seamlessly migrates legacy s6_ratchet_* keys, s6 theme override, and BUY_S6/SELL_S6 journal kinds', () => {
    const localStorageMock = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: localStorageMock });

    try {
      const legacyCfg = {
        ...structuredClone(DEFAULT_PORTFOLIO),
        sharedCash: 312345,
      };
      localStorageMock.setItem('s6_ratchet_portfolio_v1', JSON.stringify(legacyCfg));
      localStorageMock.setItem('s6_theme_override', 'light');
      localStorageMock.setItem('s6_ratchet_seen_release_v1', 'v1.33');
      localStorageMock.setItem(
        's6_ratchet_trade_journal_v1',
        JSON.stringify([
          {
            id: 'legacy-s6-buy',
            timestamp: '2026-12-29 10:00:00',
            date: '2026-12-29',
            code: '601318',
            name: '中国平安',
            kind: 'BUY_S6',
            tier: 1,
            price: 54,
            shares: 500,
            keepShares: 0,
            fee: 5,
            realizedPnl: null,
            note: 'legacy s6 buy',
            beforeSnapshot: { sharedCash: 300000, position: DEFAULT_PORTFOLIO.stocks[0] },
          },
          {
            id: 'legacy-s6-sell',
            timestamp: '2026-12-29 14:00:00',
            date: '2026-12-29',
            code: '601318',
            name: '中国平安',
            kind: 'SELL_S6',
            tier: 1,
            price: 56.5,
            shares: 500,
            keepShares: 0,
            fee: 20,
            realizedPnl: 1225,
            note: 'legacy s6 sell',
            beforeSnapshot: { sharedCash: 273000, position: DEFAULT_PORTFOLIO.stocks[0] },
          },
        ]),
      );

      expect(loadPortfolioConfig().sharedCash).toBe(312345);
      expect(loadThemePreference()).toBe('light');
      expect(loadSeenReleaseVersion()).toBe('v1.33');
      const journal = loadTradeJournal();
      expect(journal.map((j) => j.kind)).toEqual(['BUY_S7', 'SELL_S7']);

      clearAllLocalStorage();
      expect(localStorageMock.getItem('s6_ratchet_portfolio_v1')).toBeNull();
      expect(loadPortfolioConfig()).toEqual(DEFAULT_PORTFOLIO);
      expect(loadTradeJournal()).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
