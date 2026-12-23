/** Poster (2:3) for films and series, still (16:9) for episodes, square (1:1) for music. */
export type CardShape = 'poster' | 'still' | 'square';

/** Width over height, by card shape. */
export const ASPECT: Record<CardShape, number> = {
  poster: 2 / 3,
  still: 16 / 9,
  square: 1,
};

/** Column count and card width for a grid across `viewport`, keeping cards near `target` wide. */
export function gridColumns(viewport: number, gutter: number, gap: number, target: number): { columns: number; cardWidth: number } {
  const available = viewport - gutter * 2;
  const columns = Math.max(2, Math.round(available / target));
  return { columns, cardWidth: Math.floor((available - gap * (columns - 1)) / columns) };
}

/** Items cut into rows of `columns`, so a virtualized list can draw a row at a time. */
export function gridRows<T>(items: readonly T[], columns: number): T[][] {
  const width = Math.max(1, Math.floor(columns));
  const rows: T[][] = [];
  for (let start = 0; start < items.length; start += width) rows.push(items.slice(start, start + width));
  return rows;
}
