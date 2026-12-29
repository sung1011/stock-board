import type { SectorIntradaySeries, SectorQuote } from '../types/sector';
import type { BondYieldPoint, DailyBar, LiveQuote, StockMarketBundle } from '../types/stock';

const DB_NAME = 's6_stock_board_cache';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
export const CACHE_SCHEMA_VERSION = 1;

const BUNDLE_PREFIX = 'bundle:';
const EXT_DAILY_PREFIX = 'extDaily:';
const BOND_YIELDS_KEY = 'bondYields';
const SECTOR_QUOTES_KEY = 'sectorQuotes';
const SECTOR_INTRADAY_PREFIX = 'sectorIntraday:';

const BOND_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const TRADING_MAX_AGE_MS = 18 * 60 * 60 * 1000; // 18 hours within same trading day
const OFF_HOURS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days across weekends / holidays if tradeDate unchanged
const SECTOR_TRADING_INTRADAY_TTL_MS = 25 * 1000; // 25s during active A-share trading session

export interface CachedBundleRecord {
  schemaVersion: number;
  cachedAt: number;
  bundle: StockMarketBundle;
}

export interface CachedExtendedDailyRecord {
  schemaVersion: number;
  cachedAt: number;
  bars: DailyBar[];
}

export interface CachedBondYieldsRecord {
  schemaVersion: number;
  cachedAt: number;
  points: BondYieldPoint[];
}

export interface CachedSectorQuotesRecord {
  schemaVersion: number;
  cachedAt: number;
  tradeDate: string;
  quotes: Record<string, SectorQuote>;
}

export interface CachedSectorIntradayRecord {
  schemaVersion: number;
  cachedAt: number;
  series: SectorIntradaySeries;
}

export interface MarketCacheStats {
  supported: boolean;
  bundleCount: number;
  extendedCount: number;
  hasBondYields: boolean;
  hasSectorQuotes: boolean;
  sectorIntradayCount: number;
  approxKb: number;
  latestCachedAt: number | null;
}

export type CacheFreshnessDecision =
  | 'miss'
  | 'fresh_merge_quote'
  | 'stale_revalidate'
  | 'offline_fallback';

export type SectorIntradayFreshness = 'miss' | 'fresh' | 'stale';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearPersistentMarketCache(): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadCachedStockBundle(symbol: string): Promise<CachedBundleRecord | null> {
  const rec = await idbGet<CachedBundleRecord>(`${BUNDLE_PREFIX}${symbol.toLowerCase()}`);
  if (!rec || rec.schemaVersion !== CACHE_SCHEMA_VERSION || !rec.bundle) return null;
  if (!Array.isArray(rec.bundle.dailyBars) || rec.bundle.dailyBars.length === 0) return null;
  if (!Array.isArray(rec.bundle.monthlyBars) || rec.bundle.monthlyBars.length === 0) return null;
  return rec;
}

export async function saveCachedStockBundle(bundle: StockMarketBundle): Promise<void> {
  const rec: CachedBundleRecord = {
    schemaVersion: CACHE_SCHEMA_VERSION,
    cachedAt: Date.now(),
    bundle,
  };
  await idbSet(`${BUNDLE_PREFIX}${bundle.symbol.toLowerCase()}`, rec);
}

export async function loadCachedExtendedDaily(symbol: string): Promise<DailyBar[] | null> {
  const rec = await idbGet<CachedExtendedDailyRecord>(`${EXT_DAILY_PREFIX}${symbol.toLowerCase()}`);
  if (!rec || rec.schemaVersion !== CACHE_SCHEMA_VERSION || !Array.isArray(rec.bars) || rec.bars.length === 0) {
    return null;
  }
  return rec.bars;
}

export async function saveCachedExtendedDaily(symbol: string, bars: DailyBar[]): Promise<void> {
  if (bars.length === 0) return;
  const rec: CachedExtendedDailyRecord = {
    schemaVersion: CACHE_SCHEMA_VERSION,
    cachedAt: Date.now(),
    bars,
  };
  await idbSet(`${EXT_DAILY_PREFIX}${symbol.toLowerCase()}`, rec);
}

