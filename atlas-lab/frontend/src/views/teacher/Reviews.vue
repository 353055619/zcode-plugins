<script setup>
// 作品评审：看学生的方案、证据与关键判断，退回或通过。
import { ref, computed, onMounted } from 'vue';
import { get, post, toast } from '../../api.js';
import { fmtTime, relTime } from '../../format.js';
import { usePolling } from '../../composables/poll.js';

const all = ref([]);
const filter = ref('pending');
const selId = ref('');
const d = ref(null);
const note = ref('');
const busy = ref(false);
const themes = ref({});
const rows = computed(() => (filter.value === 'all' ? all.value : all.value.filter((s) => s.status === filter.value)).sort((a, b) => b.submittedAt - a.submittedAt));
const STATUS = { pending: ['orange', '待评审'], returned: ['red', '已退回'], passed: ['green', '评审通过'] };
const LABEL = { hypothesis: '提出假设', delegation: '委托 Agent', agent_verdict: '裁决', plan_created: '方案', run: '沙盘运行' };
async function load() {
  all.value = await get('/api/assess/submissions');
  // 打开着的详情也跟着刷新：学生重交后能直接看到新版本
  if (selId.value) {
    try { d.value = await get(`/api/assess/submissions/${selId.value}`, { silent: true }); } catch { d.value = null; selId.value = ''; }
  }
  // 还没选中任何一条时，自动打开当前筛选下的第一条，进来就能评审
  if (!d.value && rows.value.length) await open(rows.value[0]);
}
async function open(s) {
  selId.value = s.id;
  d.value = await get(`/api/assess/submissions/${s.id}`);
  note.value = '';
  const th = d.value.project?.challenge?.themeMeta;
  if (th) themes.value = th;
}
async function review(decision) {
  busy.value = true;
  try {
    await post(`/api/assess/submissions/${selId.value}/review`, { decision, note: note.value });
    toast(decision === 'return' ? '已退回，学生会收到修改任务' : '已通过，学生可以开始答辩了', 'ok');
    // 详情保持打开并显示评审结论，教师能确认刚才的操作结果
    d.value = await get(`/api/assess/submissions/${selId.value}`);
    await load();
  } finally { busy.value = false; }
}
const spec = computed(() => themes.value.paramLabels || {});
// 参数值与情境编码翻成页面上的说法（备餐预测方式取选项名，情境取中文名）
const valueLabel = (k, v) => (k === 'forecast' ? ((themes.value.forecastOptions || []).find((o) => o.value === v) || {}).label || v : v);
const scnName = (code) => (themes.value.scenarios || []).find((s) => s.code === code)?.name || code;
onMounted(load);
usePolling(load); // 待评审队列自动刷新
</script>

