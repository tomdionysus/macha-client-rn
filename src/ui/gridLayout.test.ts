import { describe, expect, it } from 'vitest';
import { gridColumns, gridRows } from './gridLayout';

describe('gridRows', () => {
  it('cuts items into full rows, the last holding the remainder', () => {
    expect(gridRows([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
  });

  it('keeps every item once, in order, for a large library', () => {
    const items = Array.from({ length: 5003 }, (_, index) => index);
    const rows = gridRows(items, 3);
    expect(rows).toHaveLength(1668);
    expect(rows.flat()).toEqual(items);
  });

  it('has no rows for no items, and never loops on a bad column count', () => {
    expect(gridRows([], 3)).toEqual([]);
    expect(gridRows([1, 2], 0)).toEqual([[1], [2]]);
  });
});

describe('gridColumns', () => {
  // A 360 dp phone with 16 dp gutters and 12 dp gaps, posters near 150 dp.
  it('fits at least two columns, with the gaps accounted for', () => {
    expect(gridColumns(360, 16, 12, 150)).toEqual({ columns: 2, cardWidth: 158 });
    expect(gridColumns(200, 16, 12, 150).columns).toBe(2);
  });
});
