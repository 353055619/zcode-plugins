<script setup>
// 项目工作台容器：一次拉齐项目、主题、委托、运行、AI 边界、提交与答辩，供各标签页共用。
import { ref, reactive, computed, watch, provide, onMounted, onBeforeUnmount } from 'vue';
import { useRoute } from 'vue-router';
import { get } from '../../api.js';
import { user } from '../../store.js';
import { stageIndex } from './helpers.js';
import Overview from './project/Overview.vue';
import Collaborate from './project/Collaborate.vue';
import Sandbox from './project/Sandbox.vue';
import Plans from './project/Plans.vue';
import Submit from './project/Submit.vue';

const route = useRoute();
const project = ref(null);
const theme = ref(null);
const agentTasks = ref([]);
const runs = ref([]);
const policy = ref(null);
const submissions = ref([]);
const defenses = ref([]);
const diagnostic = ref(null);
const timeline = ref([]);
const loading = ref(true);
const pending = reactive({ scenario: null, params: null, runNow: false }); // 跨标签页的"去验证"指令
const sandboxParams = reactive({}); // 沙盘里当前显示的参数，方案版本据此生成

const id = computed(() => route.params.id);
// 任务链接里的 defense 指向「提交与答辩」标签页（答辩入口在那里）
const tab = computed(() => ({ defense: 'submit' }[route.params.tab] || route.params.tab || 'overview'));
const canEdit = computed(() => project.value && user.value && user.value.id === project.value.studentId);
const challengeId = computed(() => project.value && project.value.challengeId);

const TABS = [
  { key: 'overview', label: '概览' },
  { key: 'collaborate', label: 'Agent 协作' },
  { key: 'sandbox', label: '沙盘实验' },
  { key: 'plan', label: '方案版本' },
  { key: 'submit', label: '提交与答辩' },
];
const stages = ['领取', '诊断', '进行中', '提交', '评审', '答辩', '凭证'];

async function loadAll() {
  // 只在第一次进入（或切换到别的项目）时显示骨架屏；之后的刷新保持子页面不动，刚保存的方案反馈、评分结果才不会消失
  const firstLoad = !project.value || project.value.id !== id.value;
  loading.value = firstLoad;
  try {
    project.value = await get(`/api/learn/projects/${id.value}`);
    const themeCode = project.value.challenge.theme;
    const [th, tasks, rs, pol, subs, defs, tl] = await Promise.all([
      get(`/api/learn/sandbox/themes/${themeCode}`, { silent: true }),
      get(`/api/learn/projects/${id.value}/agent-tasks`, { silent: true }),
      get(`/api/learn/projects/${id.value}/runs`, { silent: true }),
      get(`/api/assess/ai-policies/${challengeId.value}`, { silent: true }),
      get('/api/assess/submissions/mine', { silent: true }),
      get('/api/assess/defenses/mine', { silent: true }),
      get(`/api/learn/projects/${id.value}/timeline`, { silent: true }),
    ]);
    theme.value = th;
    agentTasks.value = tasks;
    runs.value = rs;
    policy.value = pol;
    submissions.value = subs.filter((s) => s.projectId === id.value);
    defenses.value = defs.filter((d) => d.projectId === id.value);
    timeline.value = tl;
    try { diagnostic.value = await get(`/api/assess/diagnostics/project/${id.value}`, { silent: true }); } catch { diagnostic.value = null; }
  } finally { if (firstLoad) loading.value = false; }
}

/** 只刷新项目与运行（沙盘里每次运行后调用，避免整页重载）。 */
async function lightRefresh() {
  project.value = await get(`/api/learn/projects/${id.value}`);
  runs.value = await get(`/api/learn/projects/${id.value}/runs`);
  timeline.value = await get(`/api/learn/projects/${id.value}/timeline`);
}

async function refreshAgents() {
  agentTasks.value = await get(`/api/learn/projects/${id.value}/agent-tasks`);
  timeline.value = await get(`/api/learn/projects/${id.value}/timeline`);
  project.value = await get(`/api/learn/projects/${id.value}`);
}

provide('ctx', {
  project, theme, agentTasks, runs, policy, submissions, defenses, diagnostic, timeline, canEdit, pending, sandboxParams, id,
  loadAll, lightRefresh, refreshAgents,
  goTab: (t) => { window.location.hash = `#/projects/${id.value}/${t}`; },
});

watch(() => route.params.id, loadAll);
// 在项目内切换标签页时也拉一次最新状态：教师可能刚刚退回或通过了作品
watch(() => route.params.tab, () => { if (project.value && project.value.id === id.value) loadAll(); });
// 从别的窗口切回来时也拉一次最新状态
const onVisible = () => { if (document.visibilityState === 'visible' && project.value && project.value.id === id.value) loadAll(); };
onMounted(() => { loadAll(); document.addEventListener('visibilitychange', onVisible); });
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible));
</script>

<template>
  <div class="page" v-if="project && theme" :class="{ 'read-only': !canEdit }">
    <div class="page-head">
      <div>
        <div class="row mb-8"><DictBadge type="challenge.theme" :code="project.challenge.theme" /><DictBadge type="challenge.level" :code="project.challenge.difficulty" /><DictBadge type="project.status" :code="project.status" /><span v-if="!canEdit" class="badge gray">{{ project.studentName }} 的项目 · 只读</span></div>
        <h1>{{ project.challenge.title }}</h1>
        <div class="sub">{{ theme.tagline }}</div>
      </div>
      <div class="stepper" style="max-width:680px">
        <template v-for="(s, i) in stages" :key="s">
          <div class="step" :class="{ done: i < stageIndex(project.status), on: i === stageIndex(project.status) }"><span class="n"><Icon v-if="i < stageIndex(project.status)" name="check" :size="12" /><template v-else>{{ i + 1 }}</template></span>{{ s }}</div>
          <span v-if="i < stages.length - 1" class="step-line"></span>
        </template>
      </div>
    </div>

    <div class="tabs card" style="padding:0 8px; margin-bottom:16px">
      <RouterLink v-for="t in TABS" :key="t.key" :to="`/projects/${id}/${t.key}`" class="tab" :class="{ on: tab === t.key }">{{ t.label }}
        <span v-if="t.key === 'collaborate' && agentTasks.some((a) => a.status === 'pending')" class="badge orange" style="height:18px">{{ agentTasks.filter((a) => a.status === 'pending').length }}</span>
      </RouterLink>
    </div>

    <div v-if="project.status === 'returned' && submissions.length" class="note danger mb-16"><Icon name="alert" :size="18" class="ico" /><div><b>教师退回了你的作品：</b>{{ [...submissions].sort((a, b) => b.submittedAt - a.submittedAt).find((s) => s.status === 'returned')?.reviewNote }}<div class="small mt-8">请到「方案版本」修订后，在「提交与答辩」重新提交。</div></div></div>
    <div v-else-if="['defending', 'evaluated'].includes(project.status)" class="note accent mb-16"><Icon name="cpu" :size="18" class="ico" /><div><b>答辩期间 AI 辅助已关闭。</b>你不能委托 Agent，Agent 面板里的委托按钮也不可用——这次要靠自己。</div></div>

    <div v-if="loading" class="skeleton" style="height:240px"></div>
    <Overview v-else-if="tab === 'overview'" />
    <Collaborate v-else-if="tab === 'collaborate'" />
    <Sandbox v-else-if="tab === 'sandbox'" />
    <Plans v-else-if="tab === 'plan'" />
    <Submit v-else-if="tab === 'submit'" />
  </div>
</template>
