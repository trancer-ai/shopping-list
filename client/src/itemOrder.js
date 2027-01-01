// client/src/itemOrder.js
import { CATS } from './categories.js';

const SORT_KEY = 'sl.sort.v1';
const DEFAULT_SORT = 'category';

const ascending = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byId = (a, b) => ascending(a.id, b.id);
// Plain comparison, not localeCompare, to match the server's COLLATE "C".
const byName = (a, b) => ascending(a.name, b.name) || byId(a, b);

function categoryRank(item) {
  const index = CATS.findIndex((c) => c.key === item.category);
  return index === -1 ? CATS.length : index;
}

// Mirrors the ORDER BY clauses in the server's itemsRepository.js, so offline
// data and live updates sort the same way as a fresh list. '' is Manual.
const COMPARE = {
  '': (a, b) => ascending(a.position, b.position) || byId(a, b),
  alpha: byName,
  recent: (a, b) => ascending(b.updatedAt || '', a.updatedAt || '') || byId(b, a),
  category: (a, b) => categoryRank(a) - categoryRank(b) || byName(a, b)
};

export function sortItems(items, sort) {
  return [...items].sort(COMPARE[sort]);
}

export function withPositions(items, positions) {
  if (!positions) return items;
  return items.map((i) => (positions.has(i.id) ? { ...i, position: positions.get(i.id) } : i));
}

// orderedIds can be slightly out of date: items may have been deleted or added
// elsewhere during the drag. New ones go last.
export function changedPositions(items, orderedIds) {
  const byItemId = new Map(items.map((i) => [i.id, i]));
  const dragged = new Set(orderedIds);
  const ordered = [
    ...orderedIds.map((id) => byItemId.get(id)).filter(Boolean),
    ...items.filter((i) => !dragged.has(i.id))
  ];
  return new Map(
    ordered
      .map((item, index) => [item, index + 1])
      .filter(([item, position]) => item.position !== position)
      .map(([item, position]) => [item.id, position])
  );
}

// Where the server will put a new item: after all the others.
export function nextPosition(items) {
  return Math.max(0, ...items.map((i) => i.position)) + 1;
}

export function loadSort(storage) {
  const saved = storage.getItem(SORT_KEY);
  return saved !== null && Object.hasOwn(COMPARE, saved) ? saved : DEFAULT_SORT;
}

export function saveSort(storage, sort) {
  storage.setItem(SORT_KEY, sort);
}
