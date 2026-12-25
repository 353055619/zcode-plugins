<script setup>
defineProps({ open: Boolean, title: String, wide: Boolean });
const emit = defineEmits(['close']);
</script>

<template>
  <div v-if="open" class="modal-mask" @click.self="emit('close')">
    <div class="modal" :class="{ wide }" role="dialog" aria-modal="true" :aria-label="title">
      <div class="modal-head"><h3>{{ title }}</h3><button class="btn btn-ghost btn-sm" @click="emit('close')" aria-label="关闭"><Icon name="x" :size="16" /></button></div>
      <div class="modal-body"><slot /></div>
      <div v-if="$slots.foot" class="modal-foot"><slot name="foot" /></div>
    </div>
  </div>
</template>
