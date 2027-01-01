import test from 'node:test';
import assert from 'node:assert/strict';
import { toDraft, changedFields, rebaseDraft, sameFields } from '../src/itemDraft.js';

const original = { name: 'Yogurt', qty: '', note: '', category: 'General Food' };

test('toDraft takes only the editable fields', () => {
  assert.deepEqual(toDraft({ ...original, id: 'a', version: 3, isChecked: true }), original);
});
test('changedFields returns only what changed, with name trimmed', () => {
  assert.deepEqual(
    changedFields(original, { ...original, name: ' Yoghurt ', qty: '2' }),
    { name: 'Yoghurt', qty: '2' });
});
test('changedFields ignores whitespace-only name changes', () => {
  assert.deepEqual(changedFields(original, { ...original, name: 'Yogurt ' }), {});
});
test('changedFields includes a cleared field', () => {
  assert.deepEqual(changedFields({ ...original, qty: '2' }, original), { qty: '' });
});
test('rebaseDraft keeps typed fields and takes the latest for the rest', () => {
  assert.deepEqual(
    rebaseDraft(original, { ...original, note: 'Greek' }, { ...original, qty: '3', note: 'Plain' }),
    { ...original, qty: '3', note: 'Greek' });
});
test('sameFields ignores position, version and ticks', () => {
  assert.equal(sameFields({ ...original, position: 1, version: 1, isChecked: false }, { ...original, position: 9, version: 4, isChecked: true }), true);
});
test('sameFields notices a changed field', () => {
  assert.equal(sameFields(original, { ...original, qty: '2' }), false);
});
