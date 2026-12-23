import type { CatalogueListApi } from '@machafoundation/core';

/** Waits `ms`, ending early with the signal's reason if it is aborted. */
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
}

/**
 * A list source that answers each page `ms` late, as a node over a slow link
 * would, so a test build shows what the grid does while rows are missing.
 */
export function slowLists(lists: CatalogueListApi, ms: number): CatalogueListApi {
  return {
    page: async (query, signal) => {
      await wait(ms, signal);
      return lists.page(query, signal);
    },
    itemsById: (ids, signal) => lists.itemsById(ids, signal),
    shards: (signal) => lists.shards(signal),
    shard: (id, signal) => lists.shard(id, signal),
  };
}
