import React from 'react';
import { CATS } from './categories.js';

export default function ItemDialog({ title, submitLabel, draft, onChange, onSubmit, onCancel, message, busy }) {
  const set = (field) => (e) => onChange({ ...draft, [field]: e.target.value });

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,.5)',
        zIndex: 2000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}
    >
      <form
        onSubmit={onSubmit}
        className="card"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ background: '#fff', maxWidth: 360, width: '90%' }}
      >
        <h2>{title}</h2>
        <div className="row">
          <input placeholder="Item name" value={draft.name} onChange={set('name')} readOnly={busy} required />
        </div>
        <div className="row">
          <input placeholder="Qty (optional)" value={draft.qty} onChange={set('qty')} readOnly={busy} />
          <input placeholder="Note (optional)" value={draft.note} onChange={set('note')} readOnly={busy} />
        </div>
        {message && <p className="error" role="alert">{message}</p>}
        <div className="row">
          <select value={draft.category} onChange={set('category')} disabled={busy} aria-label="Category">
            {CATS.map(c => <option key={c.key} value={c.key}>{c.key}</option>)}
          </select>
          <button type="submit" disabled={busy}>{submitLabel}</button>
          <button type="button" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
