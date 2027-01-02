import React, { useEffect, useRef, useState, useMemo } from 'react';
import { getItems, getSavedItems, withQueued, addItem, editItem, updateItem, deleteItem, replayQueue, getQueueLength, lookupBarcode, cacheLiveUpdate } from './api.js';
import { connectLiveUpdates } from './ws.js';
import BarcodeScanner from './BarcodeScanner.jsx';
import ItemDialog from './ItemDialog.jsx';
import ItemList from './ItemList.jsx';
import { CATS, DEFAULT_CAT } from './categories.js';
import { toDraft, changedFields, rebaseDraft, sameFields } from './itemDraft.js';
import { sortItems, withPositions, changedPositions, loadSort, saveSort } from './itemOrder.js';

const KEY_TO_COLOR = Object.fromEntries(CATS.map(c => [c.key, c.color]));

// Pick readable text color (black/white) given a hex background
function getContrastColor(hex) {
  try {
    const h = hex.replace('#', '');
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    // YIQ formula for perceived brightness
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 160 ? '#111' : '#fff';
  } catch {
    return '#fff';
  }
}

export default function App() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', qty: '', note: '', category: DEFAULT_CAT });
  const [scanning, setScanning] = useState(false);
  const [scanForm, setScanForm] = useState(null); // null = no confirm dialog open
  const [editing, setEditing] = useState(null); // null = no edit dialog open
  const [sort, setSort] = useState(() => loadSort(localStorage)); // 'category' | 'alpha' | 'recent' | '' (manual)

  // Positions from a drag that is still being saved (Map of id -> position).
  // Applied on top of the items so half-saved orders never show.
  const [orderOverride, setOrderOverride] = useState(null);
  const orderSaves = useRef({ last: Promise.resolve(), pending: 0 });
  const shownItems = useMemo(
    () => sortItems(withPositions(items, orderOverride), sort),
    [items, orderOverride, sort]
  );

  // status badge
  const [status, setStatus] = useState(navigator.onLine ? '' : 'Offline Mode');
  const [statusColor, setStatusColor] = useState(navigator.onLine ? '' : '#c62828'); // red

  // history for Undo (last few changes). An entry is either { items }, a snapshot
  // of the list, or { positions, sort }, the order and sort before a drag.
  const [history, setHistory] = useState([]);

  function pushHistory(entry = { items: shownItems.map(i => ({ ...i })) }) {
    setHistory(h => [entry, ...h].slice(0, 5));
  }

  function changeSort(next) {
    setSort(next);
    saveSort(localStorage, next);
  }

  async function refresh() {
    try {
      setLoading(true);
      // Show what's saved on this device straight away, then the server's list.
      setItems(await getSavedItems());
      setItems(await getItems());
      setError('');
    } catch (e) {
      setError(e.message || 'Failed to load items');
    } finally {
      setLoading(false);
    }
  }

  // Changing the sort needs no refresh: the list is sorted here.
  useEffect(() => { refresh(); }, []);

  // online/offline listeners + sync on reconnect
  useEffect(() => {
    function goOffline() {
      setStatus('Offline Mode');
      setStatusColor('#c62828');
    }
    async function goOnline() {
      try {
        const remaining = await replayQueue(); // flush queued writes
        if (remaining === 0) {
          await refresh();                     // only refresh when fully flushed
          setStatus('Online (Synchronized)');
          setStatusColor('#2e7d32');
        } else {
          setStatus('Online (Sync Pending)');
          setStatusColor('#ef6c00');
        }
        setTimeout(() => setStatus(''), 3000);
      } catch {
        setStatus('Online (Sync Pending)');
        setStatusColor('#ef6c00');
        setTimeout(() => setStatus(''), 4000);
      }
    }

    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  // live updates from other clients via WebSocket
  useEffect(() => {
    const disconnect = connectLiveUpdates((msg) => {
      cacheLiveUpdate(msg).catch(() => {});
      if (msg.type === 'item.created' || msg.type === 'item.updated') {
        const item = withQueued([msg.item]).find((i) => i.id === msg.item.id);
        if (!item) return; // deleted here, still to be sent
        setItems((prev) => {
          const idx = prev.findIndex((i) => i.id === item.id);
          if (idx === -1) return [...prev, item];
          if (prev[idx].version > item.version) return prev; // arrived late
          const next = prev.slice();
          next[idx] = item;
          return next;
        });
      } else if (msg.type === 'item.deleted') {
        setItems((prev) => prev.filter((i) => i.id !== msg.id));
      }
    }, catchUp);
    // Phones pause the app in the background, so catch up when it's reopened.
    const onVisible = () => { if (document.visibilityState === 'visible') catchUp(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      disconnect();
    };
  }, []);

  async function catchUp() {
    await replayQueue().catch(() => {});
    await refresh();
  }

  async function onAdd(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    pushHistory();
    await addItem({ ...form, listId: 'default' });
    setForm({ name: '', qty: '', note: '', category: DEFAULT_CAT });
    await refresh();
  }

  async function onBarcodeDetected(code) {
    setScanning(false);
    const lookup = await lookupBarcode(code);
    const category = CATS.some(c => c.key === lookup.category) ? lookup.category : DEFAULT_CAT;
    setScanForm({ barcode: code, name: lookup.name || '', qty: '', note: lookup.note || '', category });
  }

  function onCancelScan() {
    setScanning(false);
  }

  async function onConfirmScan(e) {
    e.preventDefault();
    if (!scanForm.name.trim()) return;
    pushHistory();
    await addItem({ ...scanForm, listId: 'default' });
    setScanForm(null);
    await refresh();
  }

  function onCancelConfirm() {
    setScanForm(null);
  }

  function openEdit(item) {
    const original = toDraft(item);
    setEditing({ token: {}, id: item.id, version: item.version, original, draft: original, message: '', busy: false });
  }

  async function onSaveEdit(e) {
    e.preventDefault();
    const { token, id, version, original, draft } = editing;
    if (!draft.name.trim()) return;
    const patch = changedFields(original, draft);
    if (!Object.keys(patch).length) {
      setEditing(null);
      return;
    }

    const before = { items: shownItems.map(i => ({ ...i })) };
    // The dialog may be cancelled, or reopened, while saving.
    const updateDialog = (next) => setEditing(prev => (prev?.token === token ? next : prev));
    updateDialog({ ...editing, message: '', busy: true });
    let result;
    try {
      result = await editItem(id, patch, version);
      // If the item was only moved or ticked meanwhile, there's nothing to warn about.
      for (let retries = 0; retries < 2 && result.status === 'conflict' && sameFields(original, result.item); retries++) {
        result = await editItem(id, patch, result.item.version);
      }
    } catch {
      updateDialog({ ...editing, message: "Couldn't save. Try again.", busy: false });
      return;
    }

    if (result.status === 'conflict') {
      const current = result.item;
      // Show their change in the list too, so a later Undo won't revert it.
      setItems(prev => prev.map(i => (i.id === id ? current : i)));
      updateDialog({
        token,
        id,
        version: current.version,
        original: toDraft(current),
        draft: rebaseDraft(original, draft, current),
        message: 'This item was changed on another device. Save again to keep your changes, or cancel.',
        busy: false
      });
      return;
    }
    if (result.status === 'deleted') {
      setItems(prev => prev.filter(i => i.id !== id));
      // busy stays on: there is nothing left to save to.
      updateDialog({ ...editing, message: 'This item was deleted on another device.', busy: true });
      return;
    }
    pushHistory(before);
    updateDialog(null);
    await refresh();
  }

  async function toggleChecked(item) {
    pushHistory();
    await updateItem(item.id, { isChecked: !item.isChecked });
    await refresh();
  }

  async function remove(id) {
    pushHistory();
    await deleteItem(id);
    await refresh();
  }

  function onReorder(orderedIds) {
    const positions = changedPositions(shownItems, orderedIds);
    if (!positions.size && sort === '') return;
    const before = new Map(shownItems.filter(i => positions.has(i.id)).map(i => [i.id, i.position]));
    pushHistory({ positions: before, sort });
    changeSort('');
    if (positions.size) saveOrder(positions);
  }

  // Saves run one after another, so an older order can't finish last.
  function saveOrder(positions) {
    const saves = orderSaves.current;
    saves.pending += 1;
    setOrderOverride(prev => new Map([...(prev ?? []), ...positions]));
    saves.last = saves.last.then(async () => {
      try {
        await Promise.all([...positions].map(([id, position]) => updateItem(id, { position })));
        await refresh();
      } catch (e) {
        setError(e.message || 'Failed to save the order');
      } finally {
        saves.pending -= 1;
        if (saves.pending === 0) setOrderOverride(null);
      }
    });
    return saves.last;
  }

  async function manualSync() {
    try {
      const remaining = await replayQueue();
      if (remaining === 0) {
        await refresh();
        setStatus('Online (Manual Sync)');
        setStatusColor('#2e7d32');
      } else {
        setStatus('Sync Pending');
        setStatusColor('#ef6c00');
      }
      setTimeout(() => setStatus(''), 3000);
    } catch {
      setStatus('Sync failed');
      setStatusColor('#ef6c00');
      setTimeout(() => setStatus(''), 3000);
    }
  }

  async function undoLast() {
    const prev = history[0];
    if (!prev) return;
    setHistory(h => h.slice(1));

    if (prev.positions) {
      changeSort(prev.sort);
      await saveOrder(prev.positions);
      showUndone();
      return;
    }

    const prevById = new Map(prev.items.map(i => [i.id, i]));
    const currById = new Map(items.map(i => [i.id, i]));
    const ops = [];

    for (const [id, prevItem] of prevById) {
      const curr = currById.get(id);
      if (!curr) continue;
      const patch = {};
      if (curr.name !== prevItem.name) patch.name = prevItem.name;
      if (curr.qty !== prevItem.qty) patch.qty = prevItem.qty;
      if (curr.note !== prevItem.note) patch.note = prevItem.note;
      if (curr.category !== prevItem.category) patch.category = prevItem.category;
      if (curr.isChecked !== prevItem.isChecked) patch.isChecked = prevItem.isChecked;
      if (Object.keys(patch).length) ops.push(() => updateItem(id, patch));
    }

    for (const [id] of currById) {
      if (!prevById.has(id)) ops.push(() => deleteItem(id));
    }

    for (const [id, prevItem] of prevById) {
      if (currById.has(id)) continue;
      const body = {
        listId: prevItem.listId || 'default',
        name: prevItem.name,
        qty: prevItem.qty,
        note: prevItem.note,
        category: prevItem.category
      };
      ops.push(() => addItem(body));
    }

    for (const fn of ops) await fn();
    await refresh();
    showUndone();
  }

  function showUndone() {
    setStatus('Undone');
    setStatusColor('#2e7d32');
    setTimeout(() => setStatus(''), 2000);
  }

  async function deleteChecked() {
    const ids = items.filter(i => i.isChecked).map(i => i.id);
    if (!ids.length) return;
    if (!confirm(`Delete ${ids.length} checked item(s)?`)) return;
    pushHistory();
    await Promise.all(ids.map(id => deleteItem(id)));
    await refresh();
  }

  async function deleteAll() {
    if (!items.length) return;
    if (!confirm('Delete all items?')) return;
    pushHistory();
    await Promise.all(items.map(i => deleteItem(i.id)));
    await refresh();
  }

  const remaining = useMemo(() => items.filter(i => !i.isChecked).length, [items]);
  const hasChecked = useMemo(() => items.some(i => i.isChecked), [items]);

  return (
    <div className="container">
      {status && (
        <div
          style={{
            position: 'fixed',
            top: 10,
            right: 10,
            backgroundColor: statusColor,
            color: '#fff',
            padding: '6px 10px',
            borderRadius: 6,
            fontSize: 13,
            boxShadow: '0 2px 8px rgba(0,0,0,.15)',
            zIndex: 1000
          }}
        >
          {status}
        </div>
      )}

      <header>
        <h1>Shopping List</h1>
        <p>{remaining} item(s) remaining</p>

        <div className="row" style={{ marginLeft: 'auto', maxWidth: 620, alignItems: 'center' }}>
          <label style={{ fontSize: 14 }}>Sort:&nbsp;</label>
          <select value={sort} onChange={e => changeSort(e.target.value)}>
            <option value="category">By category</option>
            <option value="alpha">Alphabetical</option>
            <option value="recent">Most recent</option>
            <option value="">Manual (position)</option>
          </select>

          <div className="actions" style={{ marginLeft: 'auto' }}>
            <button onClick={() => setScanning(true)} aria-label="Scan barcode">📷 Scan</button>
            <button onClick={manualSync} aria-label="Sync now">⟳ Sync</button>
            <button onClick={undoLast} disabled={!history.length} aria-label="Undo last">↶ Undo</button>
            <button onClick={deleteChecked} disabled={!hasChecked} aria-label="Delete checked">🗑︎ Checked</button>
            <button onClick={deleteAll} disabled={!items.length} aria-label="Delete all">🗑︎ All</button>
          </div>
        </div>
      </header>

      <form onSubmit={onAdd} className="card">
        <div className="row">
          <input
            placeholder="Item name"
            value={form.name}
            onChange={e => setForm({ ...form, name: e.target.value })}
            required
          />
        </div>
        <div className="row">
          <input
            placeholder="Qty (optional)"
            value={form.qty}
            onChange={e => setForm({ ...form, qty: e.target.value })}
          />
          <input
            placeholder="Note (optional)"
            value={form.note}
            onChange={e => setForm({ ...form, note: e.target.value })}
          />
        </div>
        <div className="row">
          <select
            value={form.category}
            onChange={e => setForm({ ...form, category: e.target.value })}
            aria-label="Category"
          >
            {CATS.map(c => <option key={c.key} value={c.key}>{c.key}</option>)}
          </select>
          <button
            type="submit"
            style={{
              background: KEY_TO_COLOR[form.category] || '#111',
              color: getContrastColor(KEY_TO_COLOR[form.category] || '#111')
            }}
          >
            Add
          </button>
        </div>
      </form>

      {loading && !items.length && <p>Loading…</p>}
      {error && <p className="error">{error}</p>}

      <ItemList
        items={shownItems}
        onReorder={onReorder}
        onToggle={toggleChecked}
        onEdit={openEdit}
        onDelete={remove}
      />

      {scanning && (
        <BarcodeScanner onDetected={onBarcodeDetected} onCancel={onCancelScan} />
      )}

      {scanForm && (
        <ItemDialog
          title="Confirm item"
          submitLabel="Add"
          draft={scanForm}
          onChange={setScanForm}
          onSubmit={onConfirmScan}
          onCancel={onCancelConfirm}
        />
      )}

      {editing && (
        <ItemDialog
          title="Edit item"
          submitLabel="Save"
          draft={editing.draft}
          onChange={draft => setEditing(prev => ({ ...prev, draft }))}
          onSubmit={onSaveEdit}
          onCancel={() => setEditing(null)}
          message={editing.message}
          busy={editing.busy}
        />
      )}
    </div>
  );
}
