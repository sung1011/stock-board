import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellRing,
  FileText,
  LayoutGrid,
  LineChart,
  Moon,
  Radar,
  RefreshCw,
  RotateCcw,
  Settings2,
  Sun,
  X,
} from 'lucide-react';
import {
  DEFAULT_PORTFOLIO,
  LOCK_CORE_HOLDINGS,
  MAX_HOLDINGS,
  MIN_HOLDINGS,
  enforceCoreHoldings,
} from './config/defaults';
import { LATEST_RELEASE, hasUnseenRelease } from './config/releases';
import { computeDefaultOneYearStartDate } from './engine/backtest';
import { evaluateLiveCrossingAlerts } from './engine/intraday';
import {
  analyzeStock,
  buildMorningTextReport,
  buildTierPresetPatch,
  computePortfolioReserve,
} from './engine/s7Ratchet';
import {
  applyExDivAdjustToConfig,
  applyQuickBuyToConfig,
  applyQuickSellToConfig,
  undoLatestJournalEntry,
  type ExDivAdjustDraft,
  type QuickBuyDraft,
  type QuickSellDraft,
} from './engine/tradeJournal';
import { playAlertSound, sendBrowserNotification } from './services/alerts';
import {
  decodeSyncToken,
  extractSyncToken,
  type CrossDeviceSyncPayload,
} from './services/configSync';
import {
  evaluateBundleCacheFreshness,
  loadCachedStockBundle,
  saveCachedStockBundle,
  type CachedBundleRecord,
} from './services/marketCache';
import {
  clearAllMarketCaches,
  fetchIntradayBundle,
  fetchLiveQuotes,
  fetchStockBundle,
  formatSymbol,
  getAShareMarketSession,
  mergeDailyWithLiveQuote,
  mergeMonthlyWithLiveQuote,
  mergeWeeklyWithLiveQuote,
} from './services/marketData';
import { clearSectorCaches } from './services/sectorData';
import {
  DEFAULT_ALERT_SETTINGS,
  clearAllLocalStorage,
  clearPwaCacheStorage,
  getSystemTheme,
  loadAlertRecords,
  loadAlertSettings,
  loadBacktestRange,
  loadPortfolioConfig,
  loadSavedThemeOverride,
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
  type PersistedBacktestRange,
} from './services/storage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HoldingsRail } from './components/HoldingsRail';
import { IntradayChart } from './components/IntradayChart';
import { StockChart } from './components/StockChart';
import { StrategyPanel } from './components/StrategyPanel';
import { ToolsMenu } from './components/ToolsMenu';
import { consumePendingViewMode, type PendingViewMode } from './utils/chunkLoader';
import { lazyWithRetry } from './utils/lazyWithRetry';
import type {
  AlertRecord,
  AlertSettings,
  IntradayBundle,
  LiveQuote,
  PortfolioConfig,
  PriceMode,
  StockAnalysis,
  StockMarketBundle,
  StockPosition,
  Timeframe,
  TradeJournalEntry,
} from './types/stock';

// Lazy-loaded heavy views & modals with automatic transient retry & stale-deploy recovery
const BacktestModal = lazyWithRetry(() =>
  import('./components/BacktestModal').then((m) => ({ default: m.BacktestModal })),
);
const ScenarioSandboxModal = lazyWithRetry(() =>
  import('./components/ScenarioSandboxModal').then((m) => ({ default: m.ScenarioSandboxModal })),
);
const CostZeroModal = lazyWithRetry(() =>
  import('./components/CostZeroModal').then((m) => ({ default: m.CostZeroModal })),
);
const SectorBoard = lazyWithRetry(
  () => import('./components/SectorBoard').then((m) => ({ default: m.SectorBoard })),
  { pendingViewMode: 'sectors' },
);
const ValueRadarBoard = lazyWithRetry(
  () => import('./components/ValueRadarBoard').then((m) => ({ default: m.ValueRadarBoard })),
  { pendingViewMode: 'radar' },
);
const MiniStockChart = lazyWithRetry(
  () => import('./components/MiniStockChart').then((m) => ({ default: m.MiniStockChart })),
  { pendingViewMode: 'grid' },
);
const PortfolioSettingsModal = lazyWithRetry(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.PortfolioSettingsModal })),
);
const QuickHoldingsModal = lazyWithRetry(() =>
  import('./components/QuickHoldingsModal').then((m) => ({ default: m.QuickHoldingsModal })),
);
const SyncImportModal = lazyWithRetry(() =>
  import('./components/SyncImportModal').then((m) => ({ default: m.SyncImportModal })),
);
const QuickTradeConfirmModal = lazyWithRetry(() =>
  import('./components/TradeJournalModals').then((m) => ({ default: m.QuickTradeConfirmModal })),
);
const ExDivAdjustModal = lazyWithRetry(() =>
  import('./components/TradeJournalModals').then((m) => ({ default: m.ExDivAdjustModal })),
);
const TradeJournalModal = lazyWithRetry(() =>
  import('./components/TradeJournalModals').then((m) => ({ default: m.TradeJournalModal })),
);
const AddStockModal = lazyWithRetry(() =>
  import('./components/Modals').then((m) => ({ default: m.AddStockModal })),
);
const RemoveStockModal = lazyWithRetry(() =>
  import('./components/Modals').then((m) => ({ default: m.RemoveStockModal })),
);
const MorningReportModal = lazyWithRetry(() =>
  import('./components/Modals').then((m) => ({ default: m.MorningReportModal })),
);
const StrategySpecModal = lazyWithRetry(() =>
  import('./components/Modals').then((m) => ({ default: m.StrategySpecModal })),
);
const InstallPwaModal = lazyWithRetry(() =>
  import('./components/Modals').then((m) => ({ default: m.InstallPwaModal })),
);
const AlertCenterModal = lazyWithRetry(() =>
  import('./components/Modals').then((m) => ({ default: m.AlertCenterModal })),
);

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function detectStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true
  );
}

