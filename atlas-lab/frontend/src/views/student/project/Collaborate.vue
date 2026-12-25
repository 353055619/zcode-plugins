<script setup>
// Agent 协作：假设由学生自己写；委托后得到带依据的产出；采纳或驳回都要写理由，可选附沙盘证据。
import { inject, ref, computed } from 'vue';
import { post, toast } from '../../../api.js';
import { relTime, fmtTime } from '../../../format.js';
import { AGENT_NAMES, AGENT_DESC, TASK_TYPES } from '../helpers.js';

const ctx = inject('ctx');
const { project, theme, agentTasks, runs, policy, canEdit, pending, defenses, refreshAgents, lightRefresh, goTab } = ctx;

const AGENTS = [
  { key: 'researcher', icon: 'search', color: 'var(--accent)', soft: 'var(--accent-soft)' },
  { key: 'questioner', icon: 'help', color: 'var(--danger)', soft: 'var(--danger-soft)' },
  { key: 'strategist', icon: 'target', color: 'var(--warn)', soft: 'var(--warn-soft)' },
];
const allowed = (k) => (policy.value ? policy.value[['allow', k[0].toUpperCase(), k.slice(1)].join('')] !== false : true);
const remaining = computed(() => (policy.value ? Math.max(0, policy.value.maxDelegations - agentTasks.value.length) : 99));
const aiOff = computed(() => ['defending', 'evaluated'].includes(project.value.status) || (defenses.value || []).some((d) => d.status === 'in_progress'));
const ordered = computed(() => [...agentTasks.value].reverse());
const pendingCount = computed(() => agentTasks.value.filter((t) => t.status === 'pending').length);

const hypText = ref('');
const hypMetric = ref('');
const busy = ref('');
async function addHypothesis() {
  busy.value = 'hyp';
  try {
    await post(`/api/learn/projects/${project.value.id}/hypotheses`, { text: hypText.value, metric: hypMetric.value || undefined });
    toast('假设已记录。可以委托研究员或质疑者了', 'ok');
    hypText.value = ''; hypMetric.value = '';
    await lightRefresh();
  } finally { busy.value = ''; }
}
async function delegate(agent, type) {
  busy.value = agent + type;
  try {
    const body = { agent, taskType: type };
    if (type.includes('hypothesis') && project.value.hypotheses.length) body.hypothesisId = project.value.hypotheses[project.value.hypotheses.length - 1].id;
    if (type === 'challenge_plan' && project.value.currentPlan) body.planId = project.value.currentPlan.id;
    await post(`/api/learn/projects/${project.value.id}/agent-tasks`, body);
    await refreshAgents();
  } finally { busy.value = ''; }
}

const verdictFor = ref(null);
const verdict = ref('reject');
const reasoning = ref('');
const evidence = ref([]);
function openVerdict(t) {
  verdictFor.value = t;
  verdict.value = t.agent === 'strategist' ? 'reject' : 'adopt';
  reasoning.value = '';
  evidence.value = runs.value.filter((r) => r.agentTaskId === t.id).map((r) => r.id);
}
async function submitVerdict() {
  busy.value = 'verdict';
  try {
    const d = await post(`/api/learn/agent-tasks/${verdictFor.value.id}/verdict`, { verdict: verdict.value, reasoning: reasoning.value, evidenceRunIds: evidence.value });
    toast(verdict.value === 'adopt' ? '已采纳，判断已记录' : '已驳回，判断已记录', 'ok');
    verdictFor.value = null;
    await refreshAgents();
    await lightRefresh();
  } finally { busy.value = ''; }
}
function toSandbox(params, scenario, runNow) {
  pending.params = params; pending.scenario = scenario; pending.runNow = !!runNow;
  goTab('sandbox');
}
const spec = computed(() => Object.fromEntries((theme.value.params || []).map((p) => [p.key, p])));
const paramLabel = (k, v) => (k === 'forecast' ? (spec.value.forecast.options.find((o) => o.value === v) || {}).label || v : v);
const fmtParams = (p) => Object.entries(p || {}).filter(([k]) => k !== 'forecast').map(([k, v]) => `${spec.value[k]?.label || k} ${v}`);
const runsOf = (t) => runs.value.filter((r) => r.agentTaskId === t.id);
</script>