export async function loadCachedBondYields(nowMs = Date.now()): Promise<BondYieldPoint[] | null> {
  const rec = await idbGet<CachedBondYieldsRecord>(BOND_YIELDS_KEY);
  if (
    !rec ||
    rec.schemaVersion !== CACHE_SCHEMA_VERSION ||
    !Array.isArray(rec.points) ||
    rec.points.length === 0
  ) {
    return null;
  }
  if (nowMs - rec.cachedAt > BOND_TTL_MS) return null;
  return rec.points;
}

export async function saveCachedBondYields(points: BondYieldPoint[]): Promise<void> {
  if (points.length === 0) return;
  const rec: CachedBondYieldsRecord = {
    schemaVersion: CACHE_SCHEMA_VERSION,
    cachedAt: Date.now(),
    points,
  };
  await idbSet(BOND_YIELDS_KEY, rec);
}

export async function loadCachedSectorQuotes(): Promise<CachedSectorQuotesRecord | null> {
  const rec = await idbGet<CachedSectorQuotesRecord>(SECTOR_QUOTES_KEY);
  if (
    !rec ||
    rec.schemaVersion !== CACHE_SCHEMA_VERSION ||
    !rec.quotes ||
    Object.keys(rec.quotes).length === 0
  ) {
    return null;
  }
  return rec;
}

export async function saveCachedSectorQuotes(quotes: Record<string, SectorQuote>): Promise<void> {
  const values = Object.values(quotes);
  if (values.length === 0) return;
  let latestTradeDate = '';
  for (const q of values) {
    if (q.tradeDate && q.tradeDate > latestTradeDate) {
      latestTradeDate = q.tradeDate;
    }
  }
  const rec: CachedSectorQuotesRecord = {
    schemaVersion: CACHE_SCHEMA_VERSION,
    cachedAt: Date.now(),
    tradeDate: latestTradeDate,
    quotes,
  };
  await idbSet(SECTOR_QUOTES_KEY, rec);
}

export async function loadCachedSectorIntraday(symbol: string): Promise<CachedSectorIntradayRecord | null> {
  const rec = await idbGet<CachedSectorIntradayRecord>(`${SECTOR_INTRADAY_PREFIX}${symbol.toLowerCase()}`);
  if (
    !rec ||
    rec.schemaVersion !== CACHE_SCHEMA_VERSION ||
    !rec.series ||
    !Array.isArray(rec.series.points1d) ||
    rec.series.points1d.length === 0
  ) {
    return null;
  }
  return rec;
}

export async function loadCachedSectorIntradayBatch(
  symbols: string[],
): Promise<Record<string, CachedSectorIntradayRecord>> {
  const out: Record<string, CachedSectorIntradayRecord> = {};
  if (symbols.length === 0) return out;
  const db = await openCacheDb();
  if (!db) return out;

  return new Promise<Record<string, CachedSectorIntradayRecord>>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      for (const rawSym of symbols) {
        const sym = rawSym.toLowerCase();
        const req = store.get(`${SECTOR_INTRADAY_PREFIX}${sym}`);
        req.onsuccess = () => {
          const rec = req.result as CachedSectorIntradayRecord | undefined;
          if (
            rec &&
            rec.schemaVersion === CACHE_SCHEMA_VERSION &&
            rec.series &&
            Array.isArray(rec.series.points1d) &&
            rec.series.points1d.length > 0
          ) {
            out[sym] = rec;
          }
        };
      }
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => resolve(out);
      tx.onabort = () => resolve(out);
    } catch {
      resolve(out);
    }
  });
}

export async function saveCachedSectorIntraday(series: SectorIntradaySeries): Promise<void> {
  if (!series || series.points1d.length === 0) return;
  const rec: CachedSectorIntradayRecord = {
    schemaVersion: CACHE_SCHEMA_VERSION,
    cachedAt: Date.now(),
    series,
  };
  await idbSet(`${SECTOR_INTRADAY_PREFIX}${series.symbol.toLowerCase()}`, rec);
}

