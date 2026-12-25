<script setup>
// 独立答辩页：从今日任务进入时使用，复用答辩面板。
import { ref, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { get } from '../../api.js';
import DefensePanel from './DefensePanel.vue';

const route = useRoute();
const defense = ref(null);
const project = ref(null);
onMounted(async () => {
  defense.value = await get(`/api/assess/defenses/${route.params.id}`);
  project.value = await get(`/api/learn/projects/${defense.value.projectId}`);
});
</script>

<template>
  <div class="page" v-if="defense && project">
    <div class="page-head"><div><h1>新情境答辩</h1><div class="sub">{{ project.challenge.title }} · {{ defense.scenarioTitle }}</div></div><RouterLink :to="`/projects/${project.id}`" class="btn">回到项目</RouterLink></div>
    <DefensePanel :project="project" :defense="defense" @changed="(d) => (defense = d)" />
  </div>
</template>
