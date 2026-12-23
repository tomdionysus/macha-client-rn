import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import type { WindowedList } from '@machafoundation/core';
import type { MediaSummary } from '../types';
import { Artwork } from './Artwork';
import { AvailabilityBadge, UNAVAILABLE_OPACITY, useUnavailable } from './AvailabilityBadge';
import { useBottomChromeInset } from './chrome';
import { ASPECT, gridColumns, type CardShape } from './gridLayout';
import { cardArtwork, cardSubtitle } from './MediaCard';
import { colors, radius, space, type as typography } from './theme';
import { CELL_LINES, cellHeight, gridWindow, rowCount, rowSlots } from './windowedLayout';

/** Rows held either side of the screen, so a short drag finds them drawn. */
const OVERSCAN_ROWS = 6;
/** Text past this scale is clipped rather than allowed to change a row. */
const MAX_FONT_SCALE = 2;

interface Props {
  list?: WindowedList<MediaSummary>;
  /** From `useWindowedList`: a page arrived. */
  version: number;
  shape: CardShape;
  onOpen(item: MediaSummary): void;
  /** Scrolls with the grid, above it. */
  header?: ReactElement;
  /** Shown in place of the rows when the list is known to be empty. */
  empty?: ReactElement;
  /** A window could not be read. What is held stays drawn. */
  onError?(error: unknown): void;
}

/**
 * A grid over a list of any length. Every row has one fixed height and the
 * whole list's height is known from its first page, so nothing moves as rows
 * arrive; a row not yet read is drawn as a placeholder. Only the pages near
 * the screen are read, and leaving cancels the rest.
 */
export function WindowedGrid({ list, version, shape, onOpen, header, empty, onError }: Props) {
  const { width: viewport, height: screen, fontScale } = useWindowDimensions();
  const scale = Math.min(fontScale, MAX_FONT_SCALE);
  const bottomInset = useBottomChromeInset();
  const { columns, cardWidth } = useMemo(
    () => gridColumns(viewport, space.lg, space.md, shape === 'still' ? 260 : 150),
    [viewport, shape],
  );
  const cell = cellHeight(cardWidth, shape, scale);
  const rowHeight = cell + space.lg;
  const screenRows = Math.ceil(screen / rowHeight) + 1;

  const total = list?.total;
  // Until the first page says how long the list is, a screenful of
  // placeholders; the rows already drawn keep their places when it does.
  const rows = total === undefined ? screenRows : rowCount(total, columns);
  const data = useMemo(() => Array.from({ length: rows }, (_, row) => row), [rows]);

  const [headerHeight, setHeaderHeight] = useState(0);
  const scrollY = useRef(0);
  const asked = useRef<string>('');

  const ask = useCallback(() => {
    if (!list) return;
    const first = Math.max(0, Math.floor((scrollY.current - headerHeight) / rowHeight));
    const { start, count } = gridWindow(first, first + screenRows, columns, OVERSCAN_ROWS);
    const key = `${start}:${count}`;
    if (key === asked.current) return;
    asked.current = key;
    list.window(start, count).catch((error: unknown) => {
      // Asked again on the next scroll.
      asked.current = '';
      onError?.(error);
    });
  }, [list, headerHeight, rowHeight, screenRows, columns, onError]);

  useEffect(() => {
    asked.current = '';
    ask();
  }, [ask]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.current = event.nativeEvent.contentOffset.y;
      ask();
    },
    [ask],
  );

  const getItemLayout = useCallback(
    // The header is not counted by the list: rows start below it.
    (_: unknown, index: number) => ({ length: rowHeight, offset: headerHeight + rowHeight * index, index }),
    [rowHeight, headerHeight],
  );

  const renderItem = ({ item: row }: { item: number }) => {
    const slots = rowSlots(row, columns, total ?? Infinity);
    return (
      <GridRow
        items={slots.map((index) => list?.item(index))}
        width={cardWidth}
        height={cell}
        shape={shape}
        scale={scale}
        onOpen={onOpen}
      />
    );
  };

  return (
    <FlatList
      data={data}
      extraData={version}
      // By position: while the catalogue changes, two pages can briefly hold one item.
      keyExtractor={(row) => String(row)}
      renderItem={renderItem}
      getItemLayout={getItemLayout}
      ListHeaderComponent={header ? <View onLayout={(event: LayoutChangeEvent) => setHeaderHeight(event.nativeEvent.layout.height)}>{header}</View> : undefined}
      ListEmptyComponent={total === 0 ? empty : undefined}
      contentContainerStyle={{ paddingBottom: bottomInset }}
      onScroll={onScroll}
      scrollEventThrottle={48}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      initialNumToRender={screenRows}
      maxToRenderPerBatch={screenRows}
      windowSize={5}
      removeClippedSubviews
    />
  );
}

