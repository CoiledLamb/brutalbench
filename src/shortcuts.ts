/**
 * Returns true when a keyboard event originates from an editable input/textarea/select
 * or contenteditable surface so studio hotkeys never hijack user typing.
 */
const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

export function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT') {
    return !NON_TEXT_INPUT_TYPES.has(((target as HTMLInputElement).type || 'text').toLowerCase());
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * True when the focused (non-text) control already uses this key itself: arrows/Home/End
 * on sliders and radios, Space/Enter on buttons, checkboxes and links. Studio hotkeys
 * yield to those, but every other key still works while a slider or checkbox is focused.
 */
export function isKeyOwnedByFocusedControl(ev: KeyboardEvent): boolean {
  const target = ev.target;
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  const activates = ev.key === ' ' || ev.key === 'Enter' || ev.code === 'Space';
  if (target.tagName === 'INPUT') {
    const type = ((target as HTMLInputElement).type || 'text').toLowerCase();
    if ((type === 'range' || type === 'radio') && SLIDER_KEYS.has(ev.key)) return true;
    return activates;
  }
  if (target.tagName === 'BUTTON' || target.tagName === 'A' || target.getAttribute('role') === 'button') {
    return activates;
  }
  return false;
}

export function bindStudioShortcuts(
  handler: (ev: KeyboardEvent) => void,
  opts?: { allowModified?: boolean }
): () => void {
  const listener = (ev: KeyboardEvent) => {
    if (isEditableTarget(ev.target) || isKeyOwnedByFocusedControl(ev)) return;
    if (!opts?.allowModified && (ev.ctrlKey || ev.metaKey || ev.altKey)) return;
    handler(ev);
  };
  window.addEventListener('keydown', listener);
  return () => window.removeEventListener('keydown', listener);
}
