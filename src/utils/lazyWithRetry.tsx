import {
  lazy,
  useContext,
  type ComponentProps,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';
import { loadModuleWithRetry, type ChunkRetryOptions } from './chunkLoader';
import { LazyRetryContext } from './lazyRetryContext';

/**
 * Drop-in replacement for React.lazy() that:
 * 1. Automatically retries transient dynamic-import network failures.
 * 2. Auto-recovers from stale GitHub Pages deployments via a guarded page reload.
 * 3. Discards React.lazy()'s permanently rejected internal promise whenever
 *    ErrorBoundary resets or remounts (so clicking "重试" genuinely re-fetches).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  options?: ChunkRetryOptions,
): ComponentType<ComponentProps<T>> {
  let resolved: T | null = null;
  let currentEpoch = -1;
  let currentLazy: LazyExoticComponent<T> | null = null;

  function RetryableLazyComponent(props: ComponentProps<T>) {
    const epoch = useContext(LazyRetryContext);

    if (resolved) {
      const Resolved = resolved as ComponentType<ComponentProps<T>>;
      return <Resolved {...props} />;
    }

    if (!currentLazy || currentEpoch !== epoch) {
      currentEpoch = epoch;
      currentLazy = lazy(() =>
        loadModuleWithRetry(importer, options).then((mod) => {
          resolved = mod.default;
          return mod;
        }),
      );
    }

    const LazyComponent = currentLazy as ComponentType<ComponentProps<T>>;
    return <LazyComponent {...props} />;
  }

  return RetryableLazyComponent;
}
