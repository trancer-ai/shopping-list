// client/src/itemDraft.js
// The editable part of an item, as held by the edit form.
const FIELDS = ['name', 'qty', 'note', 'category'];

const pick = (valueOf) => Object.fromEntries(FIELDS.map((f) => [f, valueOf(f)]));

export function toDraft(item) {
  return pick((f) => item[f]);
}

export function changedFields(original, draft) {
  const next = { ...draft, name: draft.name.trim() };
  return Object.fromEntries(
    FIELDS.filter((f) => next[f] !== original[f]).map((f) => [f, next[f]])
  );
}

// Move a draft onto a newer version of the item: keep what the user changed,
// take the newer value for everything else.
export function rebaseDraft(original, draft, current) {
  const changed = changedFields(original, draft);
  return pick((f) => (f in changed ? draft[f] : current[f]));
}

// Ticking or moving an item also gives it a new version, but leaves these alone.
export function sameFields(a, b) {
  return FIELDS.every((f) => a[f] === b[f]);
}
