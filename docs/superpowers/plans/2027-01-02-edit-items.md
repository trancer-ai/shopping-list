# Edit Items Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users edit name, quantity, note and category of items on the list, without silently losing edits.

**Architecture:** Move the offline queue and write logic out of `api.js` into `itemSync.js`, with its dependencies passed in so Node can test it. Put the edit-form logic in small pure functions. A shared React popup serves both barcode confirmation and editing.

**Tech Stack:** React 18, Vite, IndexedDB via `idb`, `node:test`.

**Spec:** `docs/superpowers/specs/2027-01-02-edit-items-design.md`

## Global Constraints

- No server or database changes, and no new dependencies.
- Tapping an item's text still ticks it.
- Save sends only changed fields; a blank name cannot be saved.
- Editing never updates the remembered barcode product.
- Keep the queue's localStorage key (`sl.queue.v1`) and job shape `{ type, path, body, enqueuedAt }`; users may have queued jobs when they upgrade.
- Work on branch `feat/edit-items`. Do not push: a push to `main` publishes the production image.

## Review Focus

Each is pinned by a named test in Task 1 or 2.

1. An item added offline, then edited before its add has synced: the edit must wait for the add, not be treated as "deleted".
2. A reverse proxy returning its own 404 while the app is down: queued edits must be kept. Only the API's JSON `{ "error": "not found" }` means deleted.
3. A retry after a conflict: it needs a new `operationId`, because the server remembers conflict results by `operationId` for 5 minutes.
4. Two `online` listeners (`main.jsx` and `App.jsx`) replaying together: both must share one run and get the final count.
5. Saving again after a conflict: untouched fields must take the other person's values.

---

### Task 1: Reliable sync queue

**Files:**
- Create: `client/src/itemSync.js`, `client/test/itemSync.test.js`
- Modify: `client/src/api.js`, `client/package.json`

**Interfaces:**
- Produces, in `itemSync.js`:
  - `createHttp(fetchFn) -> async http(method, path, body)`: today's `http` helper, moved. 409 throws an error with `conflict: true` and `current`. A 404 whose JSON body is `{ error: 'not found' }` throws an error with `notFound: true`. Any other failure throws a plain error.
  - `createItemSync({ http, storage, cache, newOperationId })`, where `storage` has `getItem/setItem` and `cache` has `get(id)/upsert(item)/remove(id)`, returning:
    - `queueLength() -> number`
    - `replay() -> Promise<number>` (jobs remaining)
    - `create(body, optimistic) -> Promise<item>`
    - `update(id, patch, expectedVersion) -> Promise<{ status: 'saved' | 'queued' | 'conflict' | 'deleted', item? }>`; `item` is the server's current item on conflict and absent on deleted
    - `remove(id) -> Promise<void>`
- Produces, in `api.js`:
  - `editItem(id, patch, expectedVersion)`: returns the result of `update`
  - Existing exports keep their signatures. `updateItem(id, patch)` uses the cached version and returns `result.item`.

**Replay algorithm** (the order matters):

1. If a replay is running, return its promise.
2. Load the queue from storage and take the first job not yet attempted in this run whose item is not blocked. Stop when there is none. Reloading each time picks up jobs added during the run.
3. Send it, then modify a freshly loaded queue, never an earlier copy:
   - **Accepted:** upsert the cache (not for DELETE), remove the job, and set `body.version` to the returned version on remaining PATCH jobs for that item.
   - **Conflict on PATCH:** replace the stored job's `operationId` with a new one and its `version` with `current.version`, then send once more. If that also fails for any reason except `notFound`, keep the job and block the item.
   - **`notFound` on PATCH or DELETE:** remove the job and the cached item.
   - **Anything else:** keep the job and block the item for this run, so later jobs for it cannot overtake.

The item id is `body.id` for POST, otherwise the last segment of `path`.

**Direct writes:** `update` and `remove` first check for queued jobs for that item. If there are any, await `replay()`. If some remain, queue the new write behind them; otherwise send it, with `update` using the cached version in place of `expectedVersion`. On a plain failure, queue the write and apply it to the cache as today. On `notFound`, remove the item from the cache and do not queue.

- [ ] **Step 1: Create the branch and add the test script**

Run `git switch -c feat/edit-items`, then add `"test": "node --test"` to the client scripts.

- [ ] **Step 2: Write the failing tests**

Build a fake `http` on the real `createItemsService` and `createIdempotencyStore` from `server/src/services/`, over an in-memory repository like the one in `server/test/itemsService.test.js`. Give it an `offline` switch that makes it throw a plain error. Use Map-backed `storage` and `cache`. Seed item `a`: Yogurt, General Food, version 1.

| Test name | Assertions |
|---|---|
| `two offline edits to one item both survive` | queue `{qty:'2'}` and `{note:'Greek'}`; after replay returns `0`, the server item has both |
| `offline edit is reapplied over another device's change` | queue `{category:'Cold Things'}`; server sets `qty:'3'`; after replay the server has both, queue is `0` |
| `conflict retry uses a new operationId` | in the scenario above, the two PATCH calls have different `operationId`s |
| `offline edit to a deleted item is dropped` | replay returns `0`, cache has no `a` |
| `a proxy 404 keeps the edit queued` | `createHttp` with a fetch returning 404 and HTML: `update` gives `'queued'`, replay returns `1` |
| `a change queued during replay is kept` | hold the first PATCH open, go offline and `update` item `b`, release; `b`'s edit is still queued, or on the server if sent |
| `item added and edited offline syncs in order` | `create` then `update`; after replay the server has the edited item |
| `a failed add blocks its later edit` | POST fails during replay; no PATCH is sent for it; replay returns `2` |
| `concurrent replays share one run` | two `replay()` calls send each job once and both resolve to `0` |
| `online edit with a stale version reports conflict` | status `'conflict'`, `item` is the server's item, queue is `0` |
| `online edit of a deleted item reports deleted` | status `'deleted'`, queue is `0` |
| `online edit flushes that item's queued changes first` | status `'saved'`; the server has both changes |
| `deleting an unsynced item does not bring it back` | `create` offline, go online, `remove`; the server has no such item, queue is `0` |

