/* Keyed DOM reconciliation for polled lists: rows keep their node (focus, hover, scroll) while data changes; only order/membership moves. */

/**
 * parent's element children are the keyed nodes (dataset.key). create(item) builds a node, update(node, item) fills it.
 * Focus that sat inside the list is put back if a move made the browser drop it.
 */
export function reconcile(parent, items, { key, create, update }) {
  const active = document.activeElement;
  const focused = active && active !== document.body && parent.contains(active) ? active : null;
  const existing = new Map();
  for (const child of parent.children) existing.set(child.dataset.key, child);

  const used = new Set();
  let cursor = parent.firstElementChild;
  for (const item of items) {
    const k = String(key(item));
    let node = existing.get(k);
    if (!node) {
      node = create(item);
      node.dataset.key = k;
    }
    update(node, item);
    used.add(node);
    if (node === cursor) cursor = cursor.nextElementSibling;
    else parent.insertBefore(node, cursor);
  }
  for (const node of [...parent.children]) if (!used.has(node)) node.remove();

  if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
}

export const q = (node, name) => node.querySelector(`[data-f="${name}"]`);

/** Sets text only when it changed (keeps selection and avoids needless layout work in polled views). */
export function setText(node, text) {
  if (node && node.textContent !== text) node.textContent = text;
}
