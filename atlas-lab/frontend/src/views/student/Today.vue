<script setup>
import { ref, computed, onMounted } from 'vue';
import { get, post } from '../../api.js';
import { user, dictItems } from '../../store.js';
import { relTime, fmtTime } from '../../format.js';
import { usePolling } from '../../composables/poll.js';
import { taskRoute, stageIndex, STAGES, SOURCE_LABEL, AGENT_NAMES, AGENT_DESC } from './helpers.js';

const tasks = ref([]);
const projects = ref([]);
const policy = ref(null);
const decisions = ref([]);
const loading = ref(true);
const active = computed(() => projects.value.find((p) => p.status !== 'credentialed'));
const todo = computed(() => tasks.value.filter((t) => t.status === 'todo'));
const done = computed(() => tasks.value.filter((t) => t.status === 'done'));
const stages = ['领取', '诊断', '进行中', '提交', '评审', '答辩', '凭证'];
const todayText = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });

async function load() {
  loading.value = true;
  try {
    [tasks.value, projects.value] = await Promise.all([get('/api/learn/tasks/mine'), get('/api/learn/projects/mine')]);
    if (active.value) {
      const [tl, pol] = await Promise.all([get(`/api/learn/projects/${active.value.id}/timeline`), get(`/api/assess/ai-policies/${active.value.challengeId}`)]);
      decisions.value = tl.filter((e) => ['hypothesis', 'agent_verdict', 'plan_created'].includes(e.type)).slice(-4).reverse();
      policy.value = pol;
    }
  } finally { loading.value = false; }
}
async function markDone(t) {
  await post(`/api/learn/tasks/${t.id}/done`);
  await load();
}
onMounted(load);
usePolling(load); // 教师的退回意见、新下发的微任务自动出现
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>{{ user?.name }}，今天从哪里开始？</h1><div class="sub">{{ todayText }} · 待办 {{ todo.length }} 项</div></div>
      <RouterLink v-if="active" :to="`/projects/${active.id}`" class="btn btn-primary"><Icon name="play" :size="15" />进入项目工作台</RouterLink>
    </div>

    <div v-if="loading" class="grid cols-2-1"><div class="skeleton" style="height:180px"></div><div class="skeleton" style="height:180px"></div></div>

    <div v-else class="grid cols-2-1">
      <div class="col">
        <div v-if="active" class="card accent">
          <div class="card-body">
            <div class="row-between mb-12">
              <div class="tag-row"><DictBadge type="challenge.theme" :code="active.theme" /><DictBadge type="challenge.level" :code="active.difficulty" /><DictBadge type="project.status" :code="active.status" /></div>
              <span class="muted small">最近更新 {{ relTime(active.updatedAt) }}</span>
            </div>
            <h2 class="mb-8">{{ active.challengeTitle }}</h2>
            <div class="stepper">
              <template v-for="(s, i) in stages" :key="s">
                <div class="step" :class="{ done: i < stageIndex(active.status), on: i === stageIndex(active.status) }"><span class="n"><Icon v-if="i < stageIndex(active.status)" name="check" :size="12" /><template v-else>{{ i + 1 }}</template></span>{{ s }}</div>
                <span v-if="i < stages.length - 1" class="step-line"></span>
              </template>
            </div>
          </div>
        </div>
        <div v-else class="card">
          <Empty icon="compass" title="手头没有进行中的挑战" text="上一段经历已经归档。挑一个新的校园难题，换一种判断方式再试一次。">
            <RouterLink to="/challenges" class="btn btn-primary">去挑战大厅</RouterLink>
          </Empty>
        </div>

        <div class="card">
          <div class="card-head"><h3>待办</h3><span class="muted small">{{ todo.length }} 项</span></div>
          <div v-if="!todo.length" class="card-body muted center">没有待办。可以回到项目里继续打磨方案。</div>
          <div v-else class="task-list">
            <div v-for="t in todo" :key="t.id" class="task">
              <div class="task-main">
                <div class="row"><DictBadge type="task.kind" :code="t.kind" /><b>{{ t.title }}</b><span v-if="t.source !== 'system'" class="badge accent">{{ SOURCE_LABEL[t.source] || t.source }}</span></div>
                <div class="muted small mt-8">{{ t.detail }}</div>
                <div class="muted small">{{ t.projectStatus ? dictItems('project.status').find((i) => i.code === t.projectStatus)?.label + ' · ' : '' }}{{ t.challengeTitle }} · {{ relTime(t.createdAt) }}</div>
              </div>
              <RouterLink v-if="taskRoute(t)" :to="taskRoute(t)" class="btn btn-sm"><Icon name="arrow-right" :size="14" />去完成</RouterLink>
              <button v-else class="btn btn-sm" @click="markDone(t)">标记完成</button>
            </div>
          </div>
        </div>

        <div class="card" v-if="done.length">
          <div class="card-head"><h3>已完成</h3><span class="muted small">{{ done.length }} 项</span></div>
          <div class="task-list">
            <div v-for="t in done.slice(0, 6)" :key="t.id" class="task done">
              <div class="task-main"><div class="row"><Icon name="check" :size="15" style="color:var(--ok)" /><span class="muted">{{ t.title }}</span><DictBadge type="task.kind" :code="t.kind" /></div></div>
              <span class="muted small">{{ fmtTime(t.doneAt) }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="col">
        <div class="card">
          <div class="card-head"><h3>你的 Agent 团队</h3><span class="badge accent"><Icon name="cpu" :size="12" />本地模拟</span></div>
          <div class="card-body stack">
            <div v-for="(name, key) in AGENT_NAMES" :key="key" class="row">
              <span class="avatar" :style="{ background: ['var(--accent-soft)', 'var(--danger-soft)', 'var(--warn-soft)'][Object.keys(AGENT_NAMES).indexOf(key)], color: ['var(--accent)', 'var(--danger)', 'var(--warn)'][Object.keys(AGENT_NAMES).indexOf(key)] }"><Icon :name="key === 'researcher' ? 'search' : key === 'questioner' ? 'help' : 'target'" :size="15" /></span>
              <div class="grow"><b>{{ name }}</b><div class="muted small">{{ AGENT_DESC[key] }}</div></div>
            </div>
            <template v-if="policy">
              <div class="divider"></div>
              <div class="small">
                <div class="card-title mb-8">教师设定的 AI 使用边界</div>
                <div class="row" style="gap:6px">
                  <span v-for="(name, key) in AGENT_NAMES" :key="key" class="badge" :class="policy['allow' + key[0].toUpperCase() + key.slice(1)] ? 'green' : 'red'">{{ name }}{{ policy['allow' + key[0].toUpperCase() + key.slice(1)] ? '可用' : '已关闭' }}</span>
                </div>
                <div class="muted mt-8">最多委托 {{ policy.maxDelegations }} 次{{ policy.requireEvidenceOnVerdict ? '，裁决必须附沙盘证据' : '' }}。</div>
              </div>
            </template>
            <RouterLink v-if="active" :to="`/projects/${active.id}/collaborate`" class="btn btn-sm">去委托</RouterLink>
          </div>
        </div>

        <div v-if="active" class="card">
          <div class="card-head"><h3>最近的关键判断</h3><RouterLink :to="`/projects/${active.id}/collaborate`" class="muted small">全部记录</RouterLink></div>
          <div class="card-body">
            <div v-if="!decisions.length" class="muted small">还没有判断记录。写出第一条假设就算开始。</div>
            <div v-else class="tl">
              <div v-for="e in decisions" :key="e.id" class="tl-item" :class="e.aiInvolved ? 'ai' : 'me'">
                <div class="t">{{ relTime(e.at) }}<span v-if="e.aiInvolved"> · 涉及 AI</span></div>
                <div class="h">{{ e.title }}</div>
                <div class="d">{{ e.detail }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.task-list { display: flex; flex-direction: column; }
.task { display: flex; align-items: center; gap: 14px; padding: 14px 18px; border-bottom: 1px solid var(--border); }
.task:last-child { border-bottom: none; }
.task:hover { background: var(--surface-2); }
.task-main { flex: 1; min-width: 0; }
.task.done { padding: 10px 18px; }
</style>
