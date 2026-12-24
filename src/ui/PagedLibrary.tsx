import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { isCatalogueListsUnsupported, type CatalogueKind } from '@machafoundation/core';
import { useAsync } from '../hooks/useAsync';
import { useWindowedList } from '../hooks/useWindowedList';
import { isAuthRefusal, isSessionNotStarted, isUnreachable } from '../api/errors';
import { useMacha } from '../providers/MachaProvider';
import type { MediaSummary } from '../types';
import { Library } from './Library';
import { EmptyState, ErrorState, Loading } from './Status';
import { WindowedGrid } from './WindowedGrid';
import type { CardShape } from './gridLayout';
import { pluralize } from './format';
import { useOpenMedia } from './navigation';
import { colors, space, type as typography } from './theme';

/** How soon to ask again when the session has not started yet. */
const SESSION_RETRY_MS = 1000;

interface Props {
  kind: CatalogueKind;
  shape: CardShape;
  /** Singular and plural, for the count and the empty state. */
  noun: readonly [string, string];
  /** The whole list, for a node that does not page or no node at all (`MediaApi` falls back to downloads). */
  whole(signal: AbortSignal): Promise<MediaSummary[]>;
  /** Scrolls with the grid, above the count. */
  header?: ReactElement;
}

/**
 * One kind of the library, in title order, read a page at a time around the
 * screen, so a list of any length opens at once and never holds the thread.
 * A node without the list routes, or none reachable, is served whole.
 */
export function PagedLibrary(props: Props) {
  const [whole, setWhole] = useState(false);
  const onUnavailable = useCallback(() => setWhole(true), []);
  return whole ? <WholeLibrary {...props} /> : <PagedGrid {...props} onUnavailable={onUnavailable} />;
}

function PagedGrid({ kind, shape, noun, header, onUnavailable }: Props & { onUnavailable(): void }) {
  const { lists, generation } = useMacha();
  const openMedia = useOpenMedia();
  const [failed, setFailed] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const { list, version } = useWindowedList<MediaSummary>(
    (offset, limit, signal) => lists.page({ kind, sort: 'title', offset, limit }, signal),
    [lists, generation, kind, attempt],
  );

  const onError = useCallback(
    (error: unknown) => {
      if (isCatalogueListsUnsupported(error) || isUnreachable(error) || isAuthRefusal(error)) onUnavailable();
      else setFailed(error);
    },
    [onUnavailable],
  );

  // A cold start asks before the session is up: ask again shortly.
  useEffect(() => {
    if (!isSessionNotStarted(failed)) return;
    const timer = setTimeout(() => {
      setFailed(undefined);
      setAttempt((value) => value + 1);
    }, SESSION_RETRY_MS);
    return () => clearTimeout(timer);
  }, [failed]);

  const total = list?.total;
  const top = (
    <>
      {header}
      <View style={styles.count}>
        <Text style={styles.countText}>{total === undefined ? ' ' : pluralize(total, noun[0], noun[1])}</Text>
      </View>
    </>
  );

  if (failed && !isSessionNotStarted(failed) && total === undefined) {
    return (
      <>
        {header}
        <ErrorState
          error={failed}
          onRetry={() => {
            setFailed(undefined);
            setAttempt((value) => value + 1);
          }}
        />
      </>
    );
  }

  return (
    <WindowedGrid
      list={list}
      version={version}
      shape={shape}
      onOpen={openMedia}
      header={top}
      empty={<EmptyState title={`No ${noun[1]}`} />}
      onError={onError}
    />
  );
}

function WholeLibrary({ kind, shape, noun, whole, header }: Props) {
  const { generation } = useMacha();
  const openMedia = useOpenMedia();
  const items = useAsync((signal) => whole(signal), [whole, generation, kind]);
  if (items.value) {
    return (
      <Library
        items={items.value}
        onOpen={openMedia}
        noun={noun[1]}
        shape={shape}
        header={header}
        onRefresh={items.refresh}
        refreshing={items.refreshing}
      />
    );
  }
  return (
    <>
      {header}
      {items.error ? <ErrorState error={items.error} onRetry={items.refresh} /> : <Loading />}
    </>
  );
}

const styles = StyleSheet.create({
  count: {
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
  },
  countText: {
    ...typography.caption,
    color: colors.textFaint,
  },
});
