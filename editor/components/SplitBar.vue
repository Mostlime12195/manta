<script setup>
const props = defineProps({ direction: { type: String, required: true }, label: String });
const emit = defineEmits(['move']);

function down(e) {
  e.preventDefault();
  const bar = e.currentTarget;
  bar.setPointerCapture(e.pointerId);
  document.body.classList.add('resizing', props.direction);
  const move = (m) => emit('move', props.direction === 'x' ? m.clientX : m.clientY);
  const up = () => {
    bar.removeEventListener('pointermove', move);
    document.body.classList.remove('resizing', props.direction);
  };
  bar.addEventListener('pointermove', move);
  bar.addEventListener('lostpointercapture', up, { once: true });
}
function key(e) {
  const step = { ArrowLeft: -20, ArrowRight: 20, ArrowUp: -20, ArrowDown: 20 }[e.key];
  if (!step || (props.direction === 'x') !== /Left|Right/.test(e.key)) return;
  e.preventDefault();
  const box = e.currentTarget.getBoundingClientRect();
  emit('move', (props.direction === 'x' ? box.left : box.top) + step);
}
</script>

<template>
  <div class="split" :class="direction" role="separator" tabindex="0" :aria-label="label" :aria-orientation="direction === 'x' ? 'vertical' : 'horizontal'" @pointerdown="down" @keydown="key" />
</template>