export function App() {
  const [config, setConfig] = useState<PortfolioConfig>(() => loadPortfolioConfig());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadThemePreference());
  const [hasManualTheme, setHasManualTheme] = useState<boolean>(() => loadSavedThemeOverride() !== null);
  const [selectedCode, setSelectedCode] = useState<string>(() => loadPortfolioConfig().stocks[0]?.code ?? '601318');
  const [timeframe, setTimeframe] = useState<Timeframe>('daily');
  const [priceMode, setPriceMode] = useState<PriceMode>('qfq');
  const [viewMode, setViewMode] = useState<PendingViewMode>(() => consumePendingViewMode() ?? 'single');
  const [sectorRefreshSignal, setSectorRefreshSignal] = useState(0);
  const [autoPoll, setAutoPoll] = useState(true);

  const [bundles, setBundles] = useState<Record<string, StockMarketBundle>>({});
  const [intradayMap, setIntradayMap] = useState<Record<string, IntradayBundle>>({});
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<string>('');
  const [cacheBootSummary, setCacheBootSummary] = useState<string | null>(null);
  const [sessionInfo, setSessionInfo] = useState(() => getAShareMarketSession());

  const [alertSettings, setAlertSettings] = useState<AlertSettings>(() => loadAlertSettings());
  const [alertRecords, setAlertRecords] = useState<AlertRecord[]>(() => loadAlertRecords());
  const [tradeJournal, setTradeJournal] = useState<TradeJournalEntry[]>(() => loadTradeJournal());
  const [bannerAlert, setBannerAlert] = useState<AlertRecord | null>(null);
  const [seenReleaseVersion, setSeenReleaseVersion] = useState<string | null>(() => loadSeenReleaseVersion());
  const [seenReleaseBeforeOpen, setSeenReleaseBeforeOpen] = useState<string | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showRemoveModal, setShowRemoveModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showSpecModal, setShowSpecModal] = useState(false);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [showSandboxModal, setShowSandboxModal] = useState(false);
  const [showCostZeroModal, setShowCostZeroModal] = useState(false);
  const [showQuickHoldingsModal, setShowQuickHoldingsModal] = useState(false);
  const [pendingTradeModal, setPendingTradeModal] = useState<{
    mode: 'buy' | 'sell';
    code: string;
    tier?: 1 | 2 | 3 | 4;
  } | null>(null);
  const [exDivModalCode, setExDivModalCode] = useState<string | null>(null);
  const [pendingSyncPayload, setPendingSyncPayload] = useState<CrossDeviceSyncPayload | null>(null);
  const [savedBacktestRange, setSavedBacktestRange] = useState<PersistedBacktestRange | null>(() =>
    loadBacktestRange(),
  );
  const [backtestTarget, setBacktestTarget] = useState<{
    code: string;
    startDate: string;
    endDate: string | null;
    initialTab?: 'single' | 'rolling' | 'portfolio' | 'exdiv';
  } | null>(null);
  const [isStandalone, setIsStandalone] = useState(() => detectStandalonePwa());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [focusDate, setFocusDate] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; undoEntryId?: string } | null>(null);

  const toastTimer = useRef<number | null>(null);
  const prevPricesRef = useRef<Record<string, number>>({});
  const seenAlertIdsRef = useRef<Set<string>>(new Set(loadAlertRecords().map((r) => r.id)));
  const configRef = useRef(config);
  const bundlesRef = useRef(bundles);
  const alertSettingsRef = useRef(alertSettings);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    bundlesRef.current = bundles;
  }, [bundles]);

  useEffect(() => {
    alertSettingsRef.current = alertSettings;
    saveAlertSettings(alertSettings);
  }, [alertSettings]);

  useEffect(() => {
    saveAlertRecords(alertRecords);
  }, [alertRecords]);

  useEffect(() => {
    saveTradeJournal(tradeJournal);
  }, [tradeJournal]);

  const notify = useCallback((msg: string, undoEntryId?: string) => {
    setToast({ message: msg, undoEntryId });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), undoEntryId ? 6500 : 2600);
  }, []);

  // Detect incoming cross-device sync hash (`#sync=S7SYNC1:...` or legacy `#sync=S6SYNC1:...` / `#sync=S5SYNC1:...`)
  useEffect(() => {
    const checkHashSync = () => {
      const token = extractSyncToken(window.location.hash);
      if (!token) return;
      void decodeSyncToken(token)
        .then((payload) => {
          setPendingSyncPayload(payload);
        })
        .catch(() => {
          notify('同步链接无效或已损坏');
        });
    };
    checkHashSync();
    window.addEventListener('hashchange', checkHashSync);
    return () => window.removeEventListener('hashchange', checkHashSync);
  }, [notify]);

  // Apply theme attribute & sync mobile PWA status bar theme-color
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#161b22' : '#ffffff');
    }
  }, [theme]);

  // Follow OS light/dark theme automatically until the user manually toggles
  useEffect(() => {
    if (hasManualTheme || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      setTheme(e.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [hasManualTheme]);

  // Listen for browser PWA install prompt & installed event
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      setShowInstallModal(false);
      notify('已安装为桌面 App');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [notify]);

  // Persist portfolio changes
  useEffect(() => {
    savePortfolioConfig(config);
  }, [config]);

  // Derive valid selected code during render
  const activeSelectedCode = config.stocks.some((s) => s.code === selectedCode)
    ? selectedCode
    : (config.stocks[0]?.code ?? '');

  const deliverNewAlerts = useCallback((newRecords: AlertRecord[]) => {
    if (newRecords.length === 0) return;
    const settings = alertSettingsRef.current;
    for (const rec of newRecords) {
      seenAlertIdsRef.current.add(rec.id);
      if (settings.browserNotifyEnabled) {
        sendBrowserNotification(rec);
      }
    }
    if (settings.soundEnabled) {
      playAlertSound(newRecords[0].kind);
    }
    setBannerAlert(newRecords[0]);
    setAlertRecords((prev) => [...newRecords, ...prev].slice(0, 50));
  }, []);

  const evaluateAlertsForBundles = useCallback(
    (nextBundles: Record<string, StockMarketBundle>, sess: ReturnType<typeof getAShareMarketSession>) => {
      const cfg = configRef.current;
      const settings = alertSettingsRef.current;
      const stockEq = cfg.stocks.reduce(
        (acc, s) => acc + (s.baseShares + s.tShares) * (nextBundles[s.code]?.quote.price ?? 0),
        0,
      );
      const totalEq = cfg.sharedCash + stockEq;
      const reserve = computePortfolioReserve(cfg.stocks, nextBundles, cfg.params, cfg.sharedCash, sess);
      const computed: StockAnalysis[] = [];
      for (const pos of cfg.stocks) {
        const b = nextBundles[pos.code];
        if (!b) continue;
        computed.push(
          analyzeStock(
            b,
            pos,
            cfg.params,
            cfg.sharedCash,
            cfg.cashFloor,
            totalEq,
            cfg.stocks.length,
            sess,
            reserve,
          ),
        );
      }

      if (settings.enabled && computed.length > 0) {
        const nowTimeStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        const triggered = evaluateLiveCrossingAlerts(
          computed,
          prevPricesRef.current,
          seenAlertIdsRef.current,
          nowTimeStr,
        );
        deliverNewAlerts(triggered);
      }

      // Check optional 14:55 CST tail-confirm reminder (Rule #2)
      if (settings.enabled && settings.tailConfirmReminder && sess.label === '14:55 尾盘确认') {
        const tailId = `${sess.todayCst}:MARKET:TAIL_CONFIRM`;
        if (!seenAlertIdsRef.current.has(tailId)) {
          deliverNewAlerts([
            {
              id: tailId,
              timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
              date: sess.todayCst,
              code: 'MARKET',
              name: '14:55 尾盘确认',
              kind: 'TAIL_CONFIRM',
              label: '14:55 尾盘',
              price: 0,
              targetPrice: 0,
              message: '已到 14:55 尾盘确认窗口：请核对各持仓是否跌破 MA60（熊市熔断）或 MA120 ±3% 状态。',
              read: false,
            },
          ]);
        }
      }

      for (const a of computed) {
        if (a.quote.price > 0) {
          prevPricesRef.current[a.position.code] = a.quote.price;
        }
      }
    },
    [deliverNewAlerts],
  );

  const loadIntradayForCode = useCallback(
    async (code: string, market?: 'sh' | 'sz' | 'bj', fallbackPrevClose = 0) => {
      if (!code) return;
      try {
        const data = await fetchIntradayBundle(code, market, fallbackPrevClose);
        setIntradayMap((prev) => ({ ...prev, [code]: data }));
      } catch {
        // Keep previous intraday snapshot if transient fetch fails
      }
    },
    [],
  );

  const lastCachePersistRef = useRef<number>(0);

  // Load stock bundles with IndexedDB SWR cache:
  // 1. Hydrate cached K-lines/dividends/valuations immediately (<100ms cold start)
  // 2. Fetch 1 lightweight batch live quote
  // 3. Same trading day & consistent prevClose -> merge live quote only (0 historical K-line requests)
  // 4. New trading day / unseen ex-dividend / cache miss -> fetch full bundle & persist to IndexedDB
  const loadMissingBundles = useCallback(
    async (stocks: StockPosition[], forceAll = false, bypassCache = false) => {
      setRefreshing(true);
      setLoadError(null);
      try {
        const targets = forceAll ? stocks : stocks.filter((s) => !bundlesRef.current[s.code]);
        if (targets.length === 0) {
          setRefreshing(false);
          return;
        }

        const cachedMap = new Map<string, CachedBundleRecord | null>();
        if (!bypassCache) {
          const cachedEntries = await Promise.all(
            targets.map(async (s) => {
              const sym = formatSymbol(s.code, s.market);
              const rec = await loadCachedStockBundle(sym);
              return [s.code, rec] as const;
            }),
          );
          const instantBundles: Record<string, StockMarketBundle> = {};
          for (const [code, rec] of cachedEntries) {
            cachedMap.set(code, rec);
            if (rec?.bundle) {
              instantBundles[code] = rec.bundle;
            }
          }
          if (Object.keys(instantBundles).length > 0) {
            setBundles((prev) => ({ ...prev, ...instantBundles }));
            setLoadingInitial(false);
            setLastSyncTime((prev) => prev || '本地缓存');
          }
        }

        const quotesMap = await fetchLiveQuotes(targets).catch(() => ({} as Record<string, LiveQuote>));
        const sess = getAShareMarketSession();
        setSessionInfo(sess);
        const nowMs = Date.now();

        let hitCount = 0;
        let netCount = 0;
        let offlineCount = 0;
        const fetched = await Promise.all(
          targets.map(async (s) => {
            const sym = formatSymbol(s.code, s.market);
            const liveQuote = quotesMap[sym];
            const cachedRec = cachedMap.get(s.code) ?? null;
            const decision = bypassCache
              ? 'miss'
              : evaluateBundleCacheFreshness(cachedRec, liveQuote, nowMs, sess.isTrading);

            if (decision === 'fresh_merge_quote' && cachedRec && liveQuote) {
              hitCount++;
              const existing = cachedRec.bundle;
              const merged: StockMarketBundle = {
                ...existing,
                name: liveQuote.name || existing.name,
                quote: liveQuote,
                dailyBars: mergeDailyWithLiveQuote(existing.dailyBars, liveQuote),
                weeklyBars: mergeWeeklyWithLiveQuote(existing.weeklyBars, liveQuote),
                monthlyBars: mergeMonthlyWithLiveQuote(existing.monthlyBars ?? [], liveQuote),
                fetchedAt: nowMs,
              };
              await saveCachedStockBundle(merged);
              return [s.code, merged] as const;
            }

            if (decision === 'offline_fallback' && cachedRec) {
              offlineCount++;
              return [s.code, cachedRec.bundle] as const;
            }

            try {
              const bundle = await fetchStockBundle(s.code, s.market, liveQuote);
              netCount++;
              return [s.code, bundle] as const;
            } catch (err) {
              if (cachedRec?.bundle) {
                offlineCount++;
                return [s.code, cachedRec.bundle] as const;
              }
              throw err;
            }
          }),
        );

        setBundles((prev) => {
          const next = { ...prev };
          for (const [code, b] of fetched) {
            next[code] = b;
          }
          evaluateAlertsForBundles(next, sess);
          return next;
        });
        lastCachePersistRef.current = nowMs;
        if (hitCount > 0 && netCount === 0) {
          setCacheBootSummary(`本次命中缓存 ${hitCount} 只（0 次历史 K 线全量拉取）`);
        } else if (offlineCount > 0 && netCount === 0 && hitCount === 0) {
          setCacheBootSummary(`本次离线回退缓存 ${offlineCount} 只`);
        } else if (hitCount > 0 && netCount > 0) {
          setCacheBootSummary(`本次缓存命中 ${hitCount} 只 · 增量刷新 ${netCount} 只`);
        } else if (netCount > 0) {
          setCacheBootSummary(`本次全量拉取 ${netCount} 只并已写入本地缓存`);
        }
        const allOfflineFallback = offlineCount === targets.length && targets.length > 0;
        setLastSyncTime(
          allOfflineFallback ? '离线缓存' : new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        );
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : '行情数据拉取失败，请点击刷新重试');
      } finally {
        setLoadingInitial(false);
        setRefreshing(false);
      }
    },
    [evaluateAlertsForBundles],
  );

  // Initial load on mount
  const initialLoadedRef = useRef(false);
  useEffect(() => {
    if (initialLoadedRef.current) return;
    initialLoadedRef.current = true;
    void loadMissingBundles(config.stocks, true);
  }, [config.stocks, loadMissingBundles]);

  // Fetch intraday data whenever switching into 分时 / 5日 or changing selected stock in intraday mode
  useEffect(() => {
    if (timeframe !== 'intraday' && timeframe !== 'intraday5d') return;
    const pos = configRef.current.stocks.find((s) => s.code === activeSelectedCode);
    if (!pos) return;
    let cancelled = false;
    void fetchIntradayBundle(pos.code, pos.market).then((data) => {
      if (!cancelled) {
        setIntradayMap((prev) => ({ ...prev, [pos.code]: data }));
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [timeframe, activeSelectedCode]);

  // Fast batch real-time quote refresh (merges into existing daily/weekly/monthly bars, refreshes active intraday, checks alerts)
  const refreshLiveQuotes = useCallback(async () => {
    if (config.stocks.length === 0) return;
    setRefreshing(true);
    const sess = getAShareMarketSession();
    setSessionInfo(sess);
    try {
      const quotesMap = await fetchLiveQuotes(config.stocks);
      const nowMs = Date.now();
      const shouldPersist = nowMs - lastCachePersistRef.current >= 60_000;
      const refreshedByCode: Record<string, StockMarketBundle> = {};
      const prevBundles = bundlesRef.current;

      for (const s of config.stocks) {
        const sym = formatSymbol(s.code, s.market);
        const q = quotesMap[sym];
        const existing = prevBundles[s.code];
        if (q && existing) {
          refreshedByCode[s.code] = {
            ...existing,
            name: q.name || existing.name,
            quote: q,
            dailyBars: mergeDailyWithLiveQuote(existing.dailyBars, q),
            weeklyBars: mergeWeeklyWithLiveQuote(existing.weeklyBars, q),
            monthlyBars: mergeMonthlyWithLiveQuote(existing.monthlyBars ?? [], q),
            fetchedAt: nowMs,
          };
        }
      }

      const refreshedList = Object.values(refreshedByCode);
      if (refreshedList.length > 0) {
        setBundles((prev) => {
          const next = { ...prev, ...refreshedByCode };
          evaluateAlertsForBundles(next, sess);
          return next;
        });
        if (shouldPersist) {
          lastCachePersistRef.current = nowMs;
          for (const b of refreshedList) {
            void saveCachedStockBundle(b);
          }
        }
      }
      if (timeframe === 'intraday' || timeframe === 'intraday5d') {
        const pos = config.stocks.find((s) => s.code === activeSelectedCode);
        if (pos) {
          const sym = formatSymbol(pos.code, pos.market);
          void loadIntradayForCode(pos.code, pos.market, quotesMap[sym]?.prevClose ?? 0);
        }
      }
      setLastSyncTime(new Date().toLocaleTimeString('zh-CN', { hour12: false }));
    } catch {
      // Keep last good data silently on transient network blip
    } finally {
      setRefreshing(false);
    }
  }, [config.stocks, evaluateAlertsForBundles, timeframe, activeSelectedCode, loadIntradayForCode]);

  const handleClearMarketCache = useCallback(async () => {
    await clearAllMarketCaches();
    clearSectorCaches();
    setIntradayMap({});
    await loadMissingBundles(configRef.current.stocks, true, true);
    notify('已清空本地行情缓存并重新全量同步');
  }, [loadMissingBundles, notify]);

  const handleInitializeApp = useCallback(async () => {
    clearAllLocalStorage();
    clearSectorCaches();
    await Promise.all([clearAllMarketCaches(), clearPwaCacheStorage()]);

    const freshConfig = structuredClone(DEFAULT_PORTFOLIO);
    const freshAlertSettings = { ...DEFAULT_ALERT_SETTINGS };

    configRef.current = freshConfig;
    alertSettingsRef.current = freshAlertSettings;
    bundlesRef.current = {};
    prevPricesRef.current = {};
    seenAlertIdsRef.current.clear();
    lastCachePersistRef.current = 0;

    setConfig(freshConfig);
    setHasManualTheme(false);
    setTheme(getSystemTheme());
    setSelectedCode(freshConfig.stocks[0]?.code ?? '601318');
    setTimeframe('daily');
    setPriceMode('qfq');
    setViewMode('single');
    setAutoPoll(true);
    setAlertSettings(freshAlertSettings);
    setAlertRecords([]);
    setBannerAlert(null);
    setSeenReleaseVersion(null);
    setSeenReleaseBeforeOpen(null);
    setFocusDate(null);
    setBacktestTarget(null);
    setSavedBacktestRange(null);
    setTradeJournal([]);
    setPendingTradeModal(null);
    setExDivModalCode(null);
    setShowJournalModal(false);
    setIntradayMap({});
    setBundles({});
    setCacheBootSummary(null);
    setLastSyncTime('');
    setLoadingInitial(true);
    setShowSettingsModal(false);

    await loadMissingBundles(freshConfig.stocks, true, true);
    notify('已清除全部缓存并初始化默认数据');
  }, [loadMissingBundles, notify]);

  // Auto-poll: 15s on intraday during trading hours, 30s on K-line during trading hours, 90s outside
  useEffect(() => {
    if (!autoPoll) return;
    const isIntradayView = timeframe === 'intraday' || timeframe === 'intraday5d';
    const intervalMs = sessionInfo.isTrading ? (isIntradayView ? 15000 : 30000) : 90000;
    const id = window.setInterval(() => {
      void refreshLiveQuotes();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [autoPoll, sessionInfo.isTrading, timeframe, refreshLiveQuotes]);

  // Compute total portfolio equity across all held stocks + shared cash
  const totalPortfolioEquity = useMemo(() => {
    const stockSum = config.stocks.reduce((acc, s) => {
      const price = bundles[s.code]?.quote.price ?? 0;
      return acc + (s.baseShares + s.tShares) * price;
    }, 0);
    return config.sharedCash + stockSum;
  }, [config.sharedCash, config.stocks, bundles]);

  // Pass 1 (R4-Reserve): compute total in-flight martingale rescue bullets reserved across all holdings
  const portfolioReserve = useMemo(
    () => computePortfolioReserve(config.stocks, bundles, config.params, config.sharedCash, sessionInfo),
    [config.stocks, bundles, config.params, config.sharedCash, sessionInfo],
  );

  // Run S7棘轮 analysis for every holding
  const analyses = useMemo(() => {
    const map: Record<string, StockAnalysis> = {};
    for (const pos of config.stocks) {
      const b = bundles[pos.code];
      if (!b) continue;
      map[pos.code] = analyzeStock(
        b,
        pos,
        config.params,
        config.sharedCash,
        config.cashFloor,
        totalPortfolioEquity,
        config.stocks.length,
        sessionInfo,
        portfolioReserve,
      );
    }
    return map;
  }, [bundles, config, totalPortfolioEquity, sessionInfo, portfolioReserve]);

  const orderedAnalyses = useMemo(
    () => config.stocks.map((s) => analyses[s.code]).filter((a): a is StockAnalysis => Boolean(a)),
    [config.stocks, analyses],
  );

  const selectedAnalysis = analyses[activeSelectedCode] ?? orderedAnalyses[0] ?? null;

  const morningReportText = useMemo(
    () => buildMorningTextReport(orderedAnalyses, config.sharedCash, config.cashFloor, portfolioReserve),
    [orderedAnalyses, config.sharedCash, config.cashFloor, portfolioReserve],
  );

  const handleBacktestRangeChange = useCallback((startDate: string, endDate: string | null) => {
    const next: PersistedBacktestRange = { startDate, endDate };
    setSavedBacktestRange(next);
    saveBacktestRange(next);
  }, []);

  const handleOpenBacktest = useCallback(
    (
      targetCode?: string,
      explicitStartDate?: string,
      initialTab: 'single' | 'rolling' | 'portfolio' | 'exdiv' = 'single',
    ) => {
      const code = targetCode ?? selectedAnalysis?.position.code ?? activeSelectedCode;
      const targetAnalysis = analyses[code];
      const targetBundle = bundles[code];
      if (!targetAnalysis || !targetBundle || targetAnalysis.dailyBars.length < 2) {
        notify('当前标的日线数据尚未就绪，请稍候');
        return;
      }
      const latestDate =
        targetAnalysis.dailyBars[targetAnalysis.dailyBars.length - 1]?.time ??
        targetAnalysis.orderPlan.lastDate;

      let startDate: string;
      let endDate: string | null;

      if (explicitStartDate) {
        startDate = explicitStartDate;
        endDate =
          savedBacktestRange?.endDate && savedBacktestRange.endDate > explicitStartDate
            ? savedBacktestRange.endDate
            : null;
      } else if (savedBacktestRange) {
        startDate = savedBacktestRange.startDate;
        endDate = savedBacktestRange.endDate;
      } else {
        startDate = computeDefaultOneYearStartDate(latestDate);
        endDate = null;
      }

      const nextRange: PersistedBacktestRange = { startDate, endDate };
      setSavedBacktestRange(nextRange);
      saveBacktestRange(nextRange);
      setBacktestTarget({ code, startDate, endDate, initialTab });
    },
    [selectedAnalysis, activeSelectedCode, analyses, bundles, savedBacktestRange, notify],
  );

  const handleUpdatePosition = useCallback((code: string, patch: Partial<StockPosition>) => {
    setConfig((prev) => ({
      ...prev,
      stocks: prev.stocks.map((s) => (s.code === code ? { ...s, ...patch } : s)),
    }));
  }, []);

  const handleAddStock = useCallback(
    async (candidate: { code: string; market: 'sh' | 'sz' | 'bj'; name: string }) => {
      if (LOCK_CORE_HOLDINGS) {
        throw new Error('新增与更换自选股票属于付费内容，当前已锁定中国平安与招商银行');
      }
      if (config.stocks.length >= MAX_HOLDINGS) {
        throw new Error(`最多支持 ${MAX_HOLDINGS} 只持仓股票`);
      }
      if (config.stocks.some((s) => s.code === candidate.code)) {
        throw new Error(`${candidate.name} (${candidate.code}) 已在持仓中`);
      }
      const bundle = await fetchStockBundle(candidate.code, candidate.market);
      const price = bundle.quote.price || 20;
      // Suggest ~25,000 RMB per standard grid unit rounded to 100 shares
      const suggestedUnit = Math.max(100, Math.round(25000 / price / 100) * 100);

      const newPos: StockPosition = {
        code: bundle.code,
        market: bundle.market,
        name: bundle.name,
        baseShares: 0,
        unitShares: suggestedUnit,
        tShares: 0,
        tAvgCost: 0,
        tier: 0,
        lockedHigh: null,
        expectedAnnualDiv: null,
        divsPerYear: bundle.code === '601318' || bundle.code === '600036' ? 2 : null,
      };

      const nextConfig: PortfolioConfig = { ...config, stocks: [...config.stocks, newPos] };
      configRef.current = nextConfig;
      setConfig(nextConfig);
      setBundles((prev) => {
        const next = { ...prev, [bundle.code]: bundle };
        evaluateAlertsForBundles(next, sessionInfo);
        return next;
      });
      setSelectedCode(bundle.code);
      notify(`已添加 ${bundle.name} (${bundle.code}) · 默认单格 ${suggestedUnit} 股`);
    },
    [config, notify, evaluateAlertsForBundles, sessionInfo],
  );

  const handleRemoveStock = useCallback(
    (code: string) => {
      if (LOCK_CORE_HOLDINGS) return;
      if (config.stocks.length <= MIN_HOLDINGS) return;
      const target = config.stocks.find((s) => s.code === code);
      setConfig((prev) => {
        if (prev.stocks.length <= MIN_HOLDINGS) return prev;
        return {
          ...prev,
          stocks: prev.stocks.filter((s) => s.code !== code),
        };
      });
      notify(`已移出 ${target?.name ?? code}`);
    },
    [config.stocks, notify],
  );

  const handleQuickFillBuy = useCallback((code: string, tier?: 1 | 2 | 3 | 4) => {
    setPendingTradeModal({ mode: 'buy', code, tier });
  }, []);

  const handleQuickFillSell = useCallback((code: string) => {
    setPendingTradeModal({ mode: 'sell', code });
  }, []);

  const handleQuickSetTier = useCallback(
    (code: string, targetTier: 0 | 1 | 2 | 3 | 4) => {
      const targetAnalysis = analyses[code];
      const pos = configRef.current.stocks.find((s) => s.code === code);
      if (!targetAnalysis || !pos) return;
      const patch = buildTierPresetPatch(
        pos,
        targetTier,
        targetAnalysis.orderPlan.levels,
        targetAnalysis.orderPlan.anchorHigh,
        configRef.current.params.mults,
      );
      handleUpdatePosition(code, patch);
      if (targetTier === 0) {
        notify(`${pos.name} 已复位为空仓，重新追踪 L1 买点`);
      } else {
        const tpRate =
          targetTier <= 2 ? configRef.current.params.tpShallow : configRef.current.params.tpDeep;
        const sellPx = (patch.tAvgCost * (1 + tpRate)).toFixed(2);
        notify(
          `${pos.name} 已切至 L${targetTier} · T均价 ${patch.tAvgCost.toFixed(2)} · 止盈 S ${sellPx}`,
        );
      }
    },
    [analyses, handleUpdatePosition, notify],
  );

  const handleConfirmBuy = useCallback(
    (draft: QuickBuyDraft) => {
      const res = applyQuickBuyToConfig(configRef.current, draft);
      if (!res) return;
      configRef.current = res.nextConfig;
      setConfig(res.nextConfig);
      setTradeJournal((prev) => [res.entry, ...prev].slice(0, 200));
      const updatedPos = res.nextConfig.stocks.find((s) => s.code === draft.code);
      const nextTier = updatedPos?.tier ?? draft.tier;
      const tpRate =
        nextTier <= 2 ? res.nextConfig.params.tpShallow : res.nextConfig.params.tpDeep;
      const sellHint =
        updatedPos && updatedPos.tAvgCost > 0
          ? ` · 新止盈 S ${(updatedPos.tAvgCost * (1 + tpRate)).toFixed(2)}`
          : '';
      notify(
        `已记 ${res.entry.name} L${draft.tier} 已买 @ ${draft.price.toFixed(2)}${sellHint}`,
        res.entry.id,
      );
    },
    [notify],
  );

  const handleConfirmSell = useCallback(
    (draft: QuickSellDraft) => {
      const res = applyQuickSellToConfig(configRef.current, draft);
      if (!res) return;
      configRef.current = res.nextConfig;
      setConfig(res.nextConfig);
      setTradeJournal((prev) => [res.entry, ...prev].slice(0, 200));
      const pnlSuffix =
        res.entry.realizedPnl !== null
          ? `（净盈亏 ${res.entry.realizedPnl >= 0 ? '+' : ''}${res.entry.realizedPnl.toFixed(0)} 元）`
          : '';
      notify(
        draft.keepShares > 0
          ? `已记账 ${res.entry.name} 卖三留一：卖 ${draft.sellShares} 股，留 ${draft.keepShares} 股${pnlSuffix}`
          : `已记账 ${res.entry.name} 止盈全卖 @ ${draft.price.toFixed(2)}${pnlSuffix}`,
        res.entry.id,
      );
    },
    [notify],
  );

  const handleConfirmExDiv = useCallback(
    (draft: ExDivAdjustDraft) => {
      const res = applyExDivAdjustToConfig(configRef.current, draft);
      if (!res) return;
      configRef.current = res.nextConfig;
      setConfig(res.nextConfig);
      setTradeJournal((prev) => [res.entry, ...prev].slice(0, 200));
      notify(`已完成 ${res.entry.name} 除息一键调价（-${draft.cashPerShare.toFixed(3)} 元/股）`, res.entry.id);
    },
    [notify],
  );

  const handleUndoJournalEntry = useCallback(
    (entryId: string) => {
      setTradeJournal((prevJournal) => {
        const res = undoLatestJournalEntry(configRef.current, prevJournal, entryId);
        if (!res) {
          notify('仅支持撤销最新一笔记录');
          return prevJournal;
        }
        configRef.current = res.nextConfig;
        setConfig(res.nextConfig);
        notify(`已撤销：${res.undone.name} ${res.undone.note.slice(0, 24)}`);
        return res.nextJournal;
      });
    },
    [notify],
  );

  const handleApplySyncedPayload = useCallback(
    (payload: CrossDeviceSyncPayload) => {
      const normalizedConfig: PortfolioConfig = {
        ...payload.config,
        stocks: enforceCoreHoldings(payload.config.stocks),
      };
      configRef.current = normalizedConfig;
      setConfig(normalizedConfig);
      if (payload.backtestRange) {
        setSavedBacktestRange(payload.backtestRange);
        saveBacktestRange(payload.backtestRange);
      }
      const hasUnloaded = normalizedConfig.stocks.some((s) => !bundlesRef.current[s.code]);
      if (hasUnloaded) {
        void loadMissingBundles(normalizedConfig.stocks, false);
      }
      if (window.location.hash.includes('sync=')) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      notify(`已跨设备同步 ${normalizedConfig.stocks.length} 只持仓与参数`);
    },
    [loadMissingBundles, notify],
  );

  const keepAllowed = config.sharedCash >= config.cashFloor;

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-group">
            <img src="./icon.svg" alt="S7棘轮 策略看盘图标" className="brand-mark-img" />
            <div>
              <h1 className="brand-title">S7棘轮 策略看盘</h1>
              <div className="brand-sub">
                <span className={`status-dot ${sessionInfo.isTrading ? 'live' : ''}`} style={{ marginRight: 5 }} />
                {sessionInfo.label}
                {lastSyncTime ? ` · 更新 ${lastSyncTime}` : ''}
              </div>
            </div>
          </div>

          <button
            id="btn-account-summary"
            type="button"
            className="account-strip"
            onClick={() => setShowQuickHoldingsModal(true)}
            title={
              portfolioReserve.totalReservedCash > 0
                ? `在途马丁救命子弹预留 ${(portfolioReserve.totalReservedCash / 10000).toFixed(2)} 万，R4 可动用富余现金 ${(portfolioReserve.availableR4Cash / 10000).toFixed(2)} 万 · 点击照抄券商总资产/可用资金对账持仓`
                : '点击直接照抄券商总资产 / 可用资金与持股数，自动算出现金池与已买档位'
            }
          >
            <div className="account-metric">
              <span className="account-metric-label">账户总资产</span>
              <span className="account-metric-val mono">{(totalPortfolioEquity / 10000).toFixed(2)} 万</span>
            </div>
            <div className="account-divider" />
            <div className="account-metric">
              <span className="account-metric-label">共享现金池</span>
              <span className="account-metric-val mono">{(config.sharedCash / 10000).toFixed(2)} 万</span>
            </div>
            {portfolioReserve.totalReservedCash > 0 && (
              <>
                <div className="account-divider" />
                <div className="account-metric">
                  <span className="account-metric-label">预留/R4富余</span>
                  <span className="account-metric-val mono">
                    {(portfolioReserve.totalReservedCash / 10000).toFixed(1)}/{(portfolioReserve.availableR4Cash / 10000).toFixed(1)}万
                  </span>
                </div>
              </>
            )}
            <div className="account-divider" />
            <span className={`badge ${keepAllowed ? 'badge-r4-buy' : 'badge-r4-sell'}`}>
              {keepAllowed ? '允许卖三留一' : '低于红线·全卖回血'}
            </span>
          </button>

          <div className="topbar-actions">
            <div className="segmented" role="tablist" aria-label="视图模式">
              <button
                id="btn-view-single"
                type="button"
                className={`seg-btn ${viewMode === 'single' ? 'active' : ''}`}
                onClick={() => setViewMode('single')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <LineChart size={13} />
                精看
              </button>
              <button
                id="btn-view-grid"
                type="button"
                className={`seg-btn ${viewMode === 'grid' ? 'active' : ''}`}
                onClick={() => setViewMode('grid')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <LayoutGrid size={13} />
                多股同屏
              </button>
              <button
                id="btn-view-radar"
                type="button"
                className={`seg-btn ${viewMode === 'radar' ? 'active' : ''}`}
                onClick={() => setViewMode('radar')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                title="持仓横向性价比排位雷达：五维对比谁最便宜、谁最接近买点、共享现金池优先给谁"
              >
                <Radar size={13} />
                性价比
              </button>
              <button
                id="btn-view-sectors"
                type="button"
                className={`seg-btn ${viewMode === 'sectors' ? 'active' : ''}`}
                onClick={() => setViewMode('sectors')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <BarChart3 size={13} />
                板块日内
              </button>
            </div>

            <button
              id="btn-morning-report"
              type="button"
              className="btn"
              onClick={() => setShowReportModal(true)}
            >
              <FileText size={14} />
              08:40 挂单
            </button>

            <ToolsMenu
              canBacktest={Boolean(selectedAnalysis)}
              canPortfolioAnalysis={orderedAnalyses.length > 0}
              journalCount={tradeJournal.length}
              isStandalone={isStandalone}
              onOpenQuickHoldings={() => setShowQuickHoldingsModal(true)}
              onOpenBacktest={() => handleOpenBacktest()}
              onOpenSandbox={() => setShowSandboxModal(true)}
              onOpenJournal={() => setShowJournalModal(true)}
              onOpenCostZero={() => setShowCostZeroModal(true)}
              onOpenSpec={() => setShowSpecModal(true)}
              onOpenInstall={() => setShowInstallModal(true)}
            />

            <button
              id="btn-alert-center"
              type="button"
              className="btn btn-icon alert-bell-btn"
              onClick={() => {
                setSeenReleaseBeforeOpen(seenReleaseVersion);
                if (hasUnseenRelease(seenReleaseVersion)) {
                  setSeenReleaseVersion(LATEST_RELEASE.version);
                  saveSeenReleaseVersion(LATEST_RELEASE.version);
                }
                setShowAlertModal(true);
                setAlertRecords((prev) => prev.map((r) => ({ ...r, read: true })));
              }}
              title={
                hasUnseenRelease(seenReleaseVersion)
                  ? `通知中心（有新版本更新 ${LATEST_RELEASE.version}）`
                  : alertSettings.enabled
                    ? '通知中心与穿线报警（已开启）'
                    : '通知中心与穿线报警（已暂停）'
              }
              aria-label="通知中心"
            >
              {alertSettings.enabled ? <BellRing size={14} /> : <Bell size={14} />}
              {alertRecords.filter((r) => !r.read).length > 0 ? (
                <span className="alert-unread-dot">
                  {alertRecords.filter((r) => !r.read).length}
                </span>
              ) : hasUnseenRelease(seenReleaseVersion) ? (
                <span id="alert-update-red-dot" className="alert-red-dot" aria-label="有新更新" />
              ) : null}
            </button>

            <button
              id="btn-refresh"
              type="button"
              className="btn btn-icon"
              onClick={() => {
                void refreshLiveQuotes();
                if (viewMode === 'sectors') {
                  setSectorRefreshSignal((s) => s + 1);
                }
              }}
              title={autoPoll ? '立即刷新行情（自动轮询已开）' : '立即刷新行情'}
              aria-label="刷新行情"
            >
              <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            </button>

            <button
              id="btn-settings"
              type="button"
              className="btn btn-icon"
              onClick={() => setShowSettingsModal(true)}
              title="S7棘轮 策略配置与数据同步"
              aria-label="策略配置"
            >
              <Settings2 size={14} />
            </button>

            <button
              id="btn-theme-toggle"
              type="button"
              className="btn btn-icon"
              onClick={() => {
                const next = theme === 'light' ? 'dark' : 'light';
                setHasManualTheme(true);
                saveThemePreference(next);
                setTheme(next);
              }}
              title={
                theme === 'light'
                  ? `切换深色看盘模式${hasManualTheme ? '' : '（当前跟随系统）'}`
                  : `切换浅色纸墨模式${hasManualTheme ? '' : '（当前跟随系统）'}`
              }
              aria-label="切换主题"
            >
              {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            </button>
          </div>
        </div>
      </header>

      {/* Dismissible Live Crossing Alert Banner */}
      {bannerAlert && (
        <div
          id="live-alert-banner"
          className={`live-alert-banner ${
            bannerAlert.kind === 'BUY_CROSS'
              ? 'buy'
              : bannerAlert.kind === 'SELL_CROSS'
                ? 'sell'
                : 'tail'
          }`}
          role="alert"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <BellRing size={15} />
            <strong>穿线报警</strong>
            <span>{bannerAlert.message}</span>
            <span className="mono" style={{ fontSize: 11.5, opacity: 0.8 }}>
              ({bannerAlert.timestamp})
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {bannerAlert.code !== 'MARKET' && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSelectedCode(bannerAlert.code);
                  setViewMode('single');
                  setTimeframe('intraday');
                  setBannerAlert(null);
                }}
              >
                看分时
              </button>
            )}
            <button
              type="button"
              className="btn btn-icon btn-sm"
              aria-label="关闭提醒"
              onClick={() => setBannerAlert(null)}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {viewMode === 'sectors' ? (
        <ErrorBoundary title="板块日内模块暂时加载异常" pendingViewMode="sectors">
          <Suspense
            fallback={
              <main className="empty-state">
                <RefreshCw size={22} className="spin" />
                <div>正在按需加载「板块日内」模块...</div>
              </main>
            }
          >
            <SectorBoard
              holdings={config.stocks}
              theme={theme}
              autoPoll={autoPoll}
              isTrading={sessionInfo.isTrading}
              refreshSignal={sectorRefreshSignal}
              onJumpHolding={(code) => {
                setSelectedCode(code);
                setViewMode('single');
              }}
            />
          </Suspense>
        </ErrorBoundary>
      ) : loadingInitial && orderedAnalyses.length === 0 ? (
        <main className="empty-state">
          <RefreshCw size={24} className="spin" />
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>正在拉取 A 股实时行情、历史 K 线与分红数据...</div>
          <div style={{ fontSize: 12 }}>首次加载约 1~2 秒，将自动按 S7棘轮 策略标注 B/S 点位</div>
        </main>
      ) : loadError && orderedAnalyses.length === 0 ? (
        <main className="empty-state">
          <div style={{ fontWeight: 600, color: 'var(--up-color)' }}>{loadError}</div>
          <button type="button" className="btn btn-primary" onClick={() => void loadMissingBundles(config.stocks, true)}>
            重新拉取行情
          </button>
        </main>
      ) : viewMode === 'grid' ? (
        <main className="workspace grid-view">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4, flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 15 }}>多股同屏策略图（{orderedAnalyses.length} 只持仓）</h2>
              <div className="segmented">
                <button
                  type="button"
                  className={`seg-btn ${timeframe !== 'weekly' && timeframe !== 'monthly' ? 'active' : ''}`}
                  onClick={() => setTimeframe('daily')}
                >
                  日线
                </button>
                <button
                  type="button"
                  className={`seg-btn ${timeframe === 'weekly' ? 'active' : ''}`}
                  onClick={() => setTimeframe('weekly')}
                >
                  周线
                </button>
                <button
                  type="button"
                  className={`seg-btn ${timeframe === 'monthly' ? 'active' : ''}`}
                  onClick={() => setTimeframe('monthly')}
                >
                  月线
                </button>
              </div>
            </div>
            <label style={{ fontSize: 12, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={autoPoll} onChange={(e) => setAutoPoll(e.target.checked)} />
              自动刷新行情
            </label>
          </div>

          <ErrorBoundary title="多股同屏图表加载异常" pendingViewMode="grid">
            <Suspense
              fallback={
                <div className="panel empty-state">
                  <RefreshCw size={20} className="spin" />
                  <span>正在加载多股同屏视图...</span>
                </div>
              }
            >
              <div className="multi-grid">
                {orderedAnalyses.map((a) => (
                  <MiniStockChart
                    key={a.position.code}
                    analysis={a}
                    timeframe={timeframe}
                    theme={theme}
                    onSelect={() => {
                      setSelectedCode(a.position.code);
                      setViewMode('single');
                    }}
                  />
                ))}
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
      ) : viewMode === 'radar' ? (
        <ErrorBoundary title="性价比排位雷达模块暂时加载异常" pendingViewMode="radar">
          <Suspense
            fallback={
              <main className="empty-state">
                <RefreshCw size={22} className="spin" />
                <div>正在加载「性价比排位雷达」...</div>
              </main>
            }
          >
            <ValueRadarBoard
              analyses={orderedAnalyses}
              params={config.params}
              sharedCash={config.sharedCash}
              portfolioReserve={portfolioReserve}
              onJumpStock={(code) => {
                setSelectedCode(code);
                setViewMode('single');
              }}
              onOpenBacktest={(code) => handleOpenBacktest(code)}
              onOpenSandbox={(code) => {
                setSelectedCode(code);
                setShowSandboxModal(true);
              }}
            />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <main className="workspace">
          {/* Left Rail: Multi-stock holdings & signal radar */}
          <HoldingsRail
            positions={config.stocks}
            analyses={analyses}
            selectedCode={activeSelectedCode}
            onSelect={(code) => setSelectedCode(code)}
            onOpenAdd={() => setShowAddModal(true)}
            onOpenRemove={() => setShowRemoveModal(true)}
            onRemoveStock={handleRemoveStock}
            onOpenSpec={() => setShowSpecModal(true)}
          />

          {/* Center Stage: Selected Stock Hero + Intraday/K-Line Chart + Historical B/S Signal Log */}
          {selectedAnalysis ? (
            <section className="chart-stage" aria-label="主图分析区">
              {/* Stock Header Hero */}
              <div className="panel">
                <div className="stock-hero">
                  <div className="stock-hero-left">
                    <div>
                      <h2 className="stock-hero-name">
                        {selectedAnalysis.position.name}
                        <span className="mono" style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)', marginLeft: 8 }}>
                          {selectedAnalysis.position.market.toUpperCase()} {selectedAnalysis.position.code}
                        </span>
                      </h2>
                    </div>

                    <div
                      className={`stock-hero-price mono ${
                        selectedAnalysis.quote.changePct > 0
                          ? 'up'
                          : selectedAnalysis.quote.changePct < 0
                            ? 'down'
                            : 'flat'
                      }`}
                    >
                      {selectedAnalysis.quote.price.toFixed(2)}
                    </div>

                    <div
                      className={`stock-hero-chg mono ${
                        selectedAnalysis.quote.changePct > 0
                          ? 'up'
                          : selectedAnalysis.quote.changePct < 0
                            ? 'down'
                            : 'flat'
                      }`}
                    >
                      {selectedAnalysis.quote.change >= 0 ? '+' : ''}
                      {selectedAnalysis.quote.change.toFixed(2)} ({selectedAnalysis.quote.changePct >= 0 ? '+' : ''}
                      {selectedAnalysis.quote.changePct.toFixed(2)}%)
                    </div>
                  </div>

                  <div className="stock-hero-kpis mono">
                    <div
                      className="kpi-chip"
                      title={
                        selectedAnalysis.orderPlan.usingExpectedDiv
                          ? '按手动设置的预期年派息计算'
                          : selectedAnalysis.orderPlan.divsPerYearUsed
                            ? `按每年 ${selectedAnalysis.orderPlan.divsPerYearUsed} 次干净派息口径计算（防 365D 重叠虚高）`
                            : '按近 365 日滚动分红计算'
                      }
                    >
                      <span className="kpi-label">
                        {selectedAnalysis.orderPlan.usingExpectedDiv ? '预期股息率' : '干净股息率'}
                      </span>
                      <span className="kpi-val" style={{ color: 'var(--r4-buy-color)' }}>
                        {(selectedAnalysis.orderPlan.dy * 100).toFixed(2)}%
                      </span>
                    </div>
                    <div className="kpi-chip">
                      <span className="kpi-label">
                        {selectedAnalysis.orderPlan.usingExpectedDiv ? '预期年派息' : '年度干净派息'}
                      </span>
                      <span className="kpi-val">{selectedAnalysis.orderPlan.divTtm.toFixed(3)}元</span>
                    </div>
                    <div className="kpi-chip">
                      <span className="kpi-label">市净率 PB</span>
                      <span className="kpi-val">{selectedAnalysis.quote.pb > 0 ? selectedAnalysis.quote.pb.toFixed(2) : '--'}</span>
                    </div>
                    <div className="kpi-chip">
                      <span className="kpi-label">市盈率 PE</span>
                      <span className="kpi-val">{selectedAnalysis.quote.peTtm > 0 ? selectedAnalysis.quote.peTtm.toFixed(1) : '--'}</span>
                    </div>
                    <div className="kpi-chip">
                      <span className="kpi-label">成交额</span>
                      <span className="kpi-val">
                        {selectedAnalysis.quote.amountWan >= 10000
                          ? `${(selectedAnalysis.quote.amountWan / 10000).toFixed(2)}亿`
                          : `${Math.round(selectedAnalysis.quote.amountWan)}万`}
                      </span>
                    </div>
                    <div className="kpi-chip">
                      <span className="kpi-label">换手率</span>
                      <span className="kpi-val">{selectedAnalysis.quote.turnoverRate.toFixed(2)}%</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Intraday / 5D Chart OR Multi-Pane Daily/Weekly K-Line Chart */}
              <ErrorBoundary title="主图模块暂时加载异常">
                {timeframe === 'intraday' || timeframe === 'intraday5d' ? (
                  <IntradayChart
                    analysis={selectedAnalysis}
                    intraday={intradayMap[selectedAnalysis.position.code] ?? null}
                    loading={!intradayMap[selectedAnalysis.position.code]}
                    mode={timeframe}
                    onTimeframeChange={setTimeframe}
                    theme={theme}
                    alertEnabled={alertSettings.enabled}
                    onOpenAlertModal={() => {
                      setShowAlertModal(true);
                      setAlertRecords((prev) => prev.map((r) => ({ ...r, read: true })));
                    }}
                  />
                ) : (
                  <StockChart
                    analysis={selectedAnalysis}
                    timeframe={timeframe}
                    onTimeframeChange={setTimeframe}
                    priceMode={priceMode}
                    onPriceModeChange={setPriceMode}
                    theme={theme}
                    focusDate={focusDate}
                    onClearFocusDate={() => setFocusDate(null)}
                    onBacktestEntryDate={(entryDate) =>
                      handleOpenBacktest(selectedAnalysis.position.code, entryDate)
                    }
                  />
                )}
              </ErrorBoundary>

              {/* Historical B/S Signal Timeline */}
              <div className="panel">
                <div className="panel-header">
                  <h3 className="panel-title">
                    S7棘轮 历史 B/S 触发明细
                    <span className="badge badge-neutral mono">
                      共 {selectedAnalysis.dailyMarkers.length} 次 · 成T 浅{selectedAnalysis.stats.shallowTCount}/深
                      {selectedAnalysis.stats.deepTCount} · R4调仓 {selectedAnalysis.stats.r4RebalanceCount}次
                    </span>
                  </h3>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>点击任意一行定位日线图</span>
                </div>
                <div className="signal-log-wrap">
                  {selectedAnalysis.dailyMarkers.length === 0 ? (
                    <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>
                      近 2.5 年窗口内尚未触发回测信号（可切换其他标的或检查股息率参数）。
                    </div>
                  ) : (
                    <table className="signal-table">
                      <thead>
                        <tr>
                          <th style={{ width: 105 }}>日期</th>
                          <th style={{ width: 82 }}>信号</th>
                          <th style={{ width: 88 }}>成交价</th>
                          <th>策略触发依据（点击定位）</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...selectedAnalysis.dailyMarkers].reverse().map((m, idx) => (
                          <tr
                            key={`${m.time}-${m.shortLabel}-${idx}`}
                            className="clickable-row"
                            onClick={() => {
                              if (timeframe === 'intraday' || timeframe === 'intraday5d') {
                                setTimeframe('daily');
                              }
                              setFocusDate(m.time);
                            }}
                          >
                            <td className="mono">{m.time}</td>
                            <td>
                              <span
                                className={`badge ${
                                  m.kind === 'B_S7'
                                    ? 'badge-buy-soft'
                                    : m.kind === 'S_S7'
                                      ? 'badge-sell-soft'
                                      : m.kind === 'B_R4'
                                        ? 'badge-r4-buy'
                                        : 'badge-r4-sell'
                                } mono`}
                              >
                                {m.shortLabel}
                              </span>
                            </td>
                            <td className="mono" style={{ fontWeight: 600 }}>
                              {m.rawPrice.toFixed(2)}
                            </td>
                            <td style={{ color: 'var(--text-secondary)' }}>{m.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </section>
          ) : (
            <div className="panel empty-state">请选择或添加一只持仓股票</div>
          )}

          {/* Right Rail: Order Plan, R4-Reserve/R3 Diagnosis, Position Editor */}
          {selectedAnalysis && (
            <ErrorBoundary title="策略挂单面板暂时异常">
              <StrategyPanel
                analysis={selectedAnalysis}
                portfolioReserve={portfolioReserve}
                tradeJournal={tradeJournal}
                mults={config.params.mults}
                canRemove={!LOCK_CORE_HOLDINGS && config.stocks.length > MIN_HOLDINGS}
                onUpdatePosition={handleUpdatePosition}
                onQuickSetTier={handleQuickSetTier}
                onQuickFillBuy={handleQuickFillBuy}
                onQuickFillSell={handleQuickFillSell}
                onOpenExDivAdjust={(code) => setExDivModalCode(code)}
                onOpenExDivStats={(code) => handleOpenBacktest(code, undefined, 'exdiv')}
                onOpenCostZeroModal={() => setShowCostZeroModal(true)}
                onOpenQuickHoldings={() => setShowQuickHoldingsModal(true)}
                onRemoveStock={handleRemoveStock}
              />
            </ErrorBoundary>
          )}
        </main>
      )}

      {/* Lazy-Loaded Modals isolated by ErrorBoundary */}
      <ErrorBoundary title="弹框加载异常">
        <Suspense fallback={null}>
          {showAddModal && (
            <AddStockModal
              existingCodes={config.stocks.map((s) => s.code)}
              onAdd={handleAddStock}
              onClose={() => setShowAddModal(false)}
            />
          )}

          {showRemoveModal && !LOCK_CORE_HOLDINGS && (
            <RemoveStockModal
              positions={config.stocks}
              analyses={analyses}
              onRemove={handleRemoveStock}
              onClose={() => setShowRemoveModal(false)}
            />
          )}

          {showReportModal && (
            <MorningReportModal reportText={morningReportText} onClose={() => setShowReportModal(false)} />
          )}

          {showQuickHoldingsModal && (
            <QuickHoldingsModal
              config={config}
              analyses={analyses}
              onSave={(next) => {
                const normalizedNext: PortfolioConfig = {
                  ...next,
                  stocks: enforceCoreHoldings(next.stocks),
                };
                setConfig(normalizedNext);
                notify('已同步更新当前持仓、共享现金池与自动推算档位');
              }}
              onOpenStrategySettings={() => setShowSettingsModal(true)}
              onClose={() => setShowQuickHoldingsModal(false)}
            />
          )}

          {showSettingsModal && (
            <PortfolioSettingsModal
              config={config}
              backtestRange={savedBacktestRange}
              onSave={(next) => {
                const normalizedNext: PortfolioConfig = {
                  ...next,
                  stocks: enforceCoreHoldings(next.stocks),
                };
                setConfig(normalizedNext);
                const hasUnloaded = normalizedNext.stocks.some((s) => !bundles[s.code]);
                if (hasUnloaded) {
                  void loadMissingBundles(normalizedNext.stocks, false);
                }
                notify('已更新 S7棘轮 策略规则');
              }}
              onApplySyncedPayload={handleApplySyncedPayload}
              cacheBootSummary={cacheBootSummary}
              onClearMarketCache={handleClearMarketCache}
              onInitializeApp={handleInitializeApp}
              onClose={() => setShowSettingsModal(false)}
            />
          )}

          {showSpecModal && <StrategySpecModal onClose={() => setShowSpecModal(false)} />}

          {showInstallModal && (
            <InstallPwaModal
              canNativeInstall={deferredPrompt !== null}
              onTriggerNativeInstall={async () => {
                if (!deferredPrompt) return;
                await deferredPrompt.prompt();
                const choice = await deferredPrompt.userChoice;
                if (choice.outcome === 'accepted') {
                  setDeferredPrompt(null);
                  setShowInstallModal(false);
                }
              }}
              onClose={() => setShowInstallModal(false)}
            />
          )}

          {showAlertModal && (
            <AlertCenterModal
              settings={alertSettings}
              records={alertRecords}
              seenReleaseBeforeOpen={seenReleaseBeforeOpen}
              onUpdateSettings={(next) => setAlertSettings(next)}
              onClearRecords={() => {
                seenAlertIdsRef.current.clear();
                setAlertRecords([]);
                setBannerAlert(null);
                notify('已清空报警日志并重置今日去重');
              }}
              onJumpToIntraday={(code) => {
                setSelectedCode(code);
                setViewMode('single');
                setTimeframe('intraday');
              }}
              onClose={() => setShowAlertModal(false)}
            />
          )}

          {backtestTarget && analyses[backtestTarget.code] && bundles[backtestTarget.code] && (
            <BacktestModal
              analysis={analyses[backtestTarget.code]}
              bundle={bundles[backtestTarget.code]}
              allAnalyses={orderedAnalyses}
              allBundles={bundles}
              params={config.params}
              sharedCash={config.sharedCash}
              cashFloor={config.cashFloor}
              stockCount={config.stocks.length}
              initialStartDate={backtestTarget.startDate}
              initialEndDate={backtestTarget.endDate}
              initialTab={backtestTarget.initialTab}
              onRangeChange={handleBacktestRangeChange}
              onClose={() => setBacktestTarget(null)}
            />
          )}

          {showSandboxModal && orderedAnalyses.length > 0 && (
            <ScenarioSandboxModal
              analyses={orderedAnalyses}
              primaryCode={activeSelectedCode}
              params={config.params}
              sharedCash={config.sharedCash}
              cashFloor={config.cashFloor}
              onClose={() => setShowSandboxModal(false)}
            />
          )}

          {showCostZeroModal && orderedAnalyses.length > 0 && (
            <CostZeroModal
              analyses={orderedAnalyses}
              tradeJournal={tradeJournal}
              initialFocusCode={activeSelectedCode}
              onUpdatePosition={handleUpdatePosition}
              onClose={() => setShowCostZeroModal(false)}
            />
          )}

          {pendingTradeModal && analyses[pendingTradeModal.code] && (
            <QuickTradeConfirmModal
              mode={pendingTradeModal.mode}
              analysis={analyses[pendingTradeModal.code]}
              params={config.params}
              sharedCash={config.sharedCash}
              initialTier={pendingTradeModal.tier}
              onConfirmBuy={handleConfirmBuy}
              onConfirmSell={handleConfirmSell}
              onClose={() => setPendingTradeModal(null)}
            />
          )}

          {exDivModalCode && analyses[exDivModalCode] && (
            <ExDivAdjustModal
              analysis={analyses[exDivModalCode]}
              sharedCash={config.sharedCash}
              onConfirm={handleConfirmExDiv}
              onClose={() => setExDivModalCode(null)}
            />
          )}

          {showJournalModal && (
            <TradeJournalModal
              journal={tradeJournal}
              onUndoLatest={handleUndoJournalEntry}
              onClearJournal={() => {
                setTradeJournal([]);
                notify('已清空台账记录（当前持仓与现金池保持不变）');
              }}
              onClose={() => setShowJournalModal(false)}
            />
          )}

          {pendingSyncPayload && (
            <SyncImportModal
              payload={pendingSyncPayload}
              onConfirm={() => {
                handleApplySyncedPayload(pendingSyncPayload);
                setPendingSyncPayload(null);
              }}
              onCancel={() => {
                setPendingSyncPayload(null);
                if (window.location.hash.includes('sync=')) {
                  window.history.replaceState(null, '', window.location.pathname + window.location.search);
                }
              }}
            />
          )}
        </Suspense>
      </ErrorBoundary>

      {toast && (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.undoEntryId && (
            <button
              id="btn-toast-undo"
              type="button"
              className="toast-undo-btn"
              onClick={() => handleUndoJournalEntry(toast.undoEntryId!)}
            >
              <RotateCcw size={12} />
              撤销
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
