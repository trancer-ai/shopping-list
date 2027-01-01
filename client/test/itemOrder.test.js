import test from 'node:test';
import assert from 'node:assert/strict';
import { sortItems, withPositions, changedPositions, nextPosition, loadSort, saveSort } from '../src/itemOrder.js';

const ids = (items) => items.map((i) => i.id).join('');
const at = (id, position) => ({ id, position });

// Expected orders follow the ORDER BY clauses in itemsRepository.js.
const ITEMS = [
  { id: 'a', name: 'apples', category: 'F&V', position: 3, updatedAt: '2027-01-01T00:00:00.000Z' },
  { id: 'b', name: 'Zucchini', category: 'F&V', position: 1, updatedAt: '2027-01-03T00:00:00.000Z' },
  { id: 'c', name: 'Milk', category: 'Cold Things', position: 2, updatedAt: '2027-01-02T00:00:00.000Z' },
  { id: 'd', name: 'Mystery', category: 'Not a category', position: 2, updatedAt: '2027-01-02T00:00:00.000Z' },
  { id: 'e', name: 'Beef', category: 'Meat', position: 9, updatedAt: '2026-12-31T00:00:00.000Z' }
];
for (const [label, sort, expected] of [
  ['manual', '', 'bcdae'],
  ['alpha', 'alpha', 'ecdba'],
  ['recent', 'recent', 'bdcae'],
  ['category', 'category', 'baecd']
]) {
  test(`sorts like the server for ${label}`, () => {
    assert.equal(ids(sortItems(ITEMS, sort)), expected);
    assert.equal(ids(sortItems([...ITEMS].reverse(), sort)), expected);
  });
}

test('sortItems does not change its input', () => {
  const input = [...ITEMS];
  sortItems(input, '');
  assert.deepEqual(input, ITEMS);
});

test('withPositions overrides only the given positions', () => {
  const items = [at('a', 1), at('b', 2)];
  assert.deepEqual(withPositions(items, new Map([['b', 7]])), [at('a', 1), at('b', 7)]);
  assert.equal(withPositions(items, null), items);
});

test('changedPositions returns only items that moved', () => {
  const items = [at('a', 1), at('b', 2), at('c', 3), at('d', 4)];
  assert.deepEqual(changedPositions(items, ['a', 'b', 'd', 'c']), new Map([['d', 3], ['c', 4]]));
});

test('changedPositions numbers from the order on screen', () => {
  const items = [at('a', 8), at('b', 5), at('c', 20)];
  assert.deepEqual(changedPositions(items, ['b', 'a', 'c']), new Map([['b', 1], ['a', 2], ['c', 3]]));
});

test('an item deleted mid-drag is skipped', () => {
  const items = [at('a', 1), at('c', 3)];
  assert.deepEqual(changedPositions(items, ['c', 'b', 'a']), new Map([['c', 1], ['a', 2]]));
});

test('an item added mid-drag goes last', () => {
  const items = [at('new', 1), at('a', 2), at('b', 3)];
  assert.deepEqual(changedPositions(items, ['b', 'a']), new Map([['b', 1], ['new', 3]]));
});

test('items added offline can be reordered', () => {
  const items = [at('a', 1), at('x', 999999), at('y', 999999)];
  assert.deepEqual(changedPositions(items, ['y', 'a', 'x']), new Map([['y', 1], ['a', 2], ['x', 3]]));
});

function fakeStorage(entries = {}) {
  const data = new Map(Object.entries(entries));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
}

test('Manual is remembered', () => {
  const storage = fakeStorage();
  saveSort(storage, '');
  assert.equal(loadSort(storage), '');
});

test('a missing or unknown saved sort falls back to category', () => {
  assert.equal(loadSort(fakeStorage()), 'category');
  assert.equal(loadSort(fakeStorage({ 'sl.sort.v1': 'bogus' })), 'category');
});

test('a new item goes after the last one', () => {
  assert.equal(nextPosition([at('a', 7), at('b', 2)]), 8);
  assert.equal(nextPosition([]), 1);
});
