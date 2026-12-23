import { ASPECT, type CardShape } from './gridLayout';

/** The fixed parts of a cell: the gap above the title, the title line, the gap, the detail line. */
export const CELL_LINES = { gap: 8, title: 18, between: 2, detail: 16 } as const;

/** Rows for `total` items; none while the total is unknown. */
export function rowCount(total: number | undefined, columns: number): number {
  return total ? Math.ceil(total / columns) : 0;
}

/**
 * The items to hold for rows `first` to `last` on screen, with `overscan`
 * rows either side, so a short drag finds them already there.
 */
export function gridWindow(first: number, last: number, columns: number, overscan: number): { start: number; count: number } {
  const from = Math.max(0, Math.min(first, last) - overscan);
  const to = Math.max(first, last) + overscan;
  return { start: from * columns, count: (to - from + 1) * columns };
}

/** The item positions row `row` shows. */
export function rowSlots(row: number, columns: number, total: number): number[] {
  const slots: number[] = [];
  for (let index = row * columns; index < Math.min(total, (row + 1) * columns); index += 1) slots.push(index);
  return slots;
}

/**
 * A cell's height: the artwork and exactly one title and one detail line,
 * whatever the item holds, so a row never changes height when it arrives.
 */
export function cellHeight(cardWidth: number, shape: CardShape, fontScale: number): number {
  const lines = (CELL_LINES.title + CELL_LINES.detail) * fontScale;
  return Math.round(cardWidth / ASPECT[shape] + CELL_LINES.gap + CELL_LINES.between + lines);
}