interface RowProps {
  items: (MediaSummary | undefined)[];
  width: number;
  height: number;
  shape: CardShape;
  scale: number;
  onOpen(item: MediaSummary): void;
}

/** Redrawn only when an item in it, or its size, changes. */
const GridRow = memo(
  function GridRow({ items, width, height, shape, scale, onOpen }: RowProps) {
    return (
      <View style={styles.row}>
        {items.map((item, column) =>
          item ? (
            <GridCell key={column} item={item} width={width} height={height} shape={shape} scale={scale} onOpen={onOpen} />
          ) : (
            <Placeholder key={column} width={width} height={height} shape={shape} scale={scale} />
          ),
        )}
      </View>
    );
  },
  (before, after) =>
    before.width === after.width &&
    before.height === after.height &&
    before.shape === after.shape &&
    before.scale === after.scale &&
    before.onOpen === after.onOpen &&
    before.items.length === after.items.length &&
    before.items.every((item, index) => item === after.items[index]),
);

interface CellProps {
  item: MediaSummary;
  width: number;
  height: number;
  shape: CardShape;
  scale: number;
  onOpen(item: MediaSummary): void;
}

/** One artwork box and exactly one title and one detail line, so its height never depends on the item. */
function GridCell({ item, width, height, shape, scale, onOpen }: CellProps) {
  const blocked = useUnavailable(item);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.title}
      accessibilityState={{ disabled: blocked }}
      disabled={blocked}
      onPress={() => onOpen(item)}
      style={({ pressed }) => [{ width, height }, pressed && styles.pressed, blocked && { opacity: UNAVAILABLE_OPACITY }]}>
      <View style={[styles.artwork, { width, height: width / ASPECT[shape] }]}>
        <Artwork artwork={cardArtwork(item, shape)} fallbackText={item.title} style={StyleSheet.absoluteFill} width={width} />
        <AvailabilityBadge item={item} />
      </View>
      <Text numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.title, { height: CELL_LINES.title * scale }]}>
        {item.title}
      </Text>
      <Text numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.detail, { height: CELL_LINES.detail * scale }]}>
        {cardSubtitle(item) ?? ''}
      </Text>
    </Pressable>
  );
}

/** A cell not yet read: the same size, so nothing moves when it arrives. */
function Placeholder({ width, height, shape, scale }: Omit<CellProps, 'item' | 'onOpen'>) {
  return (
    <View style={{ width, height }}>
      <View style={[styles.artwork, { width, height: width / ASPECT[shape] }]} />
      <View style={[styles.stub, { width: width * 0.7, height: CELL_LINES.title * scale - 6, marginTop: CELL_LINES.gap + 3 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: space.md,
    paddingHorizontal: space.lg,
    marginBottom: space.lg,
  },
  artwork: {
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surface2,
  },
  pressed: {
    opacity: 0.72,
  },
  title: {
    ...typography.label,
    lineHeight: CELL_LINES.title,
    color: colors.text,
    marginTop: CELL_LINES.gap,
  },
  detail: {
    ...typography.caption,
    lineHeight: CELL_LINES.detail,
    color: colors.textFaint,
    marginTop: CELL_LINES.between,
  },
  stub: {
    borderRadius: radius.sm,
    backgroundColor: colors.surface2,
  },
});
