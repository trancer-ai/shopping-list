import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { stamp } from '../stampServiceWorker.js';

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://list.test';

// Runs the built worker with a fake cache and network.
function startWorker({ files, network }) {
  const cached = new Map();
  const handlers = {};
  const pathOf = (r) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).pathname;
  const cache = { addAll: async (reqs) => { for (const r of reqs) cached.set(pathOf(r), `cached ${pathOf(r)}`); } };
  vm.runInNewContext(stamp(source, 'build-1', files), {
    URL, Promise, setTimeout: (f) => setTimeout(f, 5),
    Request: class { constructor(path) { this.url = ORIGIN + path; } },
    fetch: network,
    caches: { open: async () => cache, keys: async () => [], match: async (r) => cached.get(pathOf(r)) },
    self: { location: { origin: ORIGIN }, addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting() {}, clients: { claim() {} } }
  });
  return {
    cached,
    async install() { let done; handlers.install({ waitUntil: (p) => { done = p; } }); await done; },
    get(path, mode = 'no-cors') {
      let response;
      handlers.fetch({ request: { url: ORIGIN + path, mode, method: 'GET' }, respondWith: (p) => { response = p; } });
      return response;
    }
  };
}

const files = ['/assets/index-abc.js', '/assets/index-abc.css'];
const offline = async () => { throw new TypeError('offline'); };

test('the app opens offline with its code and styles', async () => {
  const worker = startWorker({ files, network: offline });
  await worker.install();

  assert.equal(await worker.get('/', 'navigate'), 'cached /');
  for (const file of files) assert.equal(await worker.get(file), `cached ${file}`);
});

test('a newer page is used online but never mixed into the older offline copy', async () => {
  const worker = startWorker({ files, network: async () => 'new page' });
  await worker.install();

  assert.equal(await worker.get('/', 'navigate'), 'new page');
  assert.equal(worker.cached.get('/'), 'cached /');
});

test('API requests are left to the app', async () => {
  const worker = startWorker({ files, network: offline });
  assert.equal(worker.get('/api/lists/default/items'), undefined);
});

test('the saved app opens when the network stalls', async () => {
  const worker = startWorker({ files, network: () => new Promise(() => {}) });
  await worker.install();

  assert.equal(await worker.get('/', 'navigate'), 'cached /');
});
