import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttp, createItemSync } from '../src/itemSync.js';
import { createItemsService } from '../../server/src/services/itemsService.js';
import { createIdempotencyStore } from '../../server/src/services/idempotencyStore.js';

const YOGURT = { id: 'a', name: 'Yogurt', qty: '', note: '', category: 'General Food', isChecked: false, position: 1, version: 1 };
const MILK = { ...YOGURT, id: 'b', name: 'Milk', position: 2 };

function inMemoryRepository(rows) {
  return {
    async insert({ id, name, qty, note, category }) {
      if (rows.has(id)) throw new Error('duplicate key');
      const item = { ...YOGURT, id, name, qty: qty || '', note: note || '', category };
      rows.set(id, item);
      return item;
    },
    async update(id, patch, expectedVersion) {
      const current = rows.get(id);
      if (!current) return null;
      if (current.version !== expectedVersion) return { conflict: true, current };
      const item = { ...current, ...patch, version: current.version + 1 };
      rows.set(id, item);
      return { item };
    },
    async delete(id) { return rows.delete(id); }
  };
}

// Speaks the same HTTP contract as itemsRoutes.js, over the real service, so
// idempotency and version checks behave as they do in production.
function setup(seed = [YOGURT, MILK]) {
  const rows = new Map(seed.map((i) => [i.id, i]));
  const server = { rows, now: 0, offline: false, loseResponses: false, calls: [], intercept: null };
  const service = createItemsService(inMemoryRepository(rows), createIdempotencyStore({ clock: () => server.now }));
  const json = (status, data) => new Response(data === undefined ? null : JSON.stringify(data), { status });

  async function fetchFn(path, options) {
    const res = await handle(path, options);
    if (server.loseResponses) throw new TypeError('Failed to fetch');
    return res;
  }

  async function handle(path, { method, body }) {
    const payload = JSON.parse(body);
    if (server.offline) throw new TypeError('Failed to fetch');
    server.calls.push({ method, path, body: payload });
    const intercepted = await server.intercept?.({ method, path, body: payload });
    if (intercepted) return intercepted;

    const id = path.split('/').pop();
    if (method === 'POST') {
      const { operationId, ...fields } = payload;
      try {
        return json(200, (await service.createItem(operationId, fields)).item);
      } catch {
        return json(500, { error: 'internal' });
      }
    }
    if (method === 'PATCH') {
      const { operationId, version, ...patch } = payload;
      const result = await service.updateItem(operationId, id, patch, version);
      if (!result) return json(404, { error: 'not found' });
      if (result.conflict) return json(409, { error: 'version conflict', item: result.current });
      return json(200, result.item);
    }
    const { deleted } = await service.deleteItem(payload.operationId, id);
    return deleted ? json(204) : json(404, { error: 'not found' });
  }

  const stored = new Map();
  const cached = new Map(seed.map((i) => [i.id, i]));
  let n = 0;
  const sync = createItemSync({
    http: createHttp(fetchFn),
    storage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => { stored.set(k, v); } },
    cache: {
      get: async (id) => cached.get(id),
      upsert: async (item) => { cached.set(item.id, item); },
      remove: async (id) => { cached.delete(id); }
    },
    newOperationId: () => `op-${++n}`
  });
  const otherDevice = (id, patch) => {
    const item = rows.get(id);
    rows.set(id, { ...item, ...patch, version: item.version + 1 });
  };
  const addEggs = () => sync.create(
    { id: 'c', operationId: 'op-add', name: 'Eggs', qty: '', note: '', category: 'General Food' },
    { ...YOGURT, id: 'c', name: 'Eggs' }
  );
  return { sync, server, stored, cached, otherDevice, addEggs };
}

test('two offline edits to one item both survive', async () => {
  const { sync, server } = setup();
  server.offline = true;
  await sync.update('a', { qty: '2' }, 1);
  await sync.update('a', { note: 'Greek' }, 1);
  server.offline = false;

  assert.equal(await sync.replay(), 0);
  assert.equal(server.rows.get('a').qty, '2');
  assert.equal(server.rows.get('a').note, 'Greek');
});

