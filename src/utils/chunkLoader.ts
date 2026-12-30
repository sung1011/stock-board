export type PendingViewMode = 'single' | 'grid' | 'radar' | 'sectors';

const CHUNK_RELOAD_STORAGE_KEY = 's7_chunk_reload_at';
const PENDING_VIEW_MODE_KEY = 's7_pending_view_mode';
const RELOAD_COOLDOWN_MS = 60_000;
const VERSION_CHECK_TIMEOUT_MS = 4_000;

const VALID_VIEW_MODES = new Set<PendingViewMode>(['single', 'grid', 'radar', 'sectors']);

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /unable to preload css/i,
  /loading chunk [\w-]+ failed/i,
  /loading css chunk [\w-]+ failed/i,
  /chunkloaderror/i,
];

/**
 * Detects whether an error stems from a failed ES dynamic import / Vite asset preload
 * (network blip, Service Worker HTML fallback, or post-deploy stale chunk hash 404).
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'string') {
    return CHUNK_ERROR_PATTERNS.some((re) => re.test(error));
  }
  if (typeof error === 'object') {
    const record = error as { name?: unknown; message?: unknown };
    if (typeof record.name === 'string' && /chunkloaderror/i.test(record.name)) {
      return true;
    }
    if (typeof record.message === 'string') {
      return CHUNK_ERROR_PATTERNS.some((re) => re.test(record.message as string));
    }
  }
  return false;
}

/**
 * Normalizes a Vite module script src (e.g. "./assets/index-DdLTiT06.js" or
 * "https://host/stock-board/assets/index-DdLTiT06.js") into a comparable asset path.
 */
export function normalizeEntryScriptPath(rawSrc: string | null | undefined): string | null {
  if (!rawSrc) return null;
  const trimmed = rawSrc.trim();
  if (!trimmed) return null;
  const withoutQuery = trimmed.split(/[?#]/, 1)[0] ?? '';
  const assetsMatch = withoutQuery.match(/(?:^|\/)(assets\/[^/\s"']+\.m?js)$/i);
  if (assetsMatch) {
    return assetsMatch[1];
  }
  return null;
}

/**
 * Extracts the Vite entry module script asset path from an index.html document string.
 */
export function extractEntryScriptPath(html: string): string | null {
  if (!html) return null;
  const scriptTagRe = /<script\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptTagRe.exec(html)) !== null) {
    const tag = match[0];
    if (!/\btype\s*=\s*["']?module["']?/i.test(tag)) continue;
    const srcMatch = tag.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const rawSrc = srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? null;
    const normalized = normalizeEntryScriptPath(rawSrc);
    if (normalized) return normalized;
  }
  return null;
}

/**
 * Reads the currently loaded Vite entry script asset path from the live DOM.
 */
export function getCurrentEntryScriptPath(doc?: Pick<Document, 'querySelectorAll'>): string | null {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc) return null;
  const scripts = targetDoc.querySelectorAll('script[type="module"][src]');
  for (let i = 0; i < scripts.length; i += 1) {
    const normalized = normalizeEntryScriptPath(scripts[i]?.getAttribute('src'));
    if (normalized) return normalized;
  }
  return null;
}

export interface NewerEntryCheckOptions {
  fetchImpl?: typeof fetch;
  currentEntryPath?: string | null;
  isOnline?: boolean;
  indexUrl?: string;
  timeoutMs?: number;
}

/**
 * Checks whether the server is currently serving a newer index.html whose entry
 * script hash differs from the running page (proving a stale deployment 404).
 */
export async function hasNewerDeployedEntry(
  options: NewerEntryCheckOptions = {},
): Promise<boolean> {
  const online =
    options.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine !== false : true);
  if (!online) return false;

  const currentEntry =
    options.currentEntryPath !== undefined
      ? options.currentEntryPath
      : getCurrentEntryScriptPath();
  if (!currentEntry) return false;

  const fetchFn = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return false;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutMs = options.timeoutMs ?? VERSION_CHECK_TIMEOUT_MS;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const res = await fetchFn(options.indexUrl ?? './index.html', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'Cache-Control': 'no-cache' },
      signal: controller?.signal,
    });
    if (!res.ok) return false;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.includes('text/html')) return false;
    const html = await res.text();
    const remoteEntry = extractEntryScriptPath(html);
    return Boolean(remoteEntry && remoteEntry !== currentEntry);
  } catch {
    return false;
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

export function savePendingViewMode(
  mode: PendingViewMode,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.sessionStorage
          : null;
    target?.setItem(PENDING_VIEW_MODE_KEY, mode);
  } catch {
    // Ignore storage errors in private/restricted browsers
  }
}

