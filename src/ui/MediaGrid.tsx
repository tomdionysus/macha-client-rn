import { useMemo, type ReactElement } from 'react';
import { FlatList, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { MediaSummary } from '../types';
import { MediaCard, shapeFor, type CardShape } from './MediaCard';
import { useBottomChromeInset } from './chrome';
import { gridColumns, gridRows } from './gridLayout';
import { colors, space } from './theme';

interface Props {
  items: readonly MediaSummary[];
  onOpen(item: MediaSummary): void;
  shape?: CardShape;
  /** Scrolls with the grid, above it: filters, a hero, the screen's controls. */
  header?: ReactElement;
  footer?: ReactElement;
  /** Shown in place of the grid when there are no items. */
  empty?: ReactElement;
  onRefresh?: () => void;
  refreshing?: boolean;
}

/**
 * Library grid with columns sized to the viewport, so cards keep roughly the
 * same physical size. It owns the screen's scroll (use it in a
 * `Screen scrollable={false}`) and draws only the rows near the viewport, so a
 * library of thousands costs what a screenful does.
 */
export function MediaGrid({ items, onOpen, shape, header, footer, empty, onRefresh, refreshing = false }: Props) {
  const { width: viewport } = useWindowDimensions();
  const bottomInset = useBottomChromeInset();
  const cardShape = shape ?? (items.length > 0 ? shapeFor(items[0].kind) : 'poster');
  const { columns, cardWidth } = useMemo(
    () => gridColumns(viewport, space.lg, space.md, cardShape === 'still' ? 260 : 150),
    [viewport, cardShape],
  );
  const rows = useMemo(() => gridRows(items, columns), [items, columns]);

  return (
    <FlatList
      data={rows}
      // A row is keyed by its first item and the column count, so a rotation re-cuts cleanly.
      keyExtractor={(row) => `${columns}:${row[0].id}`}
      renderItem={({ item: row }) => (
        <View style={styles.row}>
          {row.map((item) => (
            <MediaCard key={item.id} item={item} width={cardWidth} shape={cardShape} onPress={onOpen} />
          ))}
        </View>
      )}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      ListEmptyComponent={empty}
      contentContainerStyle={{ paddingBottom: bottomInset }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      initialNumToRender={4}
      maxToRenderPerBatch={3}
      windowSize={7}
      removeClippedSubviews
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textDim} colors={[colors.progress]} />
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: space.md,
    paddingHorizontal: space.lg,
    marginBottom: space.lg,
  },
});
