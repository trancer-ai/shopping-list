import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanupTargets, confirmText } from '../src/cleanup.js';

const list = (checked, unchecked) => [
  ...Array.from({ length: checked }, (_, i) => ({ id: `c${i}`, isChecked: true })),
  ...Array.from({ length: unchecked }, (_, i) => ({ id: `u${i}`, isChecked: false }))
];

test('cleaning up checked items leaves the rest alone', () => {
  assert.deepEqual(cleanupTargets('checked', list(2, 3)).map(i => i.id), ['c0', 'c1']);
  assert.deepEqual(cleanupTargets('checked', list(0, 3)), []);
});

test('cleaning up everything includes every item', () => {
  assert.equal(cleanupTargets('all', list(2, 3)).length, 5);
});

test('the confirmation says how many checked items go and how many stay', () => {
  assert.deepEqual(confirmText('checked', list(3, 9)), {
    title: 'Delete 3 checked items?',
    detail: 'This removes everything already purchased. The other 9 items stay on the list.'
  });
  assert.deepEqual(confirmText('checked', list(1, 1)), {
    title: 'Delete 1 checked item?',
    detail: 'This removes everything already purchased. The other item stays on the list.'
  });
  assert.equal(confirmText('checked', list(2, 0)).detail, 'This removes everything already purchased. Nothing else is on the list.');
});

test('the confirmation for everything warns about items not yet purchased', () => {
  assert.deepEqual(confirmText('all', list(3, 9)), {
    title: 'Delete all 12 shopping items?',
    detail: 'This clears the entire shopping list, including 9 not yet checked.'
  });
  assert.deepEqual(confirmText('all', list(1, 0)), {
    title: 'Delete 1 shopping item?',
    detail: 'This clears the entire shopping list.'
  });
});
