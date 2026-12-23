import { useDeferredValue, useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { DEFAULT_LIBRARY_SORT, LIBRARY_SORTS, type MediaSortKey } from '@machafoundation/core';
import type { MediaSummary } from '../types';
import { MediaGrid } from './MediaGrid';
import { SearchIcon } from './Icons';
import { colors, radius, space, type as typography } from './theme';
import { pluralize } from './format';
import { EmptyState, Loading } from './Status';
import { SortControl } from './SortControl';
import { useProblems } from '../providers/MachaProvider';
import { useOrderedMedia } from '../hooks/useOrderedMedia';
import { describeEmptyLibrary } from '../state/problems';
import type { CardShape } from './MediaCard';

interface Props {
  items: readonly MediaSummary[];
  onOpen(item: MediaSummary): void;
  noun: string;
  shape?: CardShape;
  /** The screen's own content, scrolled above the filter. */
  header?: ReactElement;
  onRefresh?: () => void;
  refreshing?: boolean;
}

/**
 * A whole library section with an in-memory title filter; catalogue search is
 * a separate screen. It owns the scroll: put it in a `Screen scrollable={false}`.
 */
export function Library({ items, onOpen, noun, shape, header, onRefresh, refreshing }: Props) {
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<MediaSortKey>(DEFAULT_LIBRARY_SORT);
  const problems = useProblems();
  // The field updates at once; filtering follows when React is free, so a
  // keystroke never waits on the grid.
  const deferredFilter = useDeferredValue(filter);
  // Core's orders; title ignores leading articles, so "The Matrix" files under M.
  const sorted = useOrderedMedia(items, sort, LIBRARY_SORTS);

  const visible = useMemo(() => {
    const needle = deferredFilter.trim().toLowerCase();
    if (!sorted || !needle) return sorted ?? [];
    return sorted.filter((item) => item.title.toLowerCase().includes(needle));
  }, [sorted, deferredFilter]);

  return (
    <MediaGrid
      items={visible}
      onOpen={onOpen}
      shape={shape}
      onRefresh={onRefresh}
      refreshing={refreshing}
      header={
        <>
          {header}
          <View style={styles.filterBar}>
            <SearchIcon size={17} color={colors.textFaint} />
            <TextInput
              value={filter}
              onChangeText={setFilter}
              placeholder={`Filter ${noun}`}
              placeholderTextColor={colors.textFaint}
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
              style={styles.filterInput}
            />
            <Text style={styles.count}>{visible.length}</Text>
          </View>
          <SortControl sorts={LIBRARY_SORTS} value={sort} onChange={setSort} />
        </>
      }
      empty={
        // An empty unfiltered library is explained from the cluster's problems.
        !sorted ? (
          <Loading />
        ) : deferredFilter.trim() ? (
          <EmptyState title={`No ${noun} match “${deferredFilter.trim()}”`} />
        ) : (
          <EmptyState {...describeEmptyLibrary(noun, problems)} />
        )
      }
      footer={
        visible.length > 0 ? <Text style={styles.total}>{pluralize(visible.length, noun.replace(/s$/, ''))}</Text> : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginHorizontal: space.lg,
    marginBottom: space.lg,
    paddingHorizontal: space.md,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  filterInput: {
    ...typography.body,
    flex: 1,
    color: colors.text,
    paddingVertical: 0,
  },
  count: {
    ...typography.caption,
    color: colors.textFaint,
    minWidth: 22,
    textAlign: 'right',
  },
  total: {
    ...typography.caption,
    color: colors.textFaint,
    textAlign: 'center',
    marginTop: space.xl,
  },
});
