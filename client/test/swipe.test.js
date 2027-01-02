import test from 'node:test';
import assert from 'node:assert/strict';
import { gestureFor, isFullSwipe, startsAtEdge } from '../src/swipe.js';

test('small movements are undecided', () => {
  assert.equal(gestureFor(-6, 3), null);
});
test('a clear leftward movement is a swipe', () => {
  assert.equal(gestureFor(-14, 5), 'swipe');
});
test('scrolling, diagonal and rightward movements are not swipes', () => {
  assert.equal(gestureFor(-4, 14), 'other');
  assert.equal(gestureFor(-12, 11), 'other');
  assert.equal(gestureFor(14, 2), 'other');
});
test('a swipe counts from a quarter of the row width', () => {
  assert.equal(isFullSwipe(-84, 340), false);
  assert.equal(isFullSwipe(-85, 340), true);
  assert.equal(isFullSwipe(120, 340), false);
});
test('touches at the screen edges are left to the phone', () => {
  assert.equal(startsAtEdge(10, 375), true);
  assert.equal(startsAtEdge(366, 375), true);
  assert.equal(startsAtEdge(200, 375), false);
});
