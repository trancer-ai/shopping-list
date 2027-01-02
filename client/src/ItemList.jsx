import React, { useRef, useState } from 'react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { CATS } from './categories.js';
import { gestureFor, isFullSwipe, startsAtEdge } from './swipe.js';

const KEY_TO_COLOR = Object.fromEntries(CATS.map(c => [c.key, c.color]));

// The library picks a row up after 120ms, which is shorter than many taps, and
// then ignores the tap. Releasing within this time without moving still counts.
const TAP_MS = 400;
const TAP_MOVE_PX = 10;
const SWIPE_DRIFT_PX = 20; // further up or down than this is a reorder

// The only place that knows about the drag-and-drop library. Touch drags start
// after a short hold, so taps and scrolling keep working.
export default function ItemList({ items, onReorder, onToggle, onEdit, onDelete }) {
  // While dragging, keep showing the list as it was when the drag began, so
  // live updates can't shift rows under the user's finger.
  const [frozen, setFrozen] = useState(null);
  const shown = frozen ?? items;

  const lifted = useRef(false); // the library has picked the row up
  const touch = useRef(null);
  const [swipe, setSwipe] = useState(null); // { id, dx, full } while swiping left

  function onTouchStart(e) {
    lifted.current = false;
    touch.current = null;
    setSwipe(null);
    if (e.touches.length > 1) return;
    const { clientX: x, clientY: y } = e.touches[0];
    touch.current = {
      x, y,
      time: e.timeStamp,
      width: e.currentTarget.offsetWidth,
      gesture: startsAtEdge(x, window.innerWidth) ? 'other' : null
    };
  }

  // A slow start picks the row up first. Pulling it sideways is still a swipe.
  const isLiftedSwipe = (start, dx, dy) => (
    start.gesture !== 'other' && gestureFor(dx, dy) === 'swipe' && Math.abs(dy) < SWIPE_DRIFT_PX
  );

  function onTouchMove(e, item) {
    const start = touch.current;
    if (!start) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (lifted.current) {
      // The library moves the row, so only the label is ours to show.
      setSwipe(isLiftedSwipe(start, dx, dy)
        ? { id: item.id, dx: 0, full: isFullSwipe(dx, start.width), lifted: true }
        : null);
      return;
    }
    start.gesture ??= gestureFor(dx, dy);
    if (start.gesture !== 'swipe') return;
    setSwipe({
      id: item.id,
      dx: Math.max(Math.min(dx, 0), -start.width / 2),
      full: isFullSwipe(dx, start.width)
    });
  }

  function onTouchEnd(e, item) {
    const start = touch.current;
    touch.current = null;
    setSwipe(null);
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;

    if (lifted.current) {
      if (isLiftedSwipe(start, dx, dy) && isFullSwipe(dx, start.width)) onEdit(item);
      else if ( // a quick release without moving is still a tap
        e.timeStamp - start.time < TAP_MS
        && Math.hypot(dx, dy) < TAP_MOVE_PX
        && e.target.closest('label')
      ) onToggle(item);
      return;
    }
    if (start.gesture !== 'swipe') return; // the browser handles taps and scrolling
    if (e.cancelable) e.preventDefault(); // don't also click what's under the finger
    if (isFullSwipe(dx, start.width)) onEdit(item);
  }

  function onTouchCancel() {
    touch.current = null;
    setSwipe(null);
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
                    onTouchMove={(e) => onTouchMove(e, item)}
                    onTouchEnd={(e) => onTouchEnd(e, item)}
                    onTouchCancel={onTouchCancel}
                    className={[item.isChecked && 'checked', isDragging && 'dragging'].filter(Boolean).join(' ')}
                  >
                    {swipe?.id === item.id && (
                      <span
                        className={['swipe-hint', swipe.full && 'full', swipe.lifted && 'lifted'].filter(Boolean).join(' ')}
                        aria-hidden="true"
                      >
                        ✎ Edit
                      </span>
                    )}
                    <div
                      className="row-content"
                      style={swipe?.id === item.id ? { transform: `translateX(${swipe.dx}px)`, transition: 'none' } : undefined}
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
