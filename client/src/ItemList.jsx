import React, { useRef, useState } from 'react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { CATS } from './categories.js';

const KEY_TO_COLOR = Object.fromEntries(CATS.map(c => [c.key, c.color]));

// The library picks a row up after 120ms, which is shorter than many taps, and
// then ignores the tap. Releasing within this time without moving still counts.
const TAP_MS = 400;
const TAP_MOVE_PX = 10;

// The only place that knows about the drag-and-drop library. Touch drags start
// after a short hold, so taps and scrolling keep working.
export default function ItemList({ items, onReorder, onToggle, onEdit, onDelete }) {
  // While dragging, keep showing the list as it was when the drag began, so
  // live updates can't shift rows under the user's finger.
  const [frozen, setFrozen] = useState(null);
  const shown = frozen ?? items;

  const lifted = useRef(false);
  const touch = useRef(null);

  function onTouchStart(e) {
    const { clientX: x, clientY: y } = e.touches[0];
    lifted.current = false;
    touch.current = { x, y, time: e.timeStamp };
  }

  function onTouchEnd(e, item) {
    const start = touch.current;
    touch.current = null;
    // If the row wasn't picked up, the browser handles the tap as usual.
    if (!start || !lifted.current || !e.target.closest('label')) return;
    const { clientX, clientY } = e.changedTouches[0];
    const moved = Math.hypot(clientX - start.x, clientY - start.y);
    if (e.timeStamp - start.time < TAP_MS && moved < TAP_MOVE_PX) onToggle(item);
  }

  function onDragEnd({ source, destination }) {
    setFrozen(null);
    if (!destination || destination.index === source.index) return;
    const ids = shown.map(i => i.id);
    const [moved] = ids.splice(source.index, 1);
    ids.splice(destination.index, 0, moved);
    onReorder(ids);
  }

  return (
    <DragDropContext
      onBeforeDragStart={() => { lifted.current = true; }}
      onDragStart={() => setFrozen(items)}
      onDragEnd={onDragEnd}
    >
      <Droppable droppableId="items">
        {(drop) => (
          <ul className="list" ref={drop.innerRef} {...drop.droppableProps}>
            {shown.map((item, index) => (
              <Draggable key={item.id} draggableId={item.id} index={index}>
                {(drag, { isDragging }) => (
                  // The library makes the handle a "button", which can't contain
                  // the row's own buttons, so put the list item role back.
                  <li
                    ref={drag.innerRef}
                    {...drag.draggableProps}
                    {...drag.dragHandleProps}
                    role="listitem"
                    onTouchStart={onTouchStart}
                    onTouchEnd={(e) => onTouchEnd(e, item)}
                    className={[item.isChecked && 'checked', isDragging && 'dragging'].filter(Boolean).join(' ')}
                  >
                    <label>
                      <input
                        type="checkbox"
                        checked={item.isChecked}
                        onChange={() => onToggle(item)}
                      />
                      <span className="cat-badge" style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 22,
                        height: 22,
                        borderRadius: 6,
                        marginRight: 8,
                        fontSize: 12,
                        color: '#fff',
                        background: KEY_TO_COLOR[item.category] || '#999'
                      }} aria-label={item.category}>
                        <span className="cat-icon" aria-hidden="true" />
                      </span>
                      <span className="name">{item.name}</span>
                      {item.qty && <span className="meta"> · {item.qty}</span>}
                      {item.note && <span className="meta"> · {item.note}</span>}
                    </label>

                    <div className="actions">
                      <button onClick={() => onEdit(item)} aria-label="Edit">✎</button>
                      <button onClick={() => onDelete(item.id)} aria-label="Delete">✕</button>
                    </div>
                  </li>
                )}
              </Draggable>
            ))}
            {drop.placeholder}
          </ul>
        )}
      </Droppable>
    </DragDropContext>
  );
}
