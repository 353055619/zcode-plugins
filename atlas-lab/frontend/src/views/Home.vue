<script setup>
// 首页按身份分流：学生进今日任务，教师进教学总览。
import { onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { isStudent } from '../store.js';
const router = useRouter();
onMounted(() => router.replace(isStudent.value ? '/today' : '/teaching'));
</script>
<template><div class="page"><div class="skeleton" style="height: 120px"></div></div></template>