export async function getMarketCacheStats(): Promise<MarketCacheStats> {
  if (typeof indexedDB === 'undefined') {
    return {
      supported: false,
      bundleCount: 0,
      extendedCount: 0,
      hasBondYields: false,
      hasSectorQuotes: false,
      sectorIntradayCount: 0,
      approxKb: 0,
      latestCachedAt: null,
    };
  }
  const db = await openCacheDb();
  if (!db) {
    return {
      supported: false,
      bundleCount: 0,
      extendedCount: 0,
      hasBondYields: false,
      hasSectorQuotes: false,
      sectorIntradayCount: 0,
      approxKb: 0,
      latestCachedAt: null,
    };
  }

  return new Promise<MarketCacheStats>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const keysReq = store.getAllKeys();
      const valsReq = store.getAll();

      tx.oncomplete = () => {
        const keys = (keysReq.result as string[]) ?? [];
        const vals = (valsReq.result as Array<{ cachedAt?: number }>) ?? [];
        let bundleCount = 0;
        let extendedCount = 0;
        let hasBondYields = false;
        let hasSectorQuotes = false;
        let sectorIntradayCount = 0;
        let totalBytes = 0;
        let latestCachedAt: number | null = null;

        for (let i = 0; i < keys.length; i++) {
          const k = String(keys[i]);
          const v = vals[i];
          if (k.startsWith(BUNDLE_PREFIX)) bundleCount++;
          else if (k.startsWith(EXT_DAILY_PREFIX)) extendedCount++;
          else if (k === BOND_YIELDS_KEY) hasBondYields = true;
          else if (k === SECTOR_QUOTES_KEY) hasSectorQuotes = true;
          else if (k.startsWith(SECTOR_INTRADAY_PREFIX)) sectorIntradayCount++;

          if (v && typeof v.cachedAt === 'number') {
            latestCachedAt = latestCachedAt === null ? v.cachedAt : Math.max(latestCachedAt, v.cachedAt);
          }
          try {
            totalBytes += JSON.stringify(v).length;
          } catch {
            // ignore size estimate error
          }
        }

        resolve({
          supported: true,
          bundleCount,
          extendedCount,
          hasBondYields,
          hasSectorQuotes,
          sectorIntradayCount,
          approxKb: Math.round(totalBytes / 1024),
          latestCachedAt,
        });
      };
      tx.onerror = () =>
        resolve({
          supported: true,
          bundleCount: 0,
          extendedCount: 0,
          hasBondYields: false,
          hasSectorQuotes: false,
          sectorIntradayCount: 0,
          approxKb: 0,
          latestCachedAt: null,
        });
    } catch {
      resolve({
        supported: false,
        bundleCount: 0,
        extendedCount: 0,
        hasBondYields: false,
        hasSectorQuotes: false,
        sectorIntradayCount: 0,
        approxKb: 0,
        latestCachedAt: null,
      });
    }
  });
}

