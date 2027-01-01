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
  const service = createItemsService(inMemoryRepository(rows), createIdempotencyStore());
  const server = { rows, offline: false, calls: [], intercept: null };
  const json = (status, data) => new Response(data === undefined ? null : JSON.stringify(data), { status });

  async function fetchFn(path, { method, body }) {
    const payload = JSON.parse(body);
    if (server.offline) throw new TypeError('Failed to fetch');
    server.calls.push({ method, path, body: payload });
    const intercepted = await server.intercept?.({ method, path, body: payload });
    if (intercepted) return intercepted;

    const id = path.split('/').pop();
    if (method === 'POST') {
      const { operationId, ...fields } = payload;
      return json(200, (await service.createItem(operationId, fields)).item);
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
  return { sync, server, cached, otherDevice, addEggs };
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
  assert.deepEqual(server.calls.map((c) => c.method), ['POST']);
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

  assert.equal(server.rows.has('c'), false);
  assert.equal(sync.queueLength(), 0);
});