test("offline edit is reapplied over another device's change", async () => {
  const { sync, server, otherDevice } = setup();
  server.offline = true;
  await sync.update('a', { category: 'Cold Things' }, 1);
  otherDevice('a', { qty: '3' });
  server.offline = false;

  assert.equal(await sync.replay(), 0);
  assert.equal(server.rows.get('a').category, 'Cold Things');
  assert.equal(server.rows.get('a').qty, '3');
});

test('conflict retry uses a new operationId', async () => {
  const { sync, server, otherDevice } = setup();
  server.offline = true;
  await sync.update('a', { category: 'Cold Things' }, 1);
  otherDevice('a', { qty: '3' });
  server.offline = false;
  await sync.replay();

  const ids = server.calls.map((c) => c.body.operationId);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
});

test('offline edit to a deleted item is dropped', async () => {
  const { sync, server, cached } = setup();
  server.offline = true;
  await sync.update('a', { qty: '2' }, 1);
  server.rows.delete('a');
  server.offline = false;

  assert.equal(await sync.replay(), 0);
  assert.equal(cached.has('a'), false);
});

test('a proxy 404 keeps the edit queued', async () => {
  const { sync, server, cached } = setup();
  server.intercept = () => new Response('<html>404</html>', { status: 404 });

  assert.equal((await sync.update('a', { qty: '2' }, 1)).status, 'queued');
  assert.equal(await sync.replay(), 1);
  assert.equal(cached.get('a').qty, '2');
});

test('a change queued during replay is kept', async () => {
  const { sync, server } = setup();
  server.offline = true;
  await sync.update('a', { qty: '2' }, 1);
  server.offline = false;
  let release;
  const held = new Promise((r) => { release = r; });
  server.intercept = () => held;
  const replaying = sync.replay();
  server.offline = true;
  await sync.update('b', { qty: '5' }, 1);
  release();
  await replaying;

  server.offline = false;
  server.intercept = null;
  assert.equal(await sync.replay(), 0);
  assert.equal(server.rows.get('a').qty, '2');
  assert.equal(server.rows.get('b').qty, '5');
});

test('item added and edited offline syncs in order', async () => {
  const { sync, server, addEggs } = setup();
  server.offline = true;
  await addEggs();
  await sync.update('c', { qty: '12' }, 1);
  server.offline = false;

  assert.equal(await sync.replay(), 0);
  assert.equal(server.rows.get('c').qty, '12');
});

test('a failed add blocks its later edit', async () => {
  const { sync, server, addEggs } = setup();
  server.offline = true;
  await addEggs();
  await sync.update('c', { qty: '12' }, 1);
  server.offline = false;
  server.intercept = ({ method }) => method === 'POST' && new Response('error', { status: 500 });

  assert.equal(await sync.replay(), 2);
  assert.equal(server.calls.some((c) => c.body.qty === '12'), false);
});

test('concurrent replays share one run', async () => {
  const { sync, server } = setup();
  server.offline = true;
  await sync.update('a', { qty: '2' }, 1);
  server.offline = false;

  assert.deepEqual(await Promise.all([sync.replay(), sync.replay()]), [0, 0]);
  assert.equal(server.calls.length, 1);
});

test('a partly synced item keeps its queued edit in the cache', async () => {
  const { sync, server, cached } = setup();
  server.offline = true;
  await sync.update('a', { qty: '2' }, 1);
  await sync.update('a', { note: 'Greek' }, 1);
  server.offline = false;
  server.intercept = ({ body }) => body.note && new Response('error', { status: 500 });

  assert.equal(await sync.replay(), 1);
  assert.equal(cached.get('a').qty, '2');
  assert.equal(cached.get('a').note, 'Greek');
});