<template>
  <div class="page split">
    <div class="col">
      <div class="tabs card" style="padding:0 8px">
        <button v-for="f in [['pending', '待评审'], ['returned', '已退回'], ['passed', '已通过'], ['all', '全部']]" :key="f[0]" class="tab" :class="{ on: filter === f[0] }" @click="filter = f[0]">{{ f[1] }}<span v-if="f[0] === 'pending' && all.filter((s) => s.status === 'pending').length" class="badge orange" style="margin-left:6px">{{ all.filter((s) => s.status === 'pending').length }}</span></button>
      </div>
      <div class="card">
        <div v-if="!rows.length" class="empty">这一类里还没有作品</div>
        <div v-for="s in rows" :key="s.id" class="item" :class="{ on: s.id === selId }" @click="open(s)">
          <div class="row-between"><b>{{ s.studentName }}</b><span class="badge" :class="STATUS[s.status][0]">{{ STATUS[s.status][1] }}</span></div>
          <div class="small mt-8">{{ s.challengeTitle }}</div>
          <div class="muted small">第 {{ s.round }} 次 · v{{ s.versionNo }} {{ s.planTitle }} · {{ s.evidence?.length || 0 }} 条证据 · {{ relTime(s.submittedAt) }}</div>
          <div v-if="s.status === 'returned'" class="muted small" style="color:var(--danger)">退回意见：{{ s.reviewNote }}</div>
        </div>
      </div>
    </div>

    <div v-if="d" class="col">
      <div class="card card-pad">
        <div class="row-between">
          <div><div class="row"><span class="avatar">{{ (d.studentName || '?').slice(-2) }}</span><b>{{ d.studentName }}</b><span class="muted small">{{ d.challengeTitle }}</span></div><div class="muted small mt-8">第 {{ d.round }} 次提交 · {{ fmtTime(d.submittedAt) }} · 方案 v{{ d.versionNo }} {{ d.planTitle }}</div></div>
          <span class="badge" :class="STATUS[d.status][0]">{{ STATUS[d.status][1] }}</span>
        </div>
        <div v-if="d.note" class="quote small mt-12">学生的话：{{ d.note }}</div>
      </div>

      <div class="card">
        <div class="card-head"><h3>方案</h3><span class="badge accent">v{{ d.plan?.versionNo }}</span></div>
        <div class="card-body">
          <p class="small mb-12">{{ d.plan?.summary }}</p>
          <div class="tag-row"><span v-for="(v, k) in d.plan?.params || {}" :key="k" class="chip">{{ spec[k] || k }}：{{ valueLabel(k, v) }}</span></div>
          <div v-if="d.plan?.basis" class="muted small mt-8">依据：{{ d.plan.basis }}</div>
          <div class="divider"></div>
          <div class="card-title mb-8">提交时附的证据</div>
          <div class="table-wrap" style="border:none"><table class="table"><thead><tr><th>情境</th><th>备注</th><th>运行编号</th></tr></thead><tbody><tr v-for="e in d.evidence" :key="e.runId"><td>{{ scnName(e.scenario) }}</td><td>{{ e.label || '未命名' }}</td><td class="mono small muted">{{ e.runId }}</td></tr></tbody></table></div>
          <div class="card-title mb-8 mt-12">这个方案的全部运行记录</div>
          <div class="table-wrap" style="border:none"><table class="table"><thead><tr><th>情境</th><th>{{ themes.wasteLabel || '浪费' }}减幅</th><th>{{ themes.waitLabel || '等待' }}</th><th>{{ themes.unservedLabel || '缺口' }}</th><th>约束</th></tr></thead>
            <tbody><tr v-for="r in d.plan?.runs || []" :key="r.id"><td>{{ r.scenarioName || scnName(r.scenario) }}<span v-if="r.label" class="muted small"> · {{ r.label }}</span></td><td class="num">{{ r.metrics?.wasteReductionPct }}%</td><td class="num">{{ r.metrics?.avgWaitMin }}</td><td class="num">{{ r.metrics?.unservedPct }}%</td><td><span class="badge" :class="r.passed ? 'green' : 'red'">{{ r.passed ? '满足' : '未满足' }}</span><div v-if="r.failedLabels && r.failedLabels.length" class="muted small">{{ r.failedLabels.join('；') }}</div></td></tr></tbody></table></div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>学生的关键判断</h3><span class="muted small">{{ d.decisions?.length || 0 }} 条</span></div>
        <div class="card-body scroll-y" style="max-height:420px">
          <div v-if="!d.decisions?.length" class="muted small">没有判断记录。</div>
          <div v-else class="tl">
            <div v-for="e in d.decisions" :key="e.id" class="tl-item" :class="e.aiInvolved ? 'ai' : 'me'">
              <div class="t">{{ fmtTime(e.createdAt) }} · {{ LABEL[e.kind] || e.kind }}<template v-if="e.aiInvolved"> · 涉及 AI</template></div>
              <div class="h">{{ e.title }}</div>
              <div class="d">{{ e.detail }}</div>
              <div v-if="e.reasoning" class="d">{{ e.type === 'delegation' ? '' : '理由：' }}{{ e.reasoning }}</div>
              <div v-if="e.evidence?.length" class="row mt-8"><span v-for="ev in e.evidence" :key="ev.id" class="basis run">{{ ev.scenarioName }} · {{ ev.passed ? '满足约束' : '未满足' }}</span></div>
            </div>
          </div>
        </div>
      </div>

      <div v-if="d.status === 'pending'" class="card">
        <div class="card-head"><h3>评审</h3></div>
        <div class="card-body stack">
          <textarea v-model="note" class="textarea" placeholder="退回时必须写意见（至少 8 个字），学生据此修改；通过时可以写鼓励或提醒。"></textarea>
          <div class="row">
            <button class="btn btn-danger" :disabled="busy || note.trim().length < 8" @click="review('return')"><Icon name="down" :size="14" />退回修改</button>
            <button class="btn btn-primary" :disabled="busy" @click="review('pass')"><Icon name="check" :size="14" />评审通过</button>
          </div>
        </div>
      </div>
      <div v-else class="note" :class="d.status === 'returned' ? 'danger' : 'ok'"><Icon :name="d.status === 'returned' ? 'alert' : 'check'" :size="18" class="ico" /><div><b>{{ STATUS[d.status][1] }}</b>{{ d.reviewNote ? '：' + d.reviewNote : '' }}<div class="muted small mt-8">{{ d.reviewedByName }} · {{ fmtTime(d.reviewedAt) }}</div></div></div>
    </div>
  </div>
</template>

<style scoped>
.item { padding: 12px 16px; border-bottom: 1px solid var(--border); cursor: pointer; }
.item:hover { background: var(--surface-2); }
.item.on { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
</style>
