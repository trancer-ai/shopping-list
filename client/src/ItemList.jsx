import React, { useState } from 'react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { CATS } from './categories.js';

const KEY_TO_COLOR = Object.fromEntries(CATS.map(c => [c.key, c.color]));

// The only place that knows about the drag-and-drop library. Touch drags start
// after a short hold, so taps and scrolling keep working.
export default function ItemList({ items, onReorder, onToggle, onEdit, onDelete }) {
  // While dragging, keep showing the list as it was when the drag began, so
  // live updates can't shift rows under the user's finger.
  const [frozen, setFrozen] = useState(null);
  const shown = frozen ?? items;

  function onDragEnd({ source, destination }) {
    setFrozen(null);
    if (!destination || destination.index === source.index) return;
    const ids = shown.map(i => i.id);
    const [moved] = ids.splice(source.index, 1);
    ids.splice(destination.index, 0, moved);
    onReorder(ids);
  }

  return (
    <DragDropContext onDragStart={() => setFrozen(items)} onDragEnd={onDragEnd}>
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
