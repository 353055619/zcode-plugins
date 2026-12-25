<script setup>
// 起点诊断：5 道题摸底，提交后按量规维度给分并生成学习计划。
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { get, post, toast } from '../../api.js';
import { taskRoute } from './helpers.js';

const route = useRoute();
const router = useRouter();
const d = ref(null);
const picked = ref({});
const idx = ref(0);
const busy = ref(false);
const q = computed(() => d.value && d.value.status === 'pending' ? d.value.questions[idx.value] : null);
const answeredCount = computed(() => Object.values(picked.value).filter((v) => v !== undefined && v !== '').length);
const DIM = { framing: '问题界定', evidence: '证据推理', tradeoff: '约束权衡', transfer: '迁移应用' };
const letters = ['A', 'B', 'C', 'D'];

async function load() {
  d.value = await get(`/api/assess/diagnostics/${route.params.id}`);
  if (d.value.status === 'pending' && d.value.projectId) picked.value = Object.fromEntries(d.value.questions.map((x) => [x.id, undefined]));
}
function pick(i) { picked.value[q.value.id] = i; }
async function submit() {
  busy.value = true;
  try {
    d.value = await post(`/api/assess/diagnostics/${d.value.id}/submit`, { answers: picked.value });
    toast('诊断完成，学习计划已加入今日任务', 'ok');
  } finally { busy.value = false; }
}
onMounted(load);
</script>

<template>
  <div class="page" v-if="d">
    <div class="page-head">
      <div><h1>起点诊断</h1><div class="sub">「{{ d.challengeTitle }}」· 5 道题，约 3 分钟 · 没有标准答案压力，只用来决定先练什么</div></div>
    </div>

    <div v-if="d.status === 'pending'" class="grid cols-2-1">
      <div class="card">
        <div class="card-head">
          <h3>第 {{ idx + 1 }} 题 · 考察「{{ DIM[q.dim] }}」</h3>
          <span class="muted small">{{ answeredCount }}/{{ d.questions.length }} 已答</span>
        </div>
        <div class="card-body">
          <p class="stem">{{ q.stem }}</p>
          <div class="stack">
            <label v-for="(o, i) in q.options" :key="i" class="radio" :class="{ on: picked[q.id] === i }">
              <input type="radio" :name="q.id" :checked="picked[q.id] === i" @change="pick(i)" />
              <span><span class="badge gray" style="margin-right:8px">{{ letters[i] }}</span>{{ o }}</span>
            </label>
          </div>
          <div class="row-between mt-16">
            <button class="btn" :disabled="idx === 0" @click="idx--"><Icon name="arrow-left" :size="15" />上一题</button>
            <button v-if="idx < d.questions.length - 1" class="btn btn-primary" :disabled="picked[q.id] === undefined" @click="idx++">下一题<Icon name="arrow-right" :size="15" /></button>
            <button v-else class="btn btn-primary" :disabled="answeredCount < d.questions.length || busy" @click="submit"><span v-if="busy" class="spin"></span>提交诊断</button>
          </div>
        </div>
      </div>
      <div class="card card-pad">
        <div class="card-title mb-8">诊断看什么</div>
        <div class="stack small">
          <div v-for="(n, k) in DIM" :key="k" class="row"><span class="badge accent">{{ n }}</span><span class="muted">{{ { framing: '能否把难题说成有口径的目标', evidence: '会不会先验证再下结论', tradeoff: '能否在冲突的约束里找平衡', transfer: '条件变了会不会重新判断' }[k] }}</span></div>
        </div>
        <div class="divider"></div>
        <p class="muted small">答错的维度不会扣分，只会变成你的学习计划里优先要做的任务。</p>
      </div>
    </div>

    <div v-else>
      <div class="card accent card-pad mb-16">
        <div class="row-between"><div><div class="card-title mb-8">诊断结果</div><h2>{{ d.summary }}</h2></div><RouterLink :to="`/projects/${d.projectId}`" class="btn btn-primary">进入项目工作台<Icon name="arrow-right" :size="15" /></RouterLink></div>
      </div>
      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h3>四个维度的起点</h3></div>
          <div class="card-body stack">
            <div v-for="(s, k) in d.scores" :key="k">
              <div class="row-between small"><b>{{ DIM[k] }}</b><span :class="s >= 1 ? 'muted' : 'muted'" :style="s >= 1 ? 'color:var(--ok)' : 'color:var(--warn)'">{{ s >= 1 ? '较稳' : '需要练习' }}</span></div>
              <div class="progress mt-8"><div :style="{ width: (s * 100) + '%', background: s >= 1 ? 'var(--ok)' : 'var(--warn)' }"></div></div>
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>每题解析</h3></div>
          <div class="card-body stack">
            <div v-for="r in d.answers.results" :key="r.id" class="row" style="align-items:flex-start">
              <span class="badge" :class="r.correct ? 'green' : 'orange'">{{ r.correct ? '答对' : '答错' }}</span>
              <div class="small"><b>{{ DIM[r.dim] }}</b><div class="muted">{{ r.explain }}</div></div>
            </div>
          </div>
        </div>
      </div>
      <div class="card mt-16">
        <div class="card-head"><h3>你的个性化学习计划</h3><span class="muted small">已加入今日任务</span></div>
        <div class="task-list">
          <div v-for="it in d.planItems" :key="it.title" class="task"><DictBadge type="task.kind" :code="it.kind" /><div class="grow"><b>{{ it.title }}</b><div class="muted small">{{ it.detail }}</div></div><RouterLink :to="taskRoute({ kind: it.kind, projectId: d.projectId, link: it.link })" class="btn btn-sm">去做</RouterLink></div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stem { font-size: 16px; font-weight: 600; margin-bottom: 16px; line-height: 1.7; }
.task { display: flex; align-items: center; gap: 14px; padding: 12px 18px; border-bottom: 1px solid var(--border); }
.task:last-child { border-bottom: none; }
</style>
