# Drag to reorder: design

## Why

The ↑ ↓ buttons take up space on every row and are rarely used. They only work
in Manual sort, and the app returns to "By category" each time it opens.

## Goals

- Reorder by dragging: hold, then drag on a phone; click and drag with a mouse.
- Free up row space by removing ↑ and ↓.
- Manual order stays put: after reopening, without signal, and on other devices.

## Non-goals

- Server or database changes. `position` and its update route already exist.
- A separate order per person or device.
- Reordering the categories themselves.
- Swipe to edit. It may follow as its own change.

## Approaches

- **A. hello-pangea/dnd (chosen).** Made for lists. Hold-to-drag, taps,
  scrolling and ignoring buttons inside a row are built in. Trade-offs: few
  settings, and no release since February 2025.
- **B. dnd-kit.** More popular and flexible, but the phone behaviour would be
  ours to set up. Its current version is also no longer updated.
- **C. Write our own.** No dependency, but every phone quirk becomes ours.

Dragging stays in one component so the library can be replaced.

## Behaviour

```
☐ 🟨 Yogurt · 2 · Greek            ✎ ✕
```

- The whole row can be dragged, whether or not it is ticked. Tapping its text
  still ticks it, and ✎ and ✕ work as before.
- On a phone, a normal swipe still scrolls. Holding does not select text.
- The lifted row is raised, other rows move aside, and the page scrolls near its
  top and bottom edges. Keyboard reordering is supported.
- Dropping a row where it started changes nothing.
- The row stays where it was dropped while the order saves, without a flicker.

**Dragging in another sort.** Sort changes to Manual. The order on screen, with
the moved item in its new place, becomes the manual order and replaces any
earlier one.

**New items.** In Manual, they go to the bottom.

**Remembering the sort.** Each device remembers its last sort choice. A device
with none saved starts on "By category".

**Undo.** One Undo restores both the earlier order and the earlier sort choice.

## Keeping the order reliable

- **One shared order.** Every device set to Manual shows the same order.
- **Without signal.** The list uses the chosen sort. Today it always shows the
  most recently changed items first. An order changed offline syncs on reconnect.
- **Live updates.** Items move to their sorted place as changes arrive. Today
  they stay put until a refresh. Updates that arrive mid-drag are applied after
  the drop.
- **Item changed elsewhere during a reorder.** The new position is reapplied
  on top of that change, so the order is not half saved.
- **Two people reordering at once.** The later change wins for each item, so the
  result can be a mix of both. Dragging again corrects it.
- Only items whose position changed are sent.
- **Edit popup open during a reorder.** Moving an item counts as a change to it, so
  the popup would wrongly say it was "changed on another device". That message
  appears only if the name, quantity, note or category changed.

**Known limitation.** "Most recent" sorts by last change, and moving counts as a
change, so a reorder also affects that view. The arrows already did this.

## Testing

1. **First, a throwaway page to try on a real phone.** It has sample items and no
   saving, is served from the Mac over home Wi-Fi, and touches no real data. If
   the hold or drag feels wrong, revisit the library before building the rest.
   **Done 2027-01-02: tried on a real phone and approved.**
2. **Automated tests:** sorting matches the server for every sort, which positions
   are sent, and reapplying a position after a conflict.
3. **Browser checks at phone and desktop widths:** hold and drag, tap, scroll,
   drag from category view, Undo, reopening, offline reorder, and a second device.

## Left to the builder

Component and file names, and the exact look of a lifted row. Record the change
in the app's download size.
