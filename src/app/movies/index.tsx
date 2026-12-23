import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { isCatalogueListsUnsupported } from '@machafoundation/core';
import { useAsync } from '../../hooks/useAsync';
import { useWindowedList } from '../../hooks/useWindowedList';
import { isAuthRefusal, isSessionNotStarted, isUnreachable } from '../../api/errors';
import { useMacha } from '../../providers/MachaProvider';
import type { MediaSummary } from '../../types';
import { Library } from '../../ui/Library';
import { Screen } from '../../ui/Screen';
import { EmptyState, ErrorState, Loading } from '../../ui/Status';
import { WindowedGrid } from '../../ui/WindowedGrid';
import { pluralize } from '../../ui/format';
import { useOpenMedia } from '../../ui/navigation';
import { colors, space, type as typography } from '../../ui/theme';

/** How soon to ask again when the session has not started yet. */
const SESSION_RETRY_MS = 1000;

export default function MoviesScreen() {
  // A node without the list routes, or no node at all, is served whole:
  // `MediaApi` falls back to downloads.
  const [whole, setWhole] = useState(false);
  return (
    <Screen title="Films" scrollable={false}>
      {whole ? <WholeFilms /> : <PagedFilms onUnavailable={() => setWhole(true)} />}
    </Screen>
  );
}

function PagedFilms({ onUnavailable }: { onUnavailable(): void }) {
  const { lists, generation } = useMacha();
  const openMedia = useOpenMedia();
  const [failed, setFailed] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const { list, version } = useWindowedList<MediaSummary>(
    (offset, limit, signal) => lists.page({ kind: 'movie', sort: 'title', offset, limit }, signal),
    [lists, generation, attempt],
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
  const header = (
    <View style={styles.header}>
      <Text style={styles.count}>{total === undefined ? ' ' : pluralize(total, 'film', 'films')}</Text>
    </View>
  );

  if (failed && !isSessionNotStarted(failed) && total === undefined) {
    return (
      <ErrorState
        error={failed}
        onRetry={() => {
          setFailed(undefined);
          setAttempt((value) => value + 1);
        }}
      />
    );
  }

  return (
    <WindowedGrid
      list={list}
      version={version}
      shape="poster"
      onOpen={openMedia}
      header={header}
      empty={<EmptyState title="No films" />}
      onError={onError}
    />
  );
}

function WholeFilms() {
  const { media, generation } = useMacha();
  const openMedia = useOpenMedia();
  const movies = useAsync((signal) => media.movies(signal), [media, generation]);
  return (
    <>
      {!movies.value && movies.loading ? <Loading /> : null}
      {!movies.value && movies.error ? <ErrorState error={movies.error} onRetry={movies.refresh} /> : null}
      {movies.value ? <Library items={movies.value} onOpen={openMedia} noun="films" onRefresh={movies.refresh} refreshing={movies.refreshing} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
  },
  count: {
    ...typography.caption,
    color: colors.textFaint,
  },
});
