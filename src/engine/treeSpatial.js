import { WORLD } from './config.js';

export const TREE_CELL_SIZE = 128;
const columns = Math.ceil(WORLD.width / TREE_CELL_SIZE) + 2;
const indexes = new WeakMap();
const empty = new Map();
const cell = (coordinate) => Math.floor(coordinate / TREE_CELL_SIZE);
export const treeCellKey = (row, column) => row * columns + column;

export function treeCells(trees) {
  if (!trees?.length) return empty;
  const cached = indexes.get(trees);
  if (cached?.length === trees.length && cached.last === trees.at(-1)) return cached.cells;
  const cells = new Map();
  for (const tree of trees) {
    const radius = Math.max(tree.radius ?? 0, tree.visionRadius ?? 0);
    for (let row = cell(tree.y - radius); row <= cell(tree.y + radius); row++) {
      for (let column = cell(tree.x - radius); column <= cell(tree.x + radius); column++) {
        const key = treeCellKey(row, column);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(tree);
      }
    }
  }
  indexes.set(trees, { cells, length: trees.length, last: trees.at(-1) });
  return cells;
}

export function nearbyTrees(trees, left, top, right, bottom) {
  const cells = treeCells(trees);
  if (!cells.size) return [];
  const firstRow = cell(top), lastRow = cell(bottom), firstColumn = cell(left), lastColumn = cell(right);
  if (firstRow === lastRow && firstColumn === lastColumn) return cells.get(treeCellKey(firstRow, firstColumn)) ?? [];
  const candidates = new Set();
  for (let row = firstRow; row <= lastRow; row++) {
    for (let column = firstColumn; column <= lastColumn; column++) {
      for (const tree of cells.get(treeCellKey(row, column)) ?? []) candidates.add(tree);
    }
  }
  return candidates;
}
