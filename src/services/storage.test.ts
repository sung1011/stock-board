import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PORTFOLIO, STORAGE_KEY } from '../config/defaults';
import {
  DEFAULT_ALERT_SETTINGS,
  clearAllLocalStorage,
  loadAlertRecords,
  loadAlertSettings,
  loadBacktestRange,
  loadPortfolioConfig,
  loadSeenReleaseVersion,
  loadThemePreference,
  loadTradeJournal,
  saveAlertRecords,
  saveAlertSettings,
  saveBacktestRange,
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
      savePortfolioConfig({
        ...structuredClone(DEFAULT_PORTFOLIO),
        sharedCash: 123456,
        stocks: [DEFAULT_PORTFOLIO.stocks[0]],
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
          kind: 'BUY_S5',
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
      expect(loadPortfolioConfig().sharedCash).toBe(123456);
      expect(loadPortfolioConfig().stocks).toHaveLength(1);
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
});