test('online edit is saved and cached', async () => {
  const { sync, server, cached } = setup();
  const result = await sync.update('a', { qty: '2' }, 1);

  assert.equal(result.status, 'saved');
  assert.deepEqual(result.item, server.rows.get('a'));
  assert.deepEqual(cached.get('a'), server.rows.get('a'));
});

test('online edit with a stale version reports conflict', async () => {
  const { sync, server, otherDevice } = setup();
  otherDevice('a', { qty: '3' });
  const result = await sync.update('a', { note: 'Greek' }, 1);

  assert.equal(result.status, 'conflict');
  assert.deepEqual(result.item, server.rows.get('a'));
  assert.equal(sync.queueLength(), 0);
});

test('online edit of a deleted item reports deleted', async () => {
  const { sync, server, cached } = setup();
  server.rows.delete('a');

  assert.equal((await sync.update('a', { qty: '2' }, 1)).status, 'deleted');
  assert.equal(sync.queueLength(), 0);
  assert.equal(cached.has('a'), false);
});

test("online edit flushes that item's queued changes first", async () => {
  const { sync, server } = setup();
  server.offline = true;
  await sync.update('a', { qty: '2' }, 1);
  server.offline = false;

  assert.equal((await sync.update('a', { note: 'Greek' }, 1)).status, 'saved');
  assert.equal(server.rows.get('a').qty, '2');
  assert.equal(server.rows.get('a').note, 'Greek');
});

test('deleting an unsynced item does not bring it back', async () => {
  const { sync, server, addEggs } = setup();
  server.offline = true;
  await addEggs();
  server.offline = false;
  await sync.remove('c');
  await sync.replay();

  assert.equal(server.rows.has('c'), false);
  assert.equal(sync.queueLength(), 0);
});

test('an add whose response was lost does not strand later edits', async () => {
  const { sync, server, addEggs } = setup();
  server.loseResponses = true;
  await addEggs();
  await sync.replay();
  server.loseResponses = false;
  server.now += 6 * 60 * 1000; // the server has forgotten the operationId

  assert.equal((await sync.update('c', { qty: '12' }, 1)).status, 'saved');
  assert.equal(server.rows.get('c').qty, '12');
  assert.equal(sync.queueLength(), 0);
});

test('a queued job in the old format without a body does not stop syncing', async () => {
  const { sync, server, stored } = setup();
  server.offline = true;
  await sync.update('a', { qty: '2' }, 1);
  server.offline = false;
  const [key] = stored.keys();
  stored.set(key, JSON.stringify([{ type: 'DELETE', path: '/api/items/7' }, ...JSON.parse(stored.get(key))]));

  assert.equal(await sync.replay(), 0);
  assert.equal(server.rows.get('a').qty, '2');
});

test('replay stops after the first requests that get no answer', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ ...YOGURT, id: `item-${i}` }));
  const { sync, server } = setup(many);
  server.offline = true;
  for (const { id } of many) await sync.update(id, { qty: '2' }, 1);
  server.offline = false;
  server.intercept = () => { throw new TypeError('Failed to fetch'); };

  assert.equal(await sync.replay(), 20);
  assert.ok(server.calls.length <= 6, `${server.calls.length} requests`);
});

for (const [name, change] of [
  ['edit', (sync) => sync.update('a', { note: 'Greek' }, 1)],
  ['delete', (sync) => sync.remove('a')]
]) {
  test(`${name} behind queued changes is stored before waiting for the network`, async () => {
    const { sync, server } = setup();
    server.offline = true;
    await sync.update('a', { qty: '2' }, 1);
    server.offline = false;
    let release;
    server.intercept = () => new Promise((r) => { release = r; });
    const pending = change(sync);
    await new Promise((r) => setTimeout(r, 5));

    assert.equal(sync.queueLength(), 2);
    server.intercept = null;
    release();
    await pending;
    await sync.replay();
    assert.equal(sync.queueLength(), 0);
  });
}

