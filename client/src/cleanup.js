// What each Cleanup choice deletes ('checked' or 'all'), and how it's described.
export function cleanupTargets(kind, items) {
  return kind === 'checked' ? items.filter(i => i.isChecked) : items;
}

const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

export function confirmText(kind, items) {
  const targets = cleanupTargets(kind, items).length;
  const unchecked = items.length - cleanupTargets('checked', items).length;
  if (kind === 'checked') {
    const rest = { 0: 'Nothing else is on the list.', 1: 'The other item stays on the list.' }[unchecked]
      || `The other ${unchecked} items stay on the list.`;
    return { title: `Delete ${count(targets, 'checked item')}?`, detail: `This removes everything already purchased. ${rest}` };
  }
  return {
    title: `Delete ${targets > 1 ? 'all ' : ''}${count(targets, 'shopping item')}?`,
    detail: `This clears the entire shopping list${unchecked ? `, including ${unchecked} not yet checked` : ''}.`
  };
}
