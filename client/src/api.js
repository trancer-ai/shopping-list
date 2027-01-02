// client/src/api.js
import {
  cacheReplaceAllItems,
  cacheUpsertItem,
  cacheDeleteItem,
  cacheGetAllItems,
  cacheGetItem
} from './db.js';
import { createHttp, createItemSync } from './itemSync.js';
import { sortItems, nextPosition } from './itemOrder.js';

const newId = () => crypto.randomUUID();

const http = createHttp((...args) => fetch(...args)); // same origin
const sync = createItemSync({
  http,
  storage: localStorage,
  cache: { get: cacheGetItem, upsert: cacheUpsertItem, remove: cacheDeleteItem },
  newOperationId: newId
});

// ------------- Public API -------------

// The list as last saved on this device, including changes still to be sent.
export async function getSavedItems(sort = 'category') {
  return sortItems(sync.withQueued(await cacheGetAllItems()), sort);
}

export async function getItems(listId = 'default', sort = 'category') {
  const params = new URLSearchParams({ sort });
  const before = new Map((await cacheGetAllItems()).map((i) => [i.id, i.version]));
  let fetched;
  try {
    fetched = await http('GET', `/api/lists/${encodeURIComponent(listId)}/items?${params}`);
  } catch {
    return getSavedItems(sort);
  }
  // An item saved here while the list was on its way is newer than the list's copy.
  const saved = new Map((await cacheGetAllItems()).map((i) => [i.id, i]));
  const items = fetched.map((item) => {
    const mine = saved.get(item.id);
    return mine?.version > item.version && mine.version !== before.get(item.id) ? mine : item;
  });
  await cacheReplaceAllItems(sync.withQueued(items));
  if (sync.queueLength()) sync.replay().catch(() => {}); // the server is reachable
  return sortItems(sync.withQueued(items), sort);
}

export async function lookupBarcode(barcode) {
  try {
    return await http('GET', `/api/barcodes/${encodeURIComponent(barcode)}`);
  } catch {
    return { found: false, name: null, category: null, note: null, source: null };
  }
}

export async function addItem(item) {
  const id = newId();
  const operationId = newId();
  const body = { id, operationId, name: item.name, qty: item.qty, note: item.note, category: item.category };
  if (item.barcode) body.barcode = item.barcode;
  const optimistic = {
    id,
    name: item.name.trim(),
    qty: item.qty || '',
    note: item.note || '',
    category: item.category || 'General Food',
    isChecked: false,
    position: nextPosition(await cacheGetAllItems()),
    version: 1,
    updatedAt: new Date().toISOString(),
  };
  return sync.create(body, optimistic);
}

// Returns { status: 'saved' | 'queued' | 'conflict' | 'deleted', item? }.
// expectedVersion is the version the user was looking at when they edited.
export function editItem(id, patch, expectedVersion) {
  return sync.update(id, patch, expectedVersion);
}

export function updateItem(id, patch) {
  return sync.apply(id, patch);
}

export async function deleteItem(id) {
  await sync.remove(id);
  return true;
}

export const getQueueLength = () => sync.queueLength();
export const replayQueue = () => sync.replay();

export const withQueued = (items) => sync.withQueued(items);

// Keep the offline cache in step with a live update from the server.
export async function cacheLiveUpdate(msg) {
  if (msg.type === 'item.deleted') await sync.receiveDeleted(msg.id);
  else if (msg.item) await sync.receive(msg.item);
}