test('an item deleted offline stays gone when only its earlier edit syncs', async () => {
  const { sync, server, cached } = setup();
  server.offline = true;
  await sync.update('a', { qty: '2' }, 1);
  await sync.remove('a');
  server.offline = false;
  server.intercept = ({ method }) => method === 'DELETE' && new Response('error', { status: 500 });

  assert.equal(await sync.replay(), 1);
  assert.equal(cached.has('a'), false);
});

test('an item received live can be edited offline without losing its name', async () => {
  const { sync, server, cached } = setup();
  await sync.receive({ ...YOGURT, id: 'd', name: 'Eggs' });
  server.offline = true;
  await sync.update('d', { qty: '12' }, 1);

  assert.equal(cached.get('d').name, 'Eggs');
  assert.equal(cached.get('d').qty, '12');
});

test('a live update keeps queued edits in the cache', async () => {
  const { sync, server, cached } = setup();
  server.offline = true;
  await sync.update('a', { note: 'Greek' }, 1);
  await sync.receive({ ...YOGURT, qty: '3', version: 2 });

  assert.equal(cached.get('a').qty, '3');
  assert.equal(cached.get('a').note, 'Greek');
});

test('a late live update does not replace a newer cached item', async () => {
  const { sync, cached } = setup();
  await sync.update('a', { qty: '2' }, 1);
  await sync.receive(YOGURT);

  assert.equal(cached.get('a').qty, '2');
});

test('a live delete removes the cached item', async () => {
  const { sync, cached } = setup();
  await sync.receiveDeleted('a');

  assert.equal(cached.has('a'), false);
});

test("a move is reapplied over another device's change", async () => {
  const { sync, server, otherDevice } = setup();
  otherDevice('a', { qty: '3' });
  await sync.apply('a', { position: 5 });
  await sync.replay();

  assert.equal(server.rows.get('a').position, 5);
  assert.equal(server.rows.get('a').qty, '3');
});

test('an offline move syncs on reconnect', async () => {
  const { sync, server } = setup();
  server.offline = true;
  await sync.apply('a', { position: 5 });
  server.offline = false;

  assert.equal(await sync.replay(), 0);
  assert.equal(server.rows.get('a').position, 5);
});

test('moving a deleted item does nothing', async () => {
  const { sync, server } = setup();
  server.rows.delete('a');
  await sync.apply('a', { position: 5 });
  await sync.replay();

  assert.equal(sync.queueLength(), 0);
  assert.equal(server.rows.has('a'), false);
});

test("a tick is reapplied over another device's reorder", async () => {
  const { sync, server, otherDevice } = setup();
  otherDevice('a', { position: 4 });
  await sync.apply('a', { isChecked: true });
  await sync.replay();

  assert.equal(server.rows.get('a').isChecked, true);
  assert.equal(server.rows.get('a').position, 4);
});

test('moving an item already deleted here does not bring back a blank row', async () => {
  const { sync, server, cached } = setup();
  server.offline = true;
  await sync.remove('a');
  await sync.apply('a', { position: 5 });

  assert.equal(cached.has('a'), false);
  assert.equal(sync.queueLength(), 1);
});

test('a tick is stored at once and sent in the background', async () => {
  const { sync, server, cached } = setup();
  let release;
  server.intercept = () => new Promise((r) => { release = r; });
  await sync.apply('a', { isChecked: true }); // must not wait for the server

  assert.equal(cached.get('a').isChecked, true);
  assert.equal(sync.queueLength(), 1);
  server.intercept = null;
  await new Promise((r) => setTimeout(r, 5));
  release();
  assert.equal(await sync.replay(), 0);
  assert.equal(server.rows.get('a').isChecked, true);
});

test('a new item is sent once, without checking for it first', async () => {
  const { sync, server, addEggs } = setup();
  await addEggs();
  await sync.replay();

  assert.deepEqual(server.calls.map((c) => c.method), ['POST']);
});

