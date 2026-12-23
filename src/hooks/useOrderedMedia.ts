import { useEffect, useState } from 'react';
import { orderMediaInSlices, type MediaSort, type MediaSortKey } from '@machafoundation/core';
import { useMacha } from '../providers/MachaProvider';
import type { MediaSummary } from '../types';

/**
 * Core's order of `items`, sorted in the provider's time slices, so a long
 * list never holds the thread. The previous order stays until the new one is
 * ready, so a refresh or a new sort does not blank the list; `undefined`
 * items (nothing loaded) give `undefined` at once.
 */
export function useOrderedMedia(
  items: readonly MediaSummary[] | undefined,
  sort: MediaSortKey,
  sorts: readonly MediaSort[],
): readonly MediaSummary[] | undefined {
  const { articles, slices } = useMacha();
  const [ordered, setOrdered] = useState<readonly MediaSummary[] | undefined>(undefined);

  useEffect(() => {
    if (!items) {
      setOrdered(undefined);
      return;
    }
    const controller = new AbortController();
    orderMediaInSlices(items, sort, sorts, articles(), slices, controller.signal).then(
      setOrdered,
      () => undefined, // aborted: a newer order replaces this one
    );
    return () => controller.abort();
  }, [items, sort, sorts, articles, slices]);

  return items ? ordered : undefined;
}
