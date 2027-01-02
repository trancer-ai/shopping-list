import React, { useEffect, useRef, useState } from 'react';
import { TrashIcon } from './icons.jsx';

// Choosing an entry only asks for confirmation (onChoose); nothing is deleted here.
export default function CleanupMenu({ checkedCount, totalCount, onChoose }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);
  const menu = useRef(null);

  const entries = [
    {
      kind: 'checked',
      title: 'Delete checked items',
      detail: checkedCount ? 'Remove everything already purchased.' : 'No items are checked yet.',
      count: checkedCount
    },
    { kind: 'all', title: 'Delete all items', detail: 'Clear the entire shopping list.', count: totalCount }
  ];

  function close() {
    setOpen(false);
    button.current.focus();
  }

  useEffect(() => {
    if (!open) return;
    menu.current.scrollIntoView({ block: 'nearest' });
    menu.current.querySelector('[role="menuitem"]').focus({ preventScroll: true });
    const onPointerDown = (e) => { if (!root.current.contains(e.target)) setOpen(false); };
    const onKeyDown = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function onMenuKeyDown(e) {
    if (e.key === 'Tab') return setOpen(false);
    const all = [...menu.current.querySelectorAll('[role="menuitem"]')];
    const at = all.indexOf(document.activeElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    all.at(next % all.length).focus();
  }

  function choose(entry) {
    if (!entry.count) return;
    close(); // so focus returns to the button after the confirmation
    onChoose(entry.kind);
  }

  return (
    <div className="cleanup" ref={root}>
      <button
        type="button"
        className="tool quiet"
        ref={button}
        disabled={!totalCount && !open}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <TrashIcon />
        <span className="tool-label">Cleanup</span>
      </button>
      {open && (
        <div className="cleanup-menu" role="menu" aria-label="Cleanup" ref={menu} onKeyDown={onMenuKeyDown}>
          {entries.map(entry => (
            <button
              key={entry.kind}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={!entry.count}
              onClick={() => choose(entry)}
            >
              <span className="cleanup-title">{entry.title}</span>
              <span className="cleanup-count">{entry.count}</span>
              <span className="cleanup-detail">{entry.detail}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
