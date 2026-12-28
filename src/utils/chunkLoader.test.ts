import { describe, expect, it, vi } from 'vitest';
import {
  consumePendingViewMode,
  extractEntryScriptPath,
  hasNewerDeployedEntry,
  isChunkLoadError,
  loadModuleWithRetry,
  normalizeEntryScriptPath,
  savePendingViewMode,
  triggerSafeChunkReload,
} from './chunkLoader';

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

describe('chunkLoader', () => {
  it('detects dynamic import and asset preload errors across browsers', () => {
    expect(
      isChunkLoadError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://sung1011.github.io/stock-board/assets/SectorBoard-C2kTIZZC.js',
        ),
      ),
    ).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(
      isChunkLoadError(new TypeError('error loading dynamically imported module: ./assets/a.js')),
    ).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for ./assets/index-abc.css'))).toBe(
      true,
    );

    // Non-chunk runtime errors must not be misclassified
    expect(isChunkLoadError(new ReferenceError('foo is not defined'))).toBe(false);
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(
      false,
    );
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('extracts and normalizes Vite module entry script paths from index.html', () => {
    const html = `<!doctype html>
      <html>
        <head>
          <script>window.__theme = 'dark';</script>
          <script type="module" crossorigin src="./assets/index-DdLTiT06.js"></script>
        </head>
      </html>`;
    expect(extractEntryScriptPath(html)).toBe('assets/index-DdLTiT06.js');
    expect(
      normalizeEntryScriptPath(
        'https://sung1011.github.io/stock-board/assets/index-DdLTiT06.js?v=1',
      ),
    ).toBe('assets/index-DdLTiT06.js');
    expect(normalizeEntryScriptPath('/src/main.tsx')).toBeNull();
  });

  it('detects when a newer deployment is live on index.html', async () => {
    const mockFetch = vi.fn(
      async () =>
        new Response(
          '<script type="module" crossorigin src="./assets/index-NEW99999.js"></script>',
          {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          },
        ),
    ) as unknown as typeof fetch;

    await expect(
      hasNewerDeployedEntry({
        fetchImpl: mockFetch,
        currentEntryPath: 'assets/index-DdLTiT06.js',
        isOnline: true,
      }),
    ).resolves.toBe(true);

    // Same hash => not a stale deploy
    await expect(
      hasNewerDeployedEntry({
        fetchImpl: mockFetch,
        currentEntryPath: 'assets/index-NEW99999.js',
        isOnline: true,
      }),
    ).resolves.toBe(false);

    // Offline => skips network check and returns false
    await expect(
      hasNewerDeployedEntry({
        fetchImpl: mockFetch,
        currentEntryPath: 'assets/index-DdLTiT06.js',
        isOnline: false,
      }),
    ).resolves.toBe(false);
  });

  it('retries transient chunk load failures and recovers cleanly', async () => {
    let calls = 0;
    const waits: number[] = [];
    const result = await loadModuleWithRetry(
      async () => {
        calls += 1;
        if (calls < 3) {
          throw new TypeError(
            'Failed to fetch dynamically imported module: https://sung1011.github.io/stock-board/assets/SectorBoard-C2kTIZZC.js',
          );
        }
        return { default: 'SectorBoardComponent' };
      },
      {
        retries: 2,
        retryDelaysMs: [400, 1200],
        waitFn: async (ms) => {
          waits.push(ms);
        },
        checkNewerDeploy: async () => false,
      },
    );

    expect(result).toEqual({ default: 'SectorBoardComponent' });
    expect(calls).toBe(3);
    expect(waits).toEqual([400, 1200]);
  });

  it('does not retry non-chunk runtime errors', async () => {
    let calls = 0;
    await expect(
      loadModuleWithRetry(
        async () => {
          calls += 1;
          throw new SyntaxError('Unexpected token');
        },
        {
          retries: 2,
          waitFn: async () => {},
        },
      ),
    ).rejects.toThrow('Unexpected token');
    expect(calls).toBe(1);
  });

  it('triggers a guarded reload once when a stale deployment is confirmed', async () => {
    const storage = createMemoryStorage();
    const reloadSpy = vi.fn();

    const first = triggerSafeChunkReload({
      pendingViewMode: 'sectors',
      storage,
      reloadFn: reloadSpy,
      now: 100_000,
    });
    expect(first).toBe(true);
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(consumePendingViewMode(storage)).toBe('sectors');
    // Second consume is one-shot
    expect(consumePendingViewMode(storage)).toBeNull();

    // Within 60s cooldown => blocked to prevent reload loop
    const second = triggerSafeChunkReload({
      pendingViewMode: 'sectors',
      storage,
      reloadFn: reloadSpy,
      now: 120_000,
    });
    expect(second).toBe(false);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    // After 60s cooldown => allowed again
    savePendingViewMode('radar', storage);
    expect(consumePendingViewMode(storage)).toBe('radar');
    const third = triggerSafeChunkReload({
      storage,
      reloadFn: reloadSpy,
      now: 170_000,
    });
    expect(third).toBe(true);
    expect(reloadSpy).toHaveBeenCalledTimes(2);
  });

  it('invokes stale-deploy reload after retries exhaust and propagates error if reload is skipped', async () => {
    const triggerReload = vi.fn(() => false);
    const chunkErr = new TypeError(
      'Failed to fetch dynamically imported module: https://sung1011.github.io/stock-board/assets/SectorBoard-C2kTIZZC.js',
    );

    await expect(
      loadModuleWithRetry(
        async () => {
          throw chunkErr;
        },
        {
          retries: 1,
          retryDelaysMs: [10],
          waitFn: async () => {},
          checkNewerDeploy: async () => true,
          triggerReload,
        },
      ),
    ).rejects.toThrow('Failed to fetch dynamically imported module');

    expect(triggerReload).toHaveBeenCalledTimes(1);
  });
});
