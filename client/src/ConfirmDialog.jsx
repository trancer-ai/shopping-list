import React, { useEffect, useRef } from 'react';

// Asks before deleting. Starts on Cancel, and Escape or tapping outside cancels.
export default function ConfirmDialog({ title, detail, onConfirm, onCancel }) {
  const box = useRef(null);

  useEffect(() => {
    const before = document.activeElement;
    box.current.querySelector('button').focus();
    return () => before?.focus?.();
  }, []);

  function onKeyDown(e) {
    if (e.key === 'Escape') onCancel();
    if (e.key !== 'Tab') return;
    // Keep Tab inside the dialog
    e.preventDefault();
    const [cancel, confirm] = box.current.querySelectorAll('button');
    (document.activeElement === cancel ? confirm : cancel).focus();
  }

  return (
    <div className="overlay" onKeyDown={onKeyDown} onClick={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <div
        className="card dialog confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-detail"
        tabIndex={-1}
        ref={box}
      >
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-detail">{detail}</p>
        <div className="confirm-buttons">
          <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="delete" onClick={onConfirm}>Delete</button>
        </div>
      </div>
    </div>
  );
}