<template>
  <div class="split">
    <div class="col">
      <div class="card">
        <div class="card-head"><h3>我的假设</h3><span class="muted small">{{ project.hypotheses.length }} 条</span></div>
        <div class="card-body">
          <div v-if="!project.hypotheses.length" class="note info mb-12"><Icon name="info" :size="16" class="ico" /><div>假设要你自己写。Agent 可以帮你分析它、质疑它，但判断得是你的。</div></div>
          <div v-for="h in [...project.hypotheses].reverse()" :key="h.id" class="hyp">
            <div><span class="muted small">{{ relTime(h.createdAt) }}</span><div>{{ h.text }}</div><div v-if="h.metric" class="small" style="color:var(--accent)">指标：{{ h.metric }}</div></div>
          </div>
          <form v-if="canEdit" class="stack mt-16" @submit.prevent="addHypothesis">
            <div class="field"><label>新假设</label><textarea v-model="hypText" class="textarea" placeholder="例如：按近 7 天平均客流备餐，可以把剩余餐食减少 30% 以上，且排队不变长。" :disabled="busy === 'hyp'"></textarea><span class="hint">好的假设带数字目标，沙盘才能判定它成不成立。</span></div>
            <div class="field"><label>衡量指标（可选）</label><input v-model="hypMetric" class="input" placeholder="例如：常规周剩余餐食总量、平均排队时间" /></div>
            <div><button class="btn btn-primary btn-sm" :disabled="hypText.trim().length < 8 || busy === 'hyp'"><Icon name="plus" :size="14" />记录假设</button></div>
          </form>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>AI 使用边界</h3><span class="badge" :class="policy && policy.default ? 'gray' : 'accent'">{{ policy && policy.default ? '默认设置' : '教师设置' }}</span></div>
        <div class="card-body small stack">
          <div class="row-between"><span>还可委托</span><b>{{ remaining }} / {{ policy ? policy.maxDelegations : '—' }} 次</b></div>
          <div class="row-between"><span>裁决是否必须附沙盘证据</span><b>{{ policy && policy.requireEvidenceOnVerdict ? '必须' : '不强制（建议附）' }}</b></div>
          <div class="row" style="gap:6px"><span v-for="a in AGENTS" :key="a.key" class="badge" :class="allowed(a.key) ? 'green' : 'red'">{{ AGENT_NAMES[a.key] }}{{ allowed(a.key) ? '可用' : '已关闭' }}</span></div>
          <div v-if="policy && policy.notes" class="quote">{{ policy.notes }}</div>
        </div>
      </div>
    </div>

    <div class="col">
      <div v-if="aiOff" class="note danger"><Icon name="lock" :size="18" class="ico" /><div><b>答辩进行中，AI 辅助已关闭。</b>委托按钮已停用，后端也会拒绝任何委托请求。</div></div>
      <div v-else-if="!canEdit" class="note info"><Icon name="eye" :size="18" class="ico" /><div>你以教师身份查看这个项目，只能看学生的委托与裁决，不能代为操作。</div></div>

      <div class="grid grid-3">
        <div v-for="a in AGENTS" :key="a.key" class="card agent" :style="{ '--c': a.color, '--s': a.soft }">
          <div class="card-body">
            <div class="row mb-8"><span class="avatar" :style="{ background: a.soft, color: a.color }"><Icon :name="a.icon" :size="16" /></span><b>{{ AGENT_NAMES[a.key] }}</b><span class="badge gray" style="margin-left:auto"><Icon name="cpu" :size="11" />本地模拟</span></div>
            <p class="muted small" style="min-height:40px">{{ AGENT_DESC[a.key] }}</p>
            <div class="stack" style="gap:6px; margin-top:10px">
              <button v-for="t in TASK_TYPES[a.key]" :key="t.type" class="btn btn-sm btn-block" :disabled="!canEdit || !allowed(a.key) || remaining <= 0 || !!busy || aiOff" @click="delegate(a.key, t.type)">
                <span v-if="busy === a.key + t.type" class="spin"></span><span v-else>{{ t.label }}</span>
              </button>
            </div>
            <div v-if="!allowed(a.key)" class="muted small center mt-8">教师已关闭此角色</div>
          </div>
        </div>
      </div>

      <div class="row-between mt-16 mb-8"><h2>委托记录</h2><span class="muted small">共 {{ agentTasks.length }} 条<template v-if="pendingCount">，{{ pendingCount }} 条待裁决</template></span></div>
      <div v-if="!ordered.length" class="card"><Empty icon="cpu" title="还没有委托" text="先写一条假设，再让研究员分析它、让质疑者找反例。策略师会给一组在常规周看起来最优的参数——记得自己验证。" /></div>
      <div v-for="t in ordered" :key="t.id" class="card agent-task" :class="{ pending: t.status === 'pending' }">
        <div class="card-head">
          <div class="row"><span class="badge" :style="{ background: AGENTS.find((a) => a.key === t.agent).soft, color: AGENTS.find((a) => a.key === t.agent).color }">{{ AGENT_NAMES[t.agent] }}</span><span class="muted small">{{ { analyze_hypothesis: '分析假设', data_profile: '数据画像', challenge_hypothesis: '质疑假设', challenge_plan: '质疑方案', optimize: '方案寻优', sensitivity: '敏感度分析' }[t.taskType] }}</span><span class="muted small">· {{ relTime(t.createdAt) }}</span></div>
          <span class="badge" :class="t.status === 'pending' ? 'orange' : t.status === 'adopted' ? 'green' : 'gray'"><DictBadge type="verdict" :code="t.status" plain /></span>
        </div>
        <div class="card-body">
          <h3>{{ t.output.headline }}</h3>
          <p class="muted mt-8">{{ t.output.summary }}</p>

          <ul v-if="t.output.points.length" class="points">
            <li v-for="(p, i) in t.output.points" :key="i">
              <div>{{ p.text }}</div>
              <div class="row mt-8" style="gap:4px"><span v-for="b in p.basis" :key="b.ref" class="basis" :class="b.type">{{ b.label }}</span></div>
            </li>
          </ul>

          <div v-if="t.output.counterexamples.length" class="stack mt-12">
            <div v-for="(c, i) in t.output.counterexamples" :key="i" class="ce">
              <div class="row"><span class="badge red">反例 {{ i + 1 }}</span><b>{{ c.title }}</b></div>
              <p class="small mt-8">{{ c.text }}</p>
              <div class="row-between mt-8">
                <div class="row" style="gap:4px"><span class="muted small">怎么验证：</span><span v-for="b in c.basis" :key="b.ref" class="basis" :class="b.type">{{ b.label }}</span></div>
                <button v-if="canEdit" class="btn btn-sm" @click="toSandbox(project.currentPlan ? project.currentPlan.params : theme.baseline.params, 'surge', false)"><Icon name="flask" :size="14" />去沙盘验证</button>
              </div>
              <div class="muted small mt-8">{{ c.checkHint }}</div>
            </div>
          </div>

          <div v-if="t.output.suggestion" class="suggestion">
            <div class="card-title mb-8">策略师建议的参数（常规周寻优）</div>
            <div class="tag-row mb-8">
              <span v-for="(v, k) in t.output.suggestion.params" :key="k" class="chip" :class="{ accent: k === 'forecast' }">{{ spec[k]?.label || k }}：{{ paramLabel(k, v) }}</span>
            </div>
            <div class="row-between">
              <span class="small">预计常规周：{{ theme.wasteLabel }} <b>{{ t.output.suggestion.expected.wasteReductionPct }}%</b>，{{ theme.waitLabel }} <b>{{ t.output.suggestion.expected.avgWaitMin }}</b> 分钟</span>
              <div class="row" v-if="canEdit">
                <button class="btn btn-sm" @click="toSandbox(t.output.suggestion.params, 'normal', false)"><Icon name="compare" :size="14" />载入沙盘</button>
                <button class="btn btn-sm btn-primary" @click="toSandbox(t.output.suggestion.params, theme.scenarios[1].code, true)"><Icon name="flask" :size="14" />在{{ theme.scenarios[1].name }}运行</button>
              </div>
            </div>
            <div v-if="runsOf(t).length" class="row mt-8"><span class="muted small">已用这组参数运行：</span><span v-for="r in runsOf(t)" :key="r.id" class="basis run">{{ r.scenarioName }} · {{ r.passed ? '满足约束' : '未满足' }}</span></div>
          </div>

          <div v-if="t.output.warnings.length" class="note warn mt-12"><Icon name="alert" :size="16" class="ico" /><div><span v-for="(w, i) in t.output.warnings" :key="i">{{ w }} </span></div></div>

          <div class="row-between mt-12">
            <span class="muted small">依据 {{ [...t.output.points, ...t.output.counterexamples].reduce((n, p) => n + p.basis.length, 0) }} 处引用 · 模型 {{ t.model }} · 置信度 {{ t.output.confidence }}</span>
            <button v-if="canEdit && t.status === 'pending' && !aiOff" class="btn btn-primary btn-sm" @click="openVerdict(t)"><Icon name="check" :size="14" />裁决</button>
          </div>
        </div>
      </div>
    </div>

    <Modal :open="!!verdictFor" title="裁决这条 Agent 产出" @close="verdictFor = null">
      <template v-if="verdictFor">
        <p class="muted small mb-12">无论采纳还是驳回，理由都要能被别人复核。这一步会记入你的关键判断。</p>
        <div class="grid grid-2 mb-12">
          <label class="radio" :class="{ on: verdict === 'adopt' }"><input type="radio" value="adopt" v-model="verdict" /><span><b>采纳</b><div class="muted small">把它写进你的方案</div></span></label>
          <label class="radio" :class="{ on: verdict === 'reject' }"><input type="radio" value="reject" v-model="verdict" /><span><b>驳回</b><div class="muted small">不采用，并说明为什么</div></span></label>
        </div>
        <div class="field mb-12"><label>裁决理由（至少 10 个字）</label><textarea v-model="reasoning" class="textarea" placeholder="例如：突发周缺餐率 6%，策略师只在常规周寻优，我驳回并自己加入机动产能。"></textarea></div>
        <div class="field"><label>附沙盘证据 <span v-if="policy && policy.requireEvidenceOnVerdict" class="badge red">按 AI 使用边界必须附</span></label>
          <div v-if="!runs.length" class="muted small">还没有运行记录。可以先去沙盘跑一次再回来裁决。</div>
          <div v-else class="stack">
            <label v-for="r in runs" :key="r.id" class="check"><input type="checkbox" :value="r.id" v-model="evidence" /><span>{{ r.label || '未命名' }} · {{ r.scenarioName }} <span class="badge" :class="r.passed ? 'green' : 'red'">{{ r.passed ? '满足约束' : '未满足' }}</span> <span class="muted small">{{ fmtTime(r.createdAt) }}</span></span></label>
          </div>
        </div>
      </template>
      <template #foot>
        <button class="btn" @click="verdictFor = null">取消</button>
        <button class="btn btn-primary" :disabled="reasoning.trim().length < 10 || busy === 'verdict' || (policy && policy.requireEvidenceOnVerdict && !evidence.length)" @click="submitVerdict">提交裁决</button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.hyp { padding: 10px 0; border-bottom: 1px solid var(--border); }
.hyp:last-of-type { border-bottom: none; }
.agent { border-top: 3px solid var(--c); }
.points { margin: 12px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 10px; }
.ce { padding: 12px; border-radius: 10px; border: 1px solid #f0c4bf; background: #fff7f6; }
.suggestion { padding: 12px; border-radius: 10px; border: 1px solid var(--accent-line); background: var(--accent-soft); margin-top: 12px; }
.agent-task { margin-bottom: 14px; }
.agent-task.pending { border-color: #f3dcb2; box-shadow: 0 0 0 3px #fdf1dc66; }
</style>
