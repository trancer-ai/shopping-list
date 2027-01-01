# Drag to Reorder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the ↑ ↓ buttons with drag to reorder, and make manual order hold offline, after reopening and across devices.

**Architecture:** Sorting moves to a pure client function applied whenever the list is shown, so offline data and live updates sort like the server's. A drop sets a temporary order override, which hides in-between states until the changed positions are saved. Dragging lives in one component, `ItemList.jsx`.

**Tech Stack:** React 18, Vite, `@hello-pangea/dnd` 18.0.1, `node:test`.

**Spec:** `docs/superpowers/specs/2027-01-02-drag-reorder-design.md`

## Global Constraints

- No server or database changes. The only new dependency is `@hello-pangea/dnd`, pinned to exactly `18.0.1`, imported only in `ItemList.jsx`.
- Tapping an item's text still ticks it; ✎ and ✕ still work.
- Sort values stay `'category' | 'alpha' | 'recent' | ''`, where `''` is Manual. Default is `'category'`.
- Work on branch `feat/drag-reorder`. Do not push or merge without being asked: a push to `main` publishes the production image.

## Review Focus

1. An item deleted or added on another device mid-drag: the drop must still work and the new item must not vanish.
2. A second drag before the first has saved: the later order wins.
3. Undo after dragging from category view: back to category view, with the earlier manual order intact.
4. A saved sort of `''` (Manual) must not be mistaken for "nothing saved".
5. Items added offline share position `999999`: they must still reorder and sync.

---

### Task 1: Sorting and order logic

**Files:**
- Create: `client/src/itemOrder.js`, `client/test/itemOrder.test.js`
- Modify: `client/src/itemSync.js`, `client/test/itemSync.test.js`, `client/src/api.js`

**Interfaces, produced in `itemOrder.js`:**
- `sortItems(items, sort) -> items`: a new array. Ties break by `id`.
  - `''`: position, then id
  - `'alpha'`: name, compared with `<` to match the server's `COLLATE "C"`, not `localeCompare`
  - `'recent'`: `updatedAt` descending, then `id` descending
  - `'category'`: `CATS` order with unknown categories last, then name as above
- `withPositions(items, positions) -> items`: applies a `Map(id -> position)`; `null` returns the items unchanged
- `changedPositions(items, orderedIds) -> Map(id -> position)`: numbers items from 1 in the order of `orderedIds`, and returns only those that differ. Ids no longer in `items` are skipped. Items missing from `orderedIds` go last, keeping their order in `items`.
- `loadSort(storage) -> sort` and `saveSort(storage, sort)`: key `sl.sort.v1`; anything missing or invalid gives `'category'`

**Interfaces, produced elsewhere:**
- `itemSync.js`: `move(id, position) -> Promise<void>`: `update` with the cached version. On `conflict`, try again with the returned item's version, up to 3 attempts in all. `deleted` is ignored.
- `api.js`: `moveItem(id, position)`. `getItems` passes its offline fallback through `sortItems(…, sort)`.

- [ ] **Step 1: Write the failing tests**

| Test name | Assertions |
|---|---|
| `sorts like the server for <sort>` (each sort) | ids come out in the order the server's `ORDER BY` gives, for a set with mixed-case names, equal positions and an unknown category |
| `sortItems does not change its input` | original order intact |
| `changedPositions returns only items that moved` | positions 1–4, last two swapped: `{d:3, c:4}` |
| `changedPositions numbers from the order on screen` | scrambled positions give 1..n in `orderedIds` order |
| `an item deleted mid-drag is skipped` | no gap and no entry for it |
| `an item added mid-drag goes last` | it gets position n |
| `items added offline can be reordered` | two at `999999` get distinct positions |
| `Manual is remembered` | `saveSort('')`, then `loadSort` gives `''` |
| `a missing or unknown saved sort falls back to category` | both give `'category'` |
| `move is reapplied over another device's change` | the server has the new position and the other device's `qty` |
| `an offline move syncs on reconnect` | position reaches the server, queue is `0` |
| `moving a deleted item does nothing` | resolves, queue is `0` |

