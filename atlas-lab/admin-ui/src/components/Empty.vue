<script setup>
defineProps({ icon: { type: String, default: 'box' }, title: String, text: String });
</script>

<template>
  <div class="empty">
    <div class="ring"><Icon :name="icon" :size="22" /></div>
    <h3>{{ title }}</h3>
    <p v-if="text">{{ text }}</p>
    <div class="row mt-8" style="justify-content:center"><slot /></div>
  </div>
</template>
