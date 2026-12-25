<script setup>
// 教学总览：班级规模、项目阶段分布、待办、共性误区。
import { ref, computed, onMounted, watch } from 'vue';
import { get } from '../../api.js';
import { relTime } from '../../format.js';

const d = ref(null);
const cls = ref('');
const tiles = computed(() => d.value ? [
  { label: '学生', value: d.value.students, foot: '参与工坊的演示学生', icon: 'users' },
  { label: '进行中的项目', value: Object.entries(d.value.projectsByStatus).filter(([k]) => k !== 'credentialed').reduce((n, [, v]) => n + v, 0), foot: `累计 ${d.value.activeProjects} 个项目`, icon: 'folder' },
  { label: '待评审作品', value: d.value.pendingReviews, foot: '学生已提交、等你给结论', icon: 'file', tone: d.value.pendingReviews ? 'warn' : '' },
  { label: '待签发凭证', value: d.value.awaitingSign, foot: '答辩已评分、等你复核', icon: 'award', tone: d.value.awaitingSign ? 'warn' : '' },
  { label: '进行中的干预', value: d.value.openInterventions, foot: `已签发凭证 ${d.value.credentials} 张`, icon: 'activity' },
] : []);
const statusRows = computed(() => Object.entries(d.value?.projectsByStatus || {}).sort((a, b) => b[1] - a[1]));
const maxStatus = computed(() => Math.max(1, ...statusRows.value.map((r) => r[1])));
async function load() { d.value = await get(`/api/assess/overview${cls.value ? '?className=' + encodeURIComponent(cls.value) : ''}`); }
watch(cls, load);
onMounted(load);
</script>

<template>
  <div class="page" v-if="d">
    <div class="page-head">
      <div><h1>教学总览</h1><div class="sub">学生的真实业务状态：领取、诊断、提交、答辩都从这里一眼看到</div></div>
      <select v-model="cls" class="select" style="width:150px"><option value="">全部班级</option><option v-for="c in d.classes" :key="c" :value="c">{{ c }}</option></select>
    </div>
    <div class="grid grid-5 mb-16"><Kpi v-for="t in tiles" :key="t.label" v-bind="t" /></div>

    <div class="grid cols-2-1">
      <div class="col">
        <div class="card">
          <div class="card-head"><h3>项目阶段分布</h3><RouterLink to="/teaching/students" class="link small">学生画像</RouterLink></div>
          <div class="card-body">
            <div v-if="!statusRows.length" class="muted small">还没有项目。</div>
            <div v-for="[s, n] in statusRows" :key="s" class="st-row">
              <DictBadge type="project.status" :code="s" /><div class="progress grow"><div :style="{ width: (n / maxStatus * 100) + '%' }"></div></div><b class="num" style="width:28px;text-align:right">{{ n }}</b>
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>最近活动的项目</h3></div>
          <div class="table-wrap" style="border:none">
            <table class="table">
              <thead><tr><th>学生</th><th>班级</th><th>挑战</th><th>阶段</th><th>更新</th></tr></thead>
              <tbody><tr v-for="p in d.recentProjects" :key="p.id" class="click" @click="$router.push(`/teaching/students/${p.studentId}`)"><td><b>{{ p.studentName }}</b></td><td class="muted">{{ p.className }}</td><td>{{ p.challengeTitle }}</td><td><DictBadge type="project.status" :code="p.status" /></td><td class="muted small">{{ relTime(p.updatedAt) }}</td></tr></tbody>
            </table>
          </div>
        </div>
      </div>
      <div class="col">
        <div class="card">
          <div class="card-head"><h3>班级共性误区</h3><RouterLink to="/teaching/insights" class="link small">查看与干预</RouterLink></div>
          <div class="card-body stack">
            <div v-for="m in d.misconceptions.filter((x) => x.activeCount || x.resolvedCount)" :key="m.code" class="mis">
              <div class="row-between"><b><DictBadge type="misconception" :code="m.code" /></b><span><b class="small">{{ m.activeCount }}</b> <span class="muted small">人仍在</span><span v-if="m.resolvedCount" class="muted small"> · {{ m.resolvedCount }} 人已消除</span></span></div>
              <div class="tag-row mt-8"><span v-for="s in m.students.slice(0, 6)" :key="s.studentId" class="chip">{{ s.studentName }} · {{ s.hitCount }} 次</span></div>
            </div>
            <div v-if="!d.misconceptions.some((x) => x.activeCount || x.resolvedCount)" class="muted small">还没有从学生的判断里识别到误区。学生开始委托和裁决后会出现在这里。</div>
          </div>
        </div>
        <div class="card card-pad small muted">
          <div class="card-title mb-8" style="color:var(--text-2)">怎么读这页</div>
          误区是从学生的关键判断里自动识别的：没附证据就采纳、采纳策略师却没查突发周、假设没有数字、没跑过的情境就定方案、没依据就驳回反例。看到集中出现的误区，到「学情与误区」发起一道针对性微任务。
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.st-row { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
.mis { padding: 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface-2); }
</style>