test('items added together reach the server in order', async () => {
  const { sync, server } = setup([]);
  server.offline = true;
  for (const id of ['x', 'y', 'z']) {
    await sync.create({ id, operationId: `add-${id}`, name: id }, { ...YOGURT, id, name: id });
  }
  server.offline = false;
  server.intercept = ({ body }) => body.id === 'x' && new Promise((r) => setTimeout(r, 10));
  await sync.replay();

  assert.deepEqual([...server.rows.keys()], ['x', 'y', 'z']);
});

test('a stalled request gives up and the change stays queued', async () => {
  const stalled = (path, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  const http = createHttp(stalled, { timeoutMs: 5 });

  await assert.rejects(http('GET', '/api/items'), (err) => err.unreachable === true);
});

test('a list from the server keeps changes that are still waiting', async () => {
  const { sync, server, addEggs } = setup();
  server.offline = true;
  await addEggs();
  await sync.apply('a', { isChecked: true });
  await sync.remove('b');
  const shown = sync.withQueued([YOGURT, MILK]);

  assert.deepEqual(shown.map((i) => [i.name, i.isChecked]), [['Yogurt', true], ['Eggs', false]]);
});

test('a change is sent when the signal returns during a failing attempt', async () => {
  const { sync, server } = setup();
  let fail;
  server.intercept = () => new Promise((_, reject) => { fail = () => reject(new TypeError('Failed to fetch')); });
  await sync.apply('a', { isChecked: true });
  await new Promise((r) => setTimeout(r, 5));
  const onReconnect = sync.replay();
  server.intercept = null;
  fail();

  assert.equal(await onReconnect, 0);
  assert.equal(server.rows.get('a').isChecked, true);
});

test('a list requested before a delete or add was accepted does not undo it on screen', async () => {
  const { sync, server } = setup();
  const BREAD = { ...YOGURT, id: 'c', name: 'Bread' };
  const late = [YOGURT, MILK]; // what the server answers before either arrives
  const recent = sync.watchAccepted();
  await sync.remove('a');
  await sync.create({ id: 'c', operationId: 'op-c', name: 'Bread', category: BREAD.category }, BREAD);
  await sync.replay();
  assert.equal(sync.queueLength(), 0);
  assert.deepEqual([...server.rows.keys()], ['b', 'c']);

  assert.deepEqual(recent.merge(late).map((i) => i.name), ['Milk', 'Bread']);
  assert.deepEqual(recent.merge([MILK, BREAD]).map((i) => i.name), ['Milk', 'Bread']);
  recent.stop();
});

test("another device's delete or add also survives a list that was already on its way", async () => {
  const { sync } = setup();
  const recent = sync.watchAccepted();
  await sync.receiveDeleted('a');
  await sync.receive({ ...YOGURT, id: 'd', name: 'Eggs' });
  await sync.receive({ ...YOGURT, id: 'e', name: 'Jam' });
  await sync.receiveDeleted('e');

  assert.deepEqual(recent.merge([YOGURT, MILK]).map((i) => i.name), ['Milk', 'Eggs']);
  recent.stop();
});

test('changes from before the list was requested are left to the list', async () => {
  const { sync } = setup();
  await sync.receiveDeleted('a');
  const recent = sync.watchAccepted();
  assert.deepEqual(recent.merge([YOGURT, MILK]), [YOGURT, MILK]);
  recent.stop();
});

test('a list requested before a tick or edit was accepted does not undo it on screen', async () => {
  const { sync } = setup();
  const recent = sync.watchAccepted();
  await sync.apply('a', { isChecked: true });
  await sync.replay();
  await sync.update('b', { qty: '2' }, 1);

  const shown = recent.merge([YOGURT, MILK]);
  assert.equal(shown[0].isChecked, true);
  assert.equal(shown[1].qty, '2');
  // A list with someone's even newer change wins
  assert.equal(recent.merge([{ ...YOGURT, name: 'Skyr', version: 9 }])[0].name, 'Skyr');
  recent.stop();
});