function hhmmToMinutes(hhmm: string): number | null {
  const m = hhmm.match(/^(\d{2}):(\d{2})/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return hh * 60 + mm;
}

function extractQuoteHhmm(timestamp?: string): string | null {
  if (!timestamp) return null;
  const m = timestamp.match(/\b(\d{2}:\d{2})/);
  return m ? m[1] : null;
}

/**
 * Pure cache freshness policy for sector intraday (1D/5D) curves:
 * - During active trading hours: fresh for 25s, then stale to pull new minute ticks.
 * - Off-hours / weekends / lunch break:
 *   * New trading day (liveQuote.tradeDate > series.date) -> 'stale'
 *   * Complete closed day (last point >= 14:59) or caught up with liveQuote timestamp & price -> 'fresh' (0 network calls!)
 *   * Partial earlier intraday capture that fell behind liveQuote -> 'stale' (pull remaining session)
 */
export function evaluateSectorIntradayFreshness(
  cached: CachedSectorIntradayRecord | null,
  liveQuote: SectorQuote | undefined,
  nowMs: number,
  isTrading: boolean,
  forceRefresh = false,
): SectorIntradayFreshness {
  if (forceRefresh) return 'stale';
  if (
    !cached ||
    cached.schemaVersion !== CACHE_SCHEMA_VERSION ||
    !cached.series ||
    !Array.isArray(cached.series.points1d) ||
    cached.series.points1d.length === 0
  ) {
    return 'miss';
  }

  if (isTrading) {
    return nowMs - cached.cachedAt < SECTOR_TRADING_INTRADAY_TTL_MS ? 'fresh' : 'stale';
  }

  // Off-hours / weekends / lunch break
  if (nowMs - cached.cachedAt > OFF_HOURS_MAX_AGE_MS) {
    return 'stale';
  }

  if (!liveQuote || !liveQuote.tradeDate) {
    return 'fresh';
  }

  if (liveQuote.tradeDate > cached.series.date) {
    return 'stale';
  }

  const lastPt = cached.series.points1d[cached.series.points1d.length - 1];
  const lastMins = hhmmToMinutes(lastPt.hhmm);

  // Full closed A-share session (last bar at 14:59 / 15:00) on the latest tradeDate -> finalized!
  if (lastMins !== null && lastMins >= 14 * 60 + 59) {
    return 'fresh';
  }

  // Partial session (e.g. lunch break 11:30 or cached mid-morning): verify it caught up with liveQuote
  const quoteHhmm = extractQuoteHhmm(liveQuote.timestamp);
  const quoteMins = quoteHhmm ? hhmmToMinutes(quoteHhmm) : null;
  if (quoteMins !== null && lastMins !== null) {
    // Clamp post-close settlement timestamps (e.g. 15:05 / 16:14) to 15:00 market close
    const effectiveQuoteMins = Math.min(quoteMins, 15 * 60);
    if (effectiveQuoteMins - lastMins > 2) {
      return 'stale';
    }
  }

  if (liveQuote.price > 0 && lastPt.price > 0) {
    const relDiff = Math.abs(liveQuote.price - lastPt.price) / liveQuote.price;
    if (relDiff > 0.0008) {
      return 'stale';
    }
  }

  return 'fresh';
}

/**
 * Pure cache freshness policy:
 * - 'miss': no usable cached bundle (must fetch full bundle)
 * - 'offline_fallback': live quote failed, reuse valid cached bundle gracefully
 * - 'fresh_merge_quote': same trading day & no unseen ex-dividend gap -> skip all historical fetches,
 *   merge liveQuote into cached daily/weekly/monthly bars!
 * - 'stale_revalidate': render cached bundle immediately (SWR), then refresh full history in background
 *   (new trading day, unseen ex-dividend/split prevClose shift, or expired TTL).
 */
export function evaluateBundleCacheFreshness(
  cached: CachedBundleRecord | null,
  liveQuote: LiveQuote | undefined,
  nowMs: number,
  isTrading: boolean,
): CacheFreshnessDecision {
  if (!cached || cached.schemaVersion !== CACHE_SCHEMA_VERSION) return 'miss';
  const { bundle } = cached;
  if (
    !bundle ||
    !Array.isArray(bundle.dailyBars) ||
    bundle.dailyBars.length === 0 ||
    !Array.isArray(bundle.weeklyBars) ||
    bundle.weeklyBars.length === 0 ||
    !Array.isArray(bundle.monthlyBars) ||
    bundle.monthlyBars.length === 0
  ) {
    return 'miss';
  }

  if (!liveQuote || liveQuote.price <= 0 || !liveQuote.tradeDate) {
    return 'offline_fallback';
  }

  const lastBar = bundle.dailyBars[bundle.dailyBars.length - 1];
  const prevBar = bundle.dailyBars.length >= 2 ? bundle.dailyBars[bundle.dailyBars.length - 2] : null;

  // New trading day -> show cached immediately, revalidate full history in background
  if (liveQuote.tradeDate > lastBar.time) {
    return 'stale_revalidate';
  }

  // Same trading day: check whether an unseen ex-dividend or split shifted prevClose
  if (prevBar && liveQuote.prevClose > 0 && prevBar.rawClose > 0) {
    const expectedPrevClose = Math.max(0.01, prevBar.rawClose - (lastBar.div || 0));
    const relDiff = Math.abs(liveQuote.prevClose - expectedPrevClose) / expectedPrevClose;
    if (relDiff > 0.005) {
      return 'stale_revalidate';
    }
  }

  const maxAge = isTrading ? TRADING_MAX_AGE_MS : OFF_HOURS_MAX_AGE_MS;
  if (nowMs - cached.cachedAt > maxAge) {
    return 'stale_revalidate';
  }

  return 'fresh_merge_quote';
}
