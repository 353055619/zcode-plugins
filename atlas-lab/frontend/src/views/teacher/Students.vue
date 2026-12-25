<script setup>
import { ref, computed, onMounted } from 'vue';
import { get } from '../../api.js';
const list = ref([]);
const q = ref('');
const rows = computed(() => list.value.filter((s) => !q.value || s.name.includes(q.value) || (s.className || '').includes(q.value)));
onMounted(async () => { list.value = await get('/api/assess/students'); });
const initials = (n) => (n || '?').slice(-2);
</script>

<template>
  <div class="page">
    <div class="page-head"><div><h1>学生画像</h1><div class="sub">每个学生的项目、误区与凭证；点进去可以回放他的假设与决策证据</div></div><input v-model="q" class="input" style="width:220px" placeholder="按姓名或班级筛选" /></div>
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>学生</th><th>班级</th><th>项目</th><th>仍在的误区</th><th>凭证</th><th></th></tr></thead>
        <tbody>
          <tr v-for="s in rows" :key="s.id" class="click" @click="$router.push(`/teaching/students/${s.id}`)">
            <td><div class="row"><span class="avatar sm">{{ initials(s.name) }}</span><b>{{ s.name }}</b></div></td>
            <td class="muted">{{ s.className }}</td>
            <td><div class="row" style="gap:4px"><template v-if="s.projects.length"><span v-for="p in s.projects" :key="p.id" class="badge gray">{{ p.theme === 'canteen' ? '食堂' : p.theme === 'library' ? '图书馆' : '热水' }} · <DictBadge type="project.status" :code="p.status" plain /></span></template><span v-else class="muted small">暂无</span></div></td>
            <td><span class="badge" :class="s.activeMisconceptions ? 'orange' : 'green'">{{ s.activeMisconceptions ? s.activeMisconceptions + ' 项' : '无' }}</span></td>
            <td class="num">{{ s.credentials }}</td>
            <td class="link small">回放</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>