export function consumePendingViewMode(
  storage?: Pick<Storage, 'getItem' | 'removeItem'> | null,
): PendingViewMode | null {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.sessionStorage
          : null;
    if (!target) return null;
    const raw = target.getItem(PENDING_VIEW_MODE_KEY);
    if (!raw) return null;
    target.removeItem(PENDING_VIEW_MODE_KEY);
    return VALID_VIEW_MODES.has(raw as PendingViewMode) ? (raw as PendingViewMode) : null;
  } catch {
    return null;
  }
}

export interface SafeReloadOptions {
  pendingViewMode?: PendingViewMode;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  reloadFn?: () => void;
  now?: number;
  cooldownMs?: number;
}

/**
 * Reloads the page cleanly, giving any registered Service Worker at most 400ms
 * to check for an updated script before reloading so offline/flaky networks never stall.
 */
export function reloadAppWithSwRefresh(options: {
  pendingViewMode?: PendingViewMode;
  storage?: Pick<Storage, 'setItem'> | null;
  reloadFn?: () => void;
} = {}): boolean {
  if (options.pendingViewMode) {
    savePendingViewMode(options.pendingViewMode, options.storage);
  }

  const reload =
    options.reloadFn ??
    (typeof window !== 'undefined' ? () => window.location.reload() : undefined);
  if (!reload) return false;

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    let reloaded = false;
    const fireReload = () => {
      if (reloaded) return;
      reloaded = true;
      reload();
    };
    const fallbackTimer = setTimeout(fireReload, 400);
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.update())
      .catch(() => {})
      .finally(() => {
        clearTimeout(fallbackTimer);
        fireReload();
      });
    return true;
  }

  reload();
  return true;
}

/**
 * Triggers a single guarded page reload (with cooldown to prevent infinite reload loops)
 * when a newer deployment invalidates lazy-loaded chunk hashes.
 */
export function triggerSafeChunkReload(options: SafeReloadOptions = {}): boolean {
  const now = options.now ?? Date.now();
  const cooldownMs = options.cooldownMs ?? RELOAD_COOLDOWN_MS;
  const storage =
    options.storage !== undefined
      ? options.storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;

  try {
    const lastReloadRaw = storage?.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastReloadAt = lastReloadRaw ? Number(lastReloadRaw) : Number.NaN;
    if (Number.isFinite(lastReloadAt) && now - lastReloadAt < cooldownMs) {
      return false;
    }
    storage?.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
  } catch {
    // Proceed even if sessionStorage is restricted, unless reloadFn is unavailable
  }

  return reloadAppWithSwRefresh({
    pendingViewMode: options.pendingViewMode,
    storage,
    reloadFn: options.reloadFn,
  });
}

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export interface ChunkRetryOptions {
  /** Number of automatic retries after the initial attempt (default: 2) */
  retries?: number;
  /** Backoff delays in ms before each retry (default: [400, 1200]) */
  retryDelaysMs?: number[];
  /** Optional view mode to restore if a stale deploy forces a safe page reload */
  pendingViewMode?: PendingViewMode;
  /** Internal testing hooks */
  waitFn?: (ms: number) => Promise<void>;
  checkNewerDeploy?: () => Promise<boolean>;
  triggerReload?: () => boolean;
  reloadFallbackMs?: number;
}

/**
 * Executes a dynamic ES module import with:
 * 1. Short exponential-backoff retries for transient GitHub Pages / mobile network blips.
 * 2. Live index.html entry-hash check to detect post-deploy stale chunk 404s and reload once.
 * 3. Clean error propagation to ErrorBoundary when offline or still unreachable.
 */
export async function loadModuleWithRetry<T>(
  importer: () => Promise<T>,
  options: ChunkRetryOptions = {},
): Promise<T> {
  const retries = options.retries ?? 2;
  const delays = options.retryDelaysMs ?? [400, 1200];
  const wait = options.waitFn ?? defaultWait;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await importer();
    } catch (err) {
      lastError = err;
      if (!isChunkLoadError(err)) {
        throw err;
      }
      if (attempt < retries) {
        const delayMs = delays[attempt] ?? delays[delays.length - 1] ?? 1000;
        await wait(delayMs);
      }
    }
  }

  // All transient retries failed with a chunk load error: check if a new deploy wiped old hashes
  const checkDeploy = options.checkNewerDeploy ?? (() => hasNewerDeployedEntry());
  const isStaleDeploy = await checkDeploy().catch(() => false);
  if (isStaleDeploy) {
    const doReload =
      options.triggerReload ??
      (() => triggerSafeChunkReload({ pendingViewMode: options.pendingViewMode }));
    if (doReload()) {
      // Hold suspense briefly while the browser navigates/reloads to avoid flashing an error card
      const fallbackMs = options.reloadFallbackMs ?? 4_000;
      await wait(fallbackMs);
    }
  }

  throw lastError;
}
