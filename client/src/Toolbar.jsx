import React from 'react';
import CleanupMenu from './CleanupMenu.jsx';
import { SortIcon, ScanIcon, SyncIcon, ChevronIcon } from './icons.jsx';

const SORTS = [
  ['category', 'By category'],
  ['alpha', 'Alphabetical'],
  ['recent', 'Most recent'],
  ['', 'Manual (position)']
];

// One toolbar for every skin. Its colours and corners come from the skin's values.
export default function Toolbar({ sort, onSort, onScan, onSync, checkedCount, totalCount, onCleanup }) {
  return (
    <div className="toolbar" role="group" aria-label="List tools">
      {/* The real menu lies invisibly over the icon and label, so phones open their own picker */}
      <div className="tool sort">
        <SortIcon />
        <span className="tool-label" aria-hidden="true">
          {SORTS.find(([value]) => value === sort)?.[1]}<ChevronIcon />
        </span>
        <select value={sort} onChange={e => onSort(e.target.value)} aria-label="Sort">
          {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <button type="button" className="tool scan" onClick={onScan} aria-label="Scan barcode">
        <span className="scan-disc"><ScanIcon /></span>
        <span className="tool-label">Scan</span>
      </button>
      <button type="button" className="tool" onClick={onSync} aria-label="Sync now">
        <SyncIcon />
        <span className="tool-label">Sync</span>
      </button>
      <CleanupMenu checkedCount={checkedCount} totalCount={totalCount} onChoose={onCleanup} />
    </div>
  );
}
