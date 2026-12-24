<script setup>
defineProps({ state: { type: Object, required: true }, label: String, placeholder: String, hint: String });
</script>

<template>
  <label class="field">
    <span class="field-label">{{ label }}</span>
    <input v-model="state.value" class="input" :placeholder="placeholder" spellcheck="false" autocomplete="off" :aria-invalid="!!state.error" @input="state.error = ''">
    <span v-if="state.error" class="field-error" role="alert">{{ state.error }}</span>
    <span v-else-if="hint" class="field-hint">{{ hint }}</span>
  </label>
</template>
