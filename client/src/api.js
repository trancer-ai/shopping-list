// client/src/api.js
import {
  cacheReplaceAllItems,
  cacheUpsertItem,
  cacheDeleteItem,
  cacheGetAllItems,
  cacheGetItem
} from './db.js';
import { createHttp, createItemSync } from './itemSync.js';
import { sortItems } from './itemOrder.js';

const newId = () => crypto.randomUUID();

const http = createHttp((...args) => fetch(...args)); // same origin
const sync = createItemSync({
  http,
  storage: localStorage,
  cache: { get: cacheGetItem, upsert: cacheUpsertItem, remove: cacheDeleteItem },
  newOperationId: newId
});

// ------------- Public API -------------

export async function getItems(listId = 'default', sort = 'category') {
  const params = new URLSearchParams({ sort });
  try {
    const data = await http('GET', `/api/lists/${encodeURIComponent(listId)}/items?${params}`);
    await cacheReplaceAllItems(data);
    return data;
  } catch {
    return sortItems(await cacheGetAllItems(), sort);
  }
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
    position: 999999,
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

export async function updateItem(id, patch) {
  const existing = await cacheGetItem(id);
  const { item } = await sync.update(id, patch, existing?.version ?? 1);
  return item;
}

export function moveItem(id, position) {
  return sync.move(id, position);
}

export async function deleteItem(id) {
  await sync.remove(id);
  return true;
}

export const getQueueLength = () => sync.queueLength();
export const replayQueue = () => sync.replay();

// Keep the offline cache in step with a live update from the server.
export async function cacheLiveUpdate(msg) {
  if (msg.type === 'item.deleted') await sync.receiveDeleted(msg.id);
  else if (msg.item) await sync.receive(msg.item);
}
