<script setup>
// The open menu (ui.js showMenu).
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { Check } from '@lucide/vue';
import { closeMenu, overlays } from '../ui.js';
import { keyLabel } from '../dom.js';

const props = defineProps({ menu: { type: Object, required: true } });
const el = ref(null);
const place = ref({ left: `${props.menu.x}px`, top: `${props.menu.y}px` });

const buttons = () => [...el.value.querySelectorAll('button:not(:disabled)')];
function move(event) {
  const all = buttons();
  const at = all.indexOf(document.activeElement);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
  if (to !== undefined) {
    event.preventDefault();
    all[(to + all.length) % all.length]?.focus();
  } else if (event.key === 'Escape' || event.key === 'Tab') {
    event.preventDefault();
    event.stopPropagation();
    closeMenu({ refocus: true });
  } else if (event.key.length === 1) {
    const next = [...all.slice(at + 1), ...all.slice(0, at + 1)].find((b) => b.textContent.trim().toLowerCase().startsWith(event.key.toLowerCase()));
    next?.focus();
  }
}
function run(item) {
  closeMenu({ refocus: true });
  item.action?.();
}
function outside(event) {
  if (el.value?.contains(event.target)) return;
  // A click on the button that opened it only closes it.
  if (props.menu.from?.contains(event.target)) { event.preventDefault(); event.stopPropagation(); addEventListener('click', (e) => { e.stopPropagation(); }, { capture: true, once: true }); }
  closeMenu();
}
const close = () => closeMenu();

onMounted(async () => {
  addEventListener('pointerdown', outside, true);
  addEventListener('blur', close);
  addEventListener('resize', close);
  await nextTick();
  const { offsetWidth: w, offsetHeight: height } = el.value;
  const { x, y, top } = props.menu;
  const below = y + height <= innerHeight - 6;
  place.value = { left: `${Math.max(6, Math.min(x, innerWidth - w - 6))}px`, top: `${below ? y : Math.max(6, top - height)}px` };
  buttons()[0]?.focus({ focusVisible: false });
});
onBeforeUnmount(() => {
  removeEventListener('pointerdown', outside, true);
  removeEventListener('blur', close);
  removeEventListener('resize', close);
});
</script>

<template>
  <div ref="el" class="menu" role="menu" :style="place" @keydown="move" @contextmenu.prevent>
    <template v-for="(item, i) in menu.items" :key="i">
      <hr v-if="item === '-'">
      <p v-else-if="item.heading" class="menu-heading">{{ item.heading }}</p>
      <button v-else type="button" role="menuitem" :disabled="item.disabled" :class="{ danger: item.danger }" @click="run(item)" @pointerenter="$event.currentTarget.focus({ focusVisible: false })">
        <span class="menu-icon"><Check v-if="item.checked" :size="14" /><component :is="item.icon" v-else-if="item.icon" :size="14" /></span>
        <span class="menu-label">{{ item.label }}</span>
        <kbd v-if="item.keys">{{ keyLabel(item.keys) }}</kbd>
      </button>
    </template>
  </div>
</template>