- [ ] **Step 2: Run `npm --prefix client test`.** Expected: FAIL, `itemOrder.js` not found.
- [ ] **Step 3: Implement to the interfaces above.**
- [ ] **Step 4: Run `npm --prefix client test && npm --prefix client run build`.** Expected: all pass and the build succeeds.
- [ ] **Step 5: Commit** as `feat: keep the chosen sort order offline`.

---

### Task 2: Drag and drop

**Files:**
- Create: `client/src/ItemList.jsx`
- Modify: `client/src/App.jsx`, `client/src/itemDraft.js`, `client/test/itemDraft.test.js`, `client/src/styles.css`, `client/package.json`, `client/package-lock.json`, `README.md`

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces:
  - `ItemList({ items, onReorder(orderedIds), onToggle(item), onEdit(item), onDelete(id) })`
  - `itemDraft.js`: `sameFields(a, b) -> boolean`, true when name, quantity, note and category all match

- [ ] **Step 1: Test and add `sameFields`**

Assert `true` for items that differ only in `position`, `version` and `isChecked`, and `false` when `qty` differs. Watch it fail, then implement.

- [ ] **Step 2: Install the library**

Note the gzipped JavaScript size from a build, then run `npm --prefix client install --save-exact @hello-pangea/dnd@18.0.1`.

- [ ] **Step 3: Build `ItemList.jsx`**

Move the row markup from `App.jsx` without ↑ and ↓. The whole `<li>` is the drag handle.
- Keep a copy of `items` from drag start and show it until the drop, so live updates cannot shift rows mid-drag.
- Call `onReorder` only if the row landed somewhere new.
- Set `role="listitem"` after spreading the handle props. The library's `role="button"` would wrap the row's real buttons in another button.

- [ ] **Step 4: Wire up `App.jsx`**

- **Sort:** start from `loadSort(localStorage)` and save on change. Load items once on mount, not on every sort change: a fetch triggered by switching to Manual would bring back the old order mid-save.
- **Shown list:** `sortItems(withPositions(items, orderOverride), sort)`. Use it for the list, for Undo snapshots and for Undo's comparison.
- **On reorder:** compute `changedPositions` from the shown list and stop if it is empty. Otherwise push an Undo entry that records the current sort, set Manual, and save the order.
- **Save the order:** one function used by both reorder and Undo. It sets `orderOverride`, calls `moveItem` for each entry, refreshes, then clears the override if no newer one has replaced it. Saves run one after another, so an older one cannot finish last.
- **Undo:** send position changes through that function. Restore the sort only for entries that recorded one.
- **Edit popup:** on `conflict`, if `sameFields(original, result.item)`, retry with the new version instead of showing the message, up to 3 attempts.
- **Loading:** show "Loading…" only when the list is empty, so a refresh does not push rows down.
- Remove `move`.

- [ ] **Step 5: Style it**

Rows need `margin: 0 0 8px`, because the library does not support collapsing margins. Carry over the approved look from the test page: no text selection or iOS callout on rows, and a dragged row with `box-shadow: 0 8px 24px rgba(0,0,0,.28)` and `outline: 2px solid #111`.

- [ ] **Step 6: Update `README.md`**

Cover dragging, the remembered sort, one shared manual order, and sorting offline.

- [ ] **Step 7: Run `npm --prefix client test && npm --prefix client run build`.** Expected: all pass. Record the size change.

- [ ] **Step 8: Check in a browser**

Serve a staged copy of the built app against a temporary Postgres cluster, never the real database. Use simulated touch at 375px and a mouse at 1000px:
- Hold and drag, tap to tick, scroll, ✎ and ✕.
- Drag from category view: Sort shows Manual, and the order matches what was on screen. It survives a reload.
- One Undo returns to category view, and Manual shows its earlier order.
- With saves slowed down, rows do not jump after a drop, and two quick drags end in the second order.
- Reorder offline, including an item added offline; reconnect and reload. The order holds.
- A second browser in Manual sees the new order without refreshing.
- Delete an item from the second browser mid-drag: the drop still works.
- With an edit popup open, reorder from the second browser, then save: no "changed" message.
- Reorder with the keyboard: Space, arrow, Space.

- [ ] **Step 9: Commit** as `feat: drag items to reorder them`, including the spec and this plan.
