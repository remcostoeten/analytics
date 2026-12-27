import type { BoardItem } from "@spoar/contract";

/**
 * @name moveItem
 * @description The items with one moved a place up or down; unchanged at either end.
 *
 * @example
 * moveItem(board.items, 1, -1);
 */
export function moveItem(items: BoardItem[], index: number, step: -1 | 1): BoardItem[] {
  const target = index + step;
  const moved = items[index];
  const other = items[target];
  if (!moved || !other) return items;
  return items.map((item, at) => (at === index ? other : at === target ? moved : item));
}
