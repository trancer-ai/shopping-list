# Edit items on the list: design

## Why

Items get added quickly and tidied up later: moving one from General Food to
Cold Things, adding a quantity or note, fixing spelling. Today that means
deleting the item and adding it again.

## Goals

- Edit name, quantity, note and category of any item, ticked or not.
- Never silently lose an edit that was typed in.

## Non-goals

- Changing how ticking works: tapping an item's text still ticks it.
- Updating what the app remembers for a scanned barcode. Editing a list item
  changes that item only.
- Any server or database change. `PATCH /api/items/:id` already supports this.

## Approaches

- **A. Edit popup (chosen).** A ✎ button on each row opens a pre-filled form.
  All fields in one place, one Save, one Undo; costs a few more taps for a
  category-only change.
- **B. Edit directly on the row.** Faster for a single change, but conflicts
  with tap-to-tick, gives small tap targets, and has nothing to tap when a
  quantity or note is empty.

A was chosen because adding a missing quantity or note is a common case.

## Behaviour

- ✎ sits between ↓ and ✕ on each row, labelled "Edit" for screen readers.
- The popup matches the barcode "Confirm item" popup, titled "Edit item", with
  Save and Cancel. Both use one shared form component.
- Save sends only the fields that changed. If nothing changed, it just closes.
- A blank name cannot be saved.
- One Undo reverses the whole edit.
- Editing works offline, like other changes.

## Protecting edits

**Someone else changed the item while the popup was open.** The save is checked
against the version of the item shown when the popup opened. On a conflict, the
popup stays open with the typed text intact and says the item was changed on
another device. Saving again applies the edit to the latest version; Cancel
keeps the other person's change. Fields the user did not touch are not
overwritten.

**Someone else deleted the item.** The popup says so and the edit is not queued.

**Several offline changes to one item.** Today they all carry the same version
number, so only the first is accepted. During replay, after each change is
accepted, later queued changes to that item use the new version number.

**An offline change meets someone else's change on reconnect.** No popup is open
by then, so the queued change is retried once against the latest version. It
contains only changed fields, so the later save wins for those fields alone.
This also applies to queued ticks and reordering, which share the same queue.

**An offline change to an item that has since been deleted.** It is dropped.
Today it would be retried forever and leave the app at "Sync Pending".

**A change queued while replay is running.** It is kept. Today, finishing a
replay overwrites the queue and can discard it.

## Testing

- Automated tests for the queue: two offline edits to one item, a conflict on
  reconnect, a deleted item, and a change queued during replay.
- Browser check at phone width: edit each field, cancel, undo, edit offline
  then reconnect, and a conflict between two tabs. Confirm the extra button
  does not crowd the row.

## Left to the builder

Component and file names, exact message wording, and how client tests are run
(the client has no tests today).
