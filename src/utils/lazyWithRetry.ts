/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

const DEFAULT_RETRY_DELAYS_MS = [400, 1000];

export function isDynamicImportError(error: unknown): boolean {
  const msg = String((error as any)?.message || error || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk') ||
    msg.includes('chunkloaderror') ||
    (error as any)?.name === 'ChunkLoadError'
  );
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wraps a dynamic import() with bounded retry backoff so transient dev-server
 * restarts, network blips, or 429 hiccups recover cleanly without tripping ErrorBoundary.
 */
export async function retryDynamicImport<T>(
  loader: () => Promise<T>,
  delaysMs: number[] = DEFAULT_RETRY_DELAYS_MS
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= delaysMs.length; attempt++) {
    try {
      return await loader();
    } catch (err) {
      lastError = err;
      if (attempt >= delaysMs.length || !isDynamicImportError(err)) {
        throw err;
      }
      await waitMs(delaysMs[attempt]);
    }
  }
  throw lastError;
}

export function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(() => retryDynamicImport(loader));
}
