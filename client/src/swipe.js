// client/src/swipe.js
// Decides what a touch on a row means. Distances are in pixels from its start.
const DECIDE_PX = 10;
const EDGE_PX = 20; // phones use swipes from the screen edge for back/forward

// null while it's too early to tell.
export function gestureFor(dx, dy) {
  if (Math.hypot(dx, dy) < DECIDE_PX) return null;
  return dx < 0 && -dx > Math.abs(dy) * 1.5 ? 'swipe' : 'other';
}

export function isFullSwipe(dx, rowWidth) {
  return -dx >= rowWidth / 4;
}

export function startsAtEdge(x, screenWidth) {
  return x < EDGE_PX || x > screenWidth - EDGE_PX;
}
