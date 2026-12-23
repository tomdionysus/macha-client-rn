import { describe, expect, it } from 'vitest';
import { cellHeight, gridWindow, rowCount, rowSlots } from './windowedLayout';

describe('rowCount', () => {
  it('is unknown-safe and rounds a part row up', () => {
    expect(rowCount(undefined, 3)).toBe(0);
    expect(rowCount(0, 3)).toBe(0);
    expect(rowCount(50_000, 3)).toBe(16_667);
    expect(rowCount(6, 3)).toBe(2);
  });
});

describe('gridWindow', () => {
  it('covers the visible rows and the overscan either side, by item position', () => {
    expect(gridWindow(10, 14, 3, 4)).toEqual({ start: 18, count: 39 });
  });

  it('does not start before the first item', () => {
    expect(gridWindow(0, 5, 3, 4)).toEqual({ start: 0, count: 30 });
  });

  it('takes rows in either order, as a fling can report them', () => {
    expect(gridWindow(14, 10, 3, 0)).toEqual(gridWindow(10, 14, 3, 0));
  });
});

describe('rowSlots', () => {
  it('names a position for every column, and stops at the end of the list', () => {
    expect(rowSlots(0, 3, 50)).toEqual([0, 1, 2]);
    expect(rowSlots(16, 3, 50)).toEqual([48, 49]);
  });

  it('is empty past the end, as a shrunk list leaves a row', () => {
    expect(rowSlots(20, 3, 50)).toEqual([]);
  });
});

describe('cellHeight', () => {
  it('is the artwork and two fixed lines, whatever the item holds', () => {
    expect(cellHeight(100, 'poster', 1)).toBe(150 + 8 + 18 + 2 + 16);
  });

  it('grows the lines with the font scale, so large text cannot change a row', () => {
    expect(cellHeight(100, 'square', 1.5)).toBe(100 + 8 + 27 + 2 + 24);
  });
});
