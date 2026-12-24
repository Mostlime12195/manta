// Dialogs, menus and messages. Any module can open one; OverlayHost.vue shows them.
import { h as vh, reactive, shallowReactive } from 'vue';
import PromptField from './components/PromptField.vue';

export const overlays = shallowReactive({ dialogs: [], menu: null, toasts: [], palette: null });
let nextId = 0;

/**
 * Opens a dialog. Resolves with the value of the button that was clicked, or
 * null if it was dismissed.
 *
 * body: a Vue component or VNode, or DOM nodes. A component can
 * inject('dialog') for {finish(value)}.
 * actions: [{label, value, primary, danger, ghost, left, submit, validate()}]
 * onOpen(element, finish) runs once it's open.
 */
export function openDialog({ title, body, props = null, actions = [], className = '', wide = false, onOpen, initialFocus }) {
  return new Promise((resolve) => {
    const entry = {
      id: ++nextId, title, body, props, actions, className, wide, onOpen, initialFocus,
      closed(result) {
        overlays.dialogs = overlays.dialogs.filter((d) => d !== entry);
        resolve(result);
      },
    };
    overlays.dialogs = [...overlays.dialogs, entry];
  });
}

export async function confirmDialog({ title, message, okLabel = 'OK', danger = false }) {
  return await openDialog({
    title,
    body: vh('p', { class: 'dialog-text' }, message),
    actions: [{ label: 'Cancel', value: null, ghost: true }, { label: okLabel, value: 'ok', primary: !danger, danger, submit: true }],
    initialFocus: 'button[type=submit]',
  }) === 'ok';
}

/** Asks for a line of text. validate(text) returns what's wrong with it, or ''. */
export async function promptDialog({ title, label, value = '', okLabel = 'OK', placeholder = '', hint = '', selectBase = false, validate = (v) => (v ? '' : 'Type a name.') }) {
  const state = reactive({ value, error: '' });
  const check = () => {
    state.error = validate(state.value.trim()) || '';
    return !state.error;
  };
  const result = await openDialog({
    title,
    body: vh(PromptField, { state, label, placeholder, hint }),
    actions: [{ label: 'Cancel', value: null, ghost: true }, { label: okLabel, value: 'ok', primary: true, submit: true, validate: check }],
    onOpen: (el) => {
      const input = el.querySelector('input');
      input.focus();
      const slash = value.lastIndexOf('/') + 1;
      const dot = value.lastIndexOf('.');
      if (selectBase) input.setSelectionRange(slash, dot > slash ? dot : value.length);
      else input.select();
    },
  });
  return result === 'ok' ? state.value.trim() : null;
}

/**
 * Opens a menu at {x, y} or under an element.
 * items: [{label, icon, keys, action, danger, disabled, checked} | '-' | {heading}]
 */
export function showMenu(anchor, items) {
  const at = anchor instanceof Element ? anchor.getBoundingClientRect() : null;
  overlays.menu = {
    id: ++nextId,
    items: items.filter(Boolean),
    x: at ? at.left : anchor.x,
    y: at ? at.bottom + 4 : anchor.y,
    top: at ? at.top - 4 : anchor.y,
    from: anchor instanceof Element ? anchor : null,
    focus: document.activeElement,
  };
}
export function closeMenu({ refocus = false } = {}) {
  const menu = overlays.menu;
  overlays.menu = null;
  if (refocus) menu?.focus?.focus?.();
}

/** A message in the corner. action: {label, run}. */
export function toast(message, { type = 'info', timeout = 4000, action = null } = {}) {
  const t = { id: ++nextId, message, type, action };
  overlays.toasts = [...overlays.toasts.slice(-3), t];
  if (timeout) setTimeout(() => dismissToast(t), action ? Math.max(timeout, 8000) : timeout);
  return t;
}
export function dismissToast(t) { overlays.toasts = overlays.toasts.filter((x) => x !== t); }
