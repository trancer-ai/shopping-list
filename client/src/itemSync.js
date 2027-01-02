// client/src/itemSync.js
// Sends item changes to the server, queueing them while it can't be reached.
// Dependencies are passed in so this can be tested without a browser.
const QUEUE_KEY = 'sl.queue.v1';
const MAX_PARALLEL = 6;

// On a weak signal a request can hang for minutes, so give up after a while.
export function createHttp(fetchFn, { timeoutMs = 8000 } = {}) {
  return async function http(method, path, body) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      return await request(fetchFn, method, path, body, abort.signal);
    } catch (err) {
      throw abort.signal.aborted ? unreachable('timed out') : err;
    } finally {
      clearTimeout(timer);
    }
  };
}

const unreachable = (message) => Object.assign(new Error(message), { unreachable: true });

async function request(fetchFn, method, path, body, signal) {
  let res;
  try {
    res = await fetchFn(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    throw unreachable(err.message);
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
  function enqueue(type, path, body, extra) {
    editQueue((q) => [...q, { type, path, body, enqueuedAt: Date.now(), ...extra }]);
  }
  function dequeue(operationId) {
    editQueue((q) => q.filter((j) => j.body.operationId !== operationId));
  }
  const hasQueued = (id) => loadQueue().some((j) => itemIdOf(j) === id);

  const isQueuedFor = (id, type) => (j) => j.type === type && itemIdOf(j) === id;

  // Items as the user should see them: with changes that are still to be sent.
  function withQueued(items) {
    const queue = loadQueue();
    const known = new Set(items.map((i) => i.id));
    const added = queue
      .filter((j) => j.type === 'POST' && j.item && !known.has(j.item.id))
      .map((j) => j.item);
    return [...items, ...added]
      .filter((i) => !queue.some(isQueuedFor(i.id, 'DELETE')))
      .map((i) => queue.filter(isQueuedFor(i.id, 'PATCH')).reduce((acc, j) => applyPatch(acc, j.body), i));
  }

  // A list can be on its way while the server accepts a change, so it arrives
  // out of date. Watching from before the request lets that be put right.
  const watchers = new Set();
  function accepted(id, item) {
    for (const changes of watchers) changes.set(id, item); // null: deleted
  }
  function watchAccepted() {
    const changes = new Map();
    watchers.add(changes);
    return {
      merge(items) {
        const known = new Set(items.map((i) => i.id));
        const added = [...changes.values()].filter((i) => i && !known.has(i.id));
        const kept = items.filter((i) => changes.get(i.id) !== null).map((i) => {
          const mine = changes.get(i.id);
          return mine?.version > i.version ? mine : i;
        });
        return [...kept, ...added];
      },
      stop: () => watchers.delete(changes)
    };
  }

  async function cacheServerItem(item) {
    const shown = withQueued([item]).find((i) => i.id === item.id);
    if (shown) await cache.upsert(shown);
  }

  async function settleAccepted(job, item) {
    const id = itemIdOf(job);
    dequeue(job.body.operationId);
    accepted(id, job.type === 'DELETE' ? null : item);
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
    if (job.unsent) {
      editQueue((q) => q.map((j) => (
        j.body.operationId === job.body.operationId ? { ...j, unsent: false } : j
      )));
      return http('POST', job.path, job.body);
    }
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
        accepted(itemIdOf(job), null);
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

  // The first waiting job of each item, so one item's changes stay in order.
  // Adds go one at a time, because the server positions them as they arrive.
  function nextJobs(attempted, blocked) {
    const first = new Map();
    for (const job of loadQueue()) {
      const id = itemIdOf(job);
      if (!first.has(id) && !blocked.has(id)) first.set(id, job);
    }
    const jobs = [...first.values()].filter((j) => !attempted.has(j.body.operationId));
    return jobs[0]?.type === 'POST'
      ? [jobs[0]]
      : jobs.filter((j) => j.type !== 'POST').slice(0, MAX_PARALLEL);
  }

  async function runReplay() {
    const attempted = new Set();
    const blocked = new Set(); // later changes must not overtake a failed one
    for (;;) {
      const jobs = nextJobs(attempted, blocked);
      if (!jobs.length) return loadQueue().length;
      const outcomes = await Promise.all(jobs.map((job) => replayJob(job, attempted)));
      // Don't wait for every other job to time out as well.
      if (outcomes.includes('unreachable')) return loadQueue().length;
      outcomes.forEach((outcome, i) => {
        if (outcome === 'failed') blocked.add(itemIdOf(jobs[i]));
      });
    }
  }

  // Callers share one run. If asked again during it, try once more for anything
  // left, since the connection may have come back in the meantime.
  let running = null;
  let askedAgain = false;
  function replay() {
    if (running) {
      askedAgain = true;
      return running;
    }
    running = (async () => {
      let remaining;
      do {
        askedAgain = false;
        remaining = await runReplay();
      } while (remaining && askedAgain);
      return remaining;
    })().finally(() => { running = null; });
    return running;
  }

  // Anything that fails stays queued for the next attempt.
  const sendInBackground = () => { replay().catch(() => {}); };

  const sync = {
    queueLength: () => loadQueue().length,
    replay,

    withQueued,
    watchAccepted,

    // Adds, ticks, moves and deletes are stored here first and sent in the
    // background, so they show at once and survive the app being closed.
    async create(body, item) {
      enqueue('POST', '/api/items', body, { item, unsent: true });
      await cache.upsert(item);
      sendInBackground();
      return item;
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
      accepted(id, item);
      await cache.upsert(item);
      return { status: 'saved', item };
    },

    // For changes that should win even if the item was changed elsewhere
    // meanwhile, such as a tick or a new position. Replay reapplies them.
    async apply(id, patch) {
      const cached = await cache.get(id);
      if (!cached) return; // deleted
      enqueue('PATCH', `/api/items/${id}`, { ...patch, operationId: newOperationId(), version: cached.version });
      await cache.upsert(applyPatch(cached, patch));
      sendInBackground();
    },

    async remove(id) {
      enqueue('DELETE', `/api/items/${id}`, { operationId: newOperationId() });
      await cache.remove(id);
      sendInBackground();
    },

    // Changes pushed by the server. Caching them lets those items be edited
    // offline, and lets changes be checked against the right version.
    async receive(item) {
      accepted(item.id, item);
      const cached = await cache.get(item.id);
      if (cached?.version > item.version) return;
      await cacheServerItem(item);
    },

    async receiveDeleted(id) {
      accepted(id, null);
      await cache.remove(id);
    }
  };
  return sync;
}
