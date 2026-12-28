import { createContext } from 'react';

/**
 * Context epoch provided by ErrorBoundary so retryable lazy components discard
 * permanently rejected React.lazy() wrappers when retrying or remounting.
 */
export const LazyRetryContext = createContext(0);

let globalLazyRetryEpoch = 0;

/**
 * Allocates a monotonically increasing retry epoch for ErrorBoundary mounts and resets.
 */
export function nextLazyRetryEpoch(): number {
  globalLazyRetryEpoch += 1;
  return globalLazyRetryEpoch;
}