- [ ] **Step 3: Run `npm --prefix client test`**

Expected: FAIL, `itemSync.js` not found.

- [ ] **Step 4: Implement `itemSync.js` to the interface and algorithm above**

- [ ] **Step 5: Make `api.js` a thin wrapper**

Wire in `fetch`, `localStorage`, the `db.js` cache functions and `crypto.randomUUID`. Pass `fetch` as `(...args) => fetch(...args)` so browsers do not reject the detached call. Remove the old queue code.

- [ ] **Step 6: Run `npm --prefix client test && npm --prefix client run build`**

Expected: all tests pass and the build succeeds.

- [ ] **Step 7: Commit**

```bash
git add client/src/itemSync.js client/src/api.js client/test/itemSync.test.js client/package.json
git commit -m "fix: keep queued changes when offline edits overlap"
```

---

### Task 2: Edit popup

**Files:**
- Create: `client/src/itemDraft.js`, `client/test/itemDraft.test.js`, `client/src/ItemDialog.jsx`, `client/src/categories.js`
- Modify: `client/src/App.jsx`, `client/src/styles.css`, `README.md`

**Interfaces:**
- Consumes: `editItem(id, patch, expectedVersion)` from Task 1.
- Produces:
  - `itemDraft.js`: `toDraft(item) -> { name, qty, note, category }`; `changedFields(original, draft) -> patch` (trims `name`); `rebaseDraft(original, draft, current) -> draft` (changed fields keep the draft's value, the rest take `current`'s)
  - `categories.js`: `CATS` and `DEFAULT_CAT`, moved from `App.jsx`
  - `ItemDialog({ title, submitLabel, draft, onChange, onSubmit, onCancel, message, busy })`

- [ ] **Step 1: Write the failing tests**

```js
const original = { name: 'Yogurt', qty: '', note: '', category: 'General Food' };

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
```

- [ ] **Step 2: Run `npm --prefix client test`**

Expected: FAIL, `itemDraft.js` not found.

- [ ] **Step 3: Implement `itemDraft.js`, then rerun the tests**

Expected: PASS.

- [ ] **Step 4: Extract `ItemDialog` and use it for barcode confirmation**

Move the existing "Confirm item" markup unchanged. Add `role="dialog"`, `aria-modal="true"` and a label from the title. Show `message` with `role="alert"` and the `error` class. Disable submit while `busy`. Barcode confirmation keeps its title "Confirm item" and button "Add".

- [ ] **Step 5: Add editing to `App.jsx`**

Add a ✎ button (`aria-label="Edit"`) between ↓ and ✕. It sets `editing = { id, version, original, draft, message, busy }` from the displayed item. Later live updates must not change `editing`, so the save is checked against the version the user saw.

On save:
- Blank name after trimming: do nothing.
- No changed fields: close.
- Otherwise call `editItem`, with `busy` set while it runs, and handle the status:

| Status | Result |
|---|---|
| `saved`, `queued` | add one Undo snapshot, taken before the save; close; refresh |
| `conflict` | keep open; rebase the draft; set `original` and `version` from the returned item; put that item in `items`, so Undo will not revert the other person's change; show "This item was changed on another device. Save again to keep your changes, or cancel." |
| `deleted` | keep open; remove the item from `items`; disable Save; show "This item was deleted on another device." |

Let `pushHistory` accept an optional snapshot. If `editItem` throws, clear `busy` and show "Couldn't save. Try again."

- [ ] **Step 6: Make room on phones**

At `max-width: 480px`, set `.list li .actions button` padding to `8px`, and let long item text wrap instead of overflowing.

- [ ] **Step 7: Update `README.md`**

Mention editing under Features. Under Offline & Sync, say that queued changes are reapplied to the latest version, only for the fields changed, and that changes to deleted items are dropped.

- [ ] **Step 8: Run `npm --prefix client test && npm --prefix client run build`**

Expected: all tests pass and the build succeeds.

- [ ] **Step 9: Check in a browser at 375px wide**

Use a throwaway database, never the real one:

```bash
docker run --rm -d --name shoppinglist-edit-test -p 5433:5432 \
  -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test postgres:16-alpine
PORT=3000 DATABASE_URL=postgres://test:test@localhost:5433/test npm --prefix server start
npm --prefix client run dev
```

Confirm each:
- Editing each field works, on ticked and unticked items; Cancel changes nothing; one Undo reverses a two-field edit.
- Tapping an item's text still ticks it, and the row is not crowded or overflowing.
- With the browser offline, edit one item twice, then reconnect: both edits remain after a reload.
- Open an item in tab A, change it in tab B, save in A: the message appears with A's text intact, and saving again keeps both changes.
- Open an item in tab A, delete it in B, save in A: the deleted message appears.
- The barcode confirmation popup still looks and works the same. If no camera is available, report that as not checked.

Then stop the two servers and run `docker stop shoppinglist-edit-test`.

- [ ] **Step 10: Commit**

```bash
git add client README.md docs/superpowers
git commit -m "feat: edit items already on the list"
```
