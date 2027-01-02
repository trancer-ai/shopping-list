import React from 'react';
import CleanupMenu from './CleanupMenu.jsx';
import { SortIcon, ScanIcon, SyncIcon, UndoIcon, ChevronIcon } from './icons.jsx';

// One toolbar for every skin. Its colours and corners come from the skin's values.
export default function Toolbar({ sort, onSort, onScan, onSync, onUndo, canUndo, checkedCount, totalCount, onCleanup }) {
  return (
    <div className="toolbar" role="group" aria-label="List tools">
      <div className="toolbar-row">
        <div className="sort">
          <SortIcon />
          <select value={sort} onChange={e => onSort(e.target.value)} aria-label="Sort">
            <option value="category">By category</option>
            <option value="alpha">Alphabetical</option>
            <option value="recent">Most recent</option>
            <option value="">Manual (position)</option>
          </select>
          <ChevronIcon />
        </div>
        <button type="button" onClick={onScan} aria-label="Scan barcode"><ScanIcon />Scan</button>
        <button type="button" onClick={onSync} aria-label="Sync now"><SyncIcon />Sync</button>
      </div>
      <div className="toolbar-row">
        <button type="button" className="quiet" onClick={onUndo} disabled={!canUndo} aria-label="Undo last"><UndoIcon />Undo</button>
        <CleanupMenu checkedCount={checkedCount} totalCount={totalCount} onChoose={onCleanup} />
      </div>
    </div>
  );
}
