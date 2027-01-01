// client/src/itemSync.js
// Sends item changes to the server, queueing them while it can't be reached.
// Dependencies are passed in so this can be tested without a browser.
const QUEUE_KEY = 'sl.queue.v1';

export function createHttp(fetchFn) {
  return async function http(method, path, body) {
    let res;
    try {
      res = await fetchFn(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      throw Object.assign(new Error(err.message), { unreachable: true });
    }
    if (res.status === 409) {
      const data = await res.json().catch(() => ({}));
      const err = new Error('version conflict');
      err.conflict = true;
      err.current = data.item;
      throw err;
    }
    if (!res.ok) {
      const msg = await res.text().catch(() => res.statusText);
      const err = new Error(msg || `HTTP ${res.status}`);
      err.notFound = res.status === 404 && isApiNotFound(msg);
      throw err;
    }
    if (res.status === 204) return null;
    return res.json();
  };
}

// A reverse proxy can answer 404 by itself while the app is down. Only the
// API's own answer means the item is really gone.
function isApiNotFound(text) {
  try { return JSON.parse(text).error === 'not found'; }
  catch { return false; }
}

const itemIdOf = (job) => (job.type === 'POST' ? job.body.id : job.path.split('/').pop());

function applyPatch(item, { operationId, version, ...patch }) {
  return { ...item, ...patch };
}

export function createItemSync({ http, storage, cache, newOperationId }) {
  function loadQueue() {
    try {
      // Early versions queued deletes without a body, which the server rejects.
      return JSON.parse(storage.getItem(QUEUE_KEY) || '[]').filter((j) => j.body?.operationId);
    } catch { return []; }
  }
  // Always edits a freshly loaded queue: jobs can be added while a request is
  // in flight, and saving an earlier copy would discard them.
  function editQueue(change) {
    storage.setItem(QUEUE_KEY, JSON.stringify(change(loadQueue())));
  }
  function enqueue(type, path, body) {
    editQueue((q) => [...q, { type, path, body, enqueuedAt: Date.now() }]);
  }
  function dequeue(operationId) {
    editQueue((q) => q.filter((j) => j.body.operationId !== operationId));
  }
  const hasQueued = (id) => loadQueue().some((j) => itemIdOf(j) === id);

  const isQueuedFor = (id, type) => (j) => j.type === type && itemIdOf(j) === id;

  // Keep a server copy of an item in the cache, with our unsent changes on top.
  async function cacheServerItem(item) {
    const queue = loadQueue();
    if (queue.some(isQueuedFor(item.id, 'DELETE'))) return;
    await cache.upsert(
      queue.filter(isQueuedFor(item.id, 'PATCH')).reduce((acc, j) => applyPatch(acc, j.body), item)
    );
  }

  async function settleAccepted(job, item) {
    const id = itemIdOf(job);
    dequeue(job.body.operationId);
    if (job.type === 'DELETE') return cache.remove(id);

    // Later changes to this item were queued against the version before this one.
    const isLaterPatch = isQueuedFor(id, 'PATCH');
    editQueue((q) => q.map((j) => (
      isLaterPatch(j) ? { ...j, body: { ...j.body, version: item.version } } : j
    )));
    await cacheServerItem(item);
  }

  // An add can reach the server even though its response was lost, and sending
  // it again later fails as a duplicate. Ask first: version 0 never matches, so
  // this changes nothing and answers with the item if it is there.
  async function sendQueuedAdd(job) {
    try {
      await http('PATCH', `/api/items/${job.body.id}`, { operationId: newOperationId(), version: 0 });
    } catch (err) {
      if (err.conflict && err.current) return err.current;
      if (!err.notFound) throw err;
    }
    return http('POST', job.path, job.body);
  }

  // Returns 'done', or 'failed' / 'unreachable' if the job has to stay queued.
  async function replayJob(job, attempted, canRetry = true) {
    attempted.add(job.body.operationId);
    let item;
    try {
      item = job.type === 'POST'
        ? await sendQueuedAdd(job)
        : await http(job.type, job.path, job.body);
    } catch (err) {
      if (err.notFound && job.type !== 'POST') {
        dequeue(job.body.operationId);
        await cache.remove(itemIdOf(job));
        return 'done';
      }
      if (err.conflict && err.current && job.type === 'PATCH' && canRetry) {
        // Someone else changed the item. Reapply just our fields on top. The
        // server remembers results by operationId, so the retry needs a new one.
        const body = { ...job.body, operationId: newOperationId(), version: err.current.version };
        editQueue((q) => q.map((j) => (
          j.body.operationId === job.body.operationId ? { ...j, body } : j
        )));
        return replayJob({ ...job, body }, attempted, false);
      }
      return err.unreachable ? 'unreachable' : 'failed';
    }
    await settleAccepted(job, item);
    return 'done';
  }

  async function runReplay() {
    const attempted = new Set();
    const blocked = new Set(); // later changes must not overtake a failed one
    for (;;) {
      const job = loadQueue().find((j) => (
        !attempted.has(j.body.operationId) && !blocked.has(itemIdOf(j))
      ));
      if (!job) return loadQueue().length;
      const outcome = await replayJob(job, attempted);
      // Don't wait for every other job to time out as well.
      if (outcome === 'unreachable') return loadQueue().length;
      if (outcome === 'failed') blocked.add(itemIdOf(job));
    }
  }

  let running = null;
  function replay() {
    running ??= runReplay().finally(() => { running = null; });
    return running;
  }

  const sync = {
    queueLength: () => loadQueue().length,
    replay,

    async create(body, optimistic) {
      let created;
      try {
        created = await http('POST', '/api/items', body);
      } catch {
        enqueue('POST', '/api/items', body);
        created = optimistic;
      }
      await cache.upsert(created);
      return created;
    },

    async update(id, patch, expectedVersion) {
      const path = `/api/items/${id}`;
      const body = { ...patch, operationId: newOperationId(), version: expectedVersion };

      async function queueUpdate() {
        enqueue('PATCH', path, body);
        const item = {
          ...applyPatch((await cache.get(id)) || { id }, patch),
          updatedAt: new Date().toISOString()
        };
        await cache.upsert(item);
        return { status: 'queued', item };
      }

      if (hasQueued(id)) {
        // Store the change before waiting, so closing the app can't lose it.
        const queued = await queueUpdate();
        await replay();
        if (hasQueued(id)) return queued;
        const synced = await cache.get(id);
        return synced ? { status: 'saved', item: synced } : { status: 'deleted' };
      }

      let item;
      try {
        item = await http('PATCH', path, body);
      } catch (err) {
        if (err.conflict && err.current) {
          await cache.upsert(err.current);
          return { status: 'conflict', item: err.current };
        }
        if (err.notFound) {
          await cache.remove(id);
          return { status: 'deleted' };
        }
        return queueUpdate();
      }
      await cache.upsert(item);
      return { status: 'saved', item };
    },

    // For changes that should win even if the item was changed elsewhere
    // meanwhile, such as a tick or a new position.
    async apply(id, patch) {
      const cached = await cache.get(id);
      if (!cached) return; // deleted
      let { version } = cached;
      for (let attempt = 0; attempt < 3; attempt++) {
        const result = await sync.update(id, patch, version);
        if (result.status !== 'conflict') return;
        version = result.item.version;
      }
    },

    async remove(id) {
      const path = `/api/items/${id}`;
      const body = { operationId: newOperationId() };
      if (hasQueued(id)) {
        enqueue('DELETE', path, body);
        await cache.remove(id);
        await replay();
        return;
      }
      try {
        await http('DELETE', path, body);
      } catch (err) {
        if (!err.notFound) enqueue('DELETE', path, body);
      }
      await cache.remove(id);
    },

    // Changes pushed by the server. Caching them lets those items be edited
    // offline, and lets changes be checked against the right version.
    async receive(item) {
      const cached = await cache.get(item.id);
      if (cached?.version > item.version) return;
      await cacheServerItem(item);
    },

    async receiveDeleted(id) {
      await cache.remove(id);
    }
  };
  return sync;
}
