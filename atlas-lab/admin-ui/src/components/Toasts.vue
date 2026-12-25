<script setup>
// 轻提示：绿色成功、红色失败。
import { toasts, dismiss } from '../api.js';
</script>

<template>
  <div class="toasts">
    <div v-for="t in toasts" :key="t.id" class="toast" :class="t.kind">
      <Icon :name="t.kind === 'error' ? 'alert' : 'check'" :size="15" />
      <span>{{ t.text }}</span>
      <span class="x" @click="dismiss(t.id)">关闭</span>
    </div>
  </div>
</template>
