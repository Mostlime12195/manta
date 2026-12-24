<script setup>
// One dialog (ui.js). A native <dialog>: it keeps the focus inside, closes on
// Escape, and gives the focus back.
import { isVNode, onMounted, provide, ref } from 'vue';
import { X } from '@lucide/vue';

const props = defineProps({ dialog: { type: Object, required: true } });
const d = props.dialog;
const box = ref(null);
const nodes = ref(null);
let result = null;

const isNodes = d.body instanceof Node || Array.isArray(d.body);
const body = isNodes ? null : isVNode(d.body) ? () => d.body : d.body;

function finish(value) {
  result = value ?? null;
  box.value.close();
}
provide('dialog', { finish });

function click(action, event) {
  if (action.submit) return;
  event.preventDefault();
  if (!action.validate || action.validate()) finish(action.value);
}
function submit(event) {
  event.preventDefault();
  const action = d.actions.find((a) => a.submit);
  if (action && (!action.validate || action.validate())) finish(action.value);
}

onMounted(() => {
  if (isNodes) nodes.value.append(...[d.body].flat());
  box.value.showModal();
  d.onOpen?.(box.value, finish);
  if (d.initialFocus) box.value.querySelector(d.initialFocus)?.focus();
});
</script>

<template>
  <dialog ref="box" class="dialog" :class="[{ wide: d.wide }, d.className]" :aria-label="d.title" @close="d.closed(result)" @mousedown.self="finish(null)">
    <form method="dialog" @submit="submit">
      <header class="dialog-header">
        <h2>{{ d.title }}</h2>
        <button type="button" class="icon-btn" aria-label="Close" @click="finish(null)"><X :size="16" /></button>
      </header>
      <div v-if="isNodes" ref="nodes" class="dialog-body" />
      <div v-else class="dialog-body"><component :is="body" v-bind="d.props || {}" /></div>
      <footer v-if="d.actions.length" class="dialog-footer">
        <button
          v-for="a in d.actions" :key="a.label" class="btn" :type="a.submit ? 'submit' : 'button'"
          :class="{ primary: a.primary, danger: a.danger, ghost: a.ghost, left: a.left }" @click="click(a, $event)"
        >{{ a.label }}</button>
      </footer>
    </form>
  </dialog>
</template>
