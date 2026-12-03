/**
 * Returns true when a keyboard event originates from an editable input/textarea/select
 * or contenteditable surface so studio hotkeys never hijack user typing.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export function bindStudioShortcuts(
  handler: (ev: KeyboardEvent) => void,
  opts?: { allowModified?: boolean }
): () => void {
  const listener = (ev: KeyboardEvent) => {
    if (isEditableTarget(ev.target)) return;
    if (!opts?.allowModified && (ev.ctrlKey || ev.metaKey || ev.altKey)) return;
    handler(ev);
  };
  window.addEventListener('keydown', listener);
  return () => window.removeEventListener('keydown', listener);
}
