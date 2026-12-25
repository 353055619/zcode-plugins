<script setup>
// 可交互沙盘：调七个策略参数、切换三个情境，看浪费、排队、缺货与成本怎么联动。
import { inject, ref, reactive, computed, watch, onMounted } from 'vue';
import { post, get, toast } from '../../../api.js';
import { fmtTime } from '../../../format.js';

const ctx = inject('ctx');
const { project, theme, runs, pending, canEdit, lightRefresh, sandboxParams } = ctx;

const scenario = ref('normal');
const params = reactive({});
const result = ref(null);
const running = ref(false);
const lastSaved = ref(false);
const lastRunId = ref(null);
const label = ref('');
const planId = ref('');
const day = ref(0);
const picked = ref([]);
const detail = ref(null);

const specs = computed(() => theme.value.params || []);
const sc = computed(() => theme.value.scenarios.find((s) => s.code === scenario.value) || theme.value.scenarios[0]);
const baseline = computed(() => theme.value.baseline.metrics);
const days = computed(() => (theme.value.dataset.days || []).map((d) => d.day));
const chart = computed(() => {
  if (!result.value) return [];
  return result.value.slots.filter((s) => s.day === days.value[day.value]).map((s) => ({ label: s.slot.slice(0, 5), values: [{ key: 'demand', value: s.demand }, { key: 'served', value: s.served }, { key: 'leftover', value: s.leftover }] }));
});
const series = computed(() => [{ key: 'demand', name: '到达', color: '#c9d0dd' }, { key: 'served', name: '完成服务', color: '#3452d6' }, { key: 'leftover', name: theme.value.wasteLabel, color: '#d97706' }]);
const ordered = computed(() => [...runs.value].sort((a, b) => b.createdAt - a.createdAt));
const compareRows = computed(() => (picked.value.length === 2 ? ordered.value.filter((r) => picked.value.includes(r.id)) : []));

function defaults() { for (const p of specs.value) params[p.key] = p.default; }
function setParams(src) { for (const sp of specs.value) params[sp.key] = src && src[sp.key] !== undefined ? src[sp.key] : sp.default; }
watch(params, (v) => { Object.keys(sandboxParams).forEach((k) => delete sandboxParams[k]); Object.assign(sandboxParams, v); }, { deep: true });
onMounted(async () => {
  defaults();
  if (project.value.currentPlan) setParams(project.value.currentPlan.params);
  applyPending();
  // 已有运行记录时直接展示最近一条，页面不至于空着
  if (!result.value && ordered.value.length) {
    const same = ordered.value.find((r) => r.scenario === scenario.value);
    await openRun(same || ordered.value[0]);
  }
});
watch(pending, applyPending, { deep: true });
function applyPending() {
  if (!pending.params) return;
  setParams(pending.params);
  scenario.value = pending.scenario || 'normal';
  const now = pending.runNow;
  pending.params = null; pending.runNow = false;
  if (now) run(true);
}
async function run(save) {
  running.value = true;
  try {
    const d = await post('/api/learn/sandbox/run', { projectId: project.value.id, params: { ...params }, scenario: scenario.value, label: label.value || undefined, planId: planId.value || project.value.currentPlan?.id, save });
    result.value = d.result; lastSaved.value = d.saved; lastRunId.value = d.runId;
    if (d.saved) { toast('已保存运行记录', 'ok', 1800); await lightRefresh(); }
  } finally { running.value = false; }
}
async function openRun(r) {
  const d = await get(`/api/learn/runs/${r.id}`);
  detail.value = d;
  result.value = d.result;
  scenario.value = d.scenario;
  setParams(d.params);
}
function useParams(r) { setParams(r.params); scenario.value = r.scenario; toast('已载入这组参数', 'ok', 1500); }
const kpis = computed(() => result.value ? [
  { label: `${theme.value.wasteLabel}较现状`, value: `${result.value.metrics.wasteReductionPct}%`, tone: result.value.metrics.wasteReductionPct >= theme.value.wasteTargetPct ? 'ok' : 'warn', foot: `目标 ≥ ${theme.value.wasteTargetPct}% · 每周 ${Number(result.value.metrics.waste).toLocaleString()} ${theme.value.unit}` },
  { label: theme.value.waitLabel, value: result.value.metrics.avgWaitMin, unit: '分钟', tone: result.value.metrics.avgWaitMin <= baseline.value.avgWaitMin ? 'ok' : 'bad', foot: `现状 ${baseline.value.avgWaitMin} 分钟 · 最长 ${result.value.metrics.maxWaitMin}` },
  { label: theme.value.unservedLabel, value: `${result.value.metrics.unservedPct}%`, tone: result.value.metrics.unservedPct <= theme.value.maxUnservedPct ? 'ok' : 'bad', foot: `上限 ${theme.value.maxUnservedPct}% · 约 ${Number(result.value.metrics.unserved).toLocaleString()} 人次` },
  { label: '成本较现状', value: `${result.value.metrics.costDeltaPct > 0 ? '+' : ''}${result.value.metrics.costDeltaPct}%`, tone: result.value.metrics.costDeltaPct <= 0 ? 'ok' : 'warn', foot: `每百${theme.value.unit}服务 ¥${result.value.metrics.costPerHundred} · 机动启用 ${result.value.metrics.reserveActivations} 次` },
] : []);
const metricRow = (r) => [[`${theme.value.wasteLabel}减幅`, `${r.metrics.wasteReductionPct}%`], [theme.value.waitLabel, `${r.metrics.avgWaitMin} 分`], [`${theme.value.unservedLabel}占比`, `${r.metrics.unservedPct}%`], ['成本', `${r.metrics.costDeltaPct > 0 ? '+' : ''}${r.metrics.costDeltaPct}%`]];
</script>

<template>
  <div class="split sandbox">
    <div class="col">
      <div class="card">
        <div class="card-head"><h3>情境</h3><span class="badge">合成数据</span></div>
        <div class="card-body">
          <div class="scn-tabs">
            <button v-for="s in theme.scenarios" :key="s.code" class="scn" :class="{ on: scenario === s.code }" @click="scenario = s.code"><b>{{ s.name }}</b><small>{{ s.description }}</small></button>
          </div>
          <div class="note accent mt-12" style="font-size:12.5px"><Icon name="info" :size="15" class="ico" /><div>现状（{{ theme.name }}）：每周{{ theme.wasteLabel }} {{ Number(baseline.waste).toLocaleString() }} {{ theme.unit }}，{{ theme.waitLabel }} {{ baseline.avgWaitMin }} 分钟，成本 ¥{{ Number(baseline.cost).toLocaleString() }}。</div></div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>策略参数</h3>
          <div class="row">
            <button class="btn btn-sm" title="恢复到现状（基线）参数" @click="defaults">载入现状</button>
            <button class="btn btn-sm" :disabled="!project.currentPlan" @click="setParams(project.currentPlan.params)">载入当前方案</button>
          </div>
        </div>
        <div class="card-body stack">
          <div v-for="p in specs" :key="p.key" class="param">
            <div class="row-between"><label>{{ p.label }}</label></div>
            <select v-if="p.type === 'select'" v-model="params[p.key]" class="select select-sm"><option v-for="o in p.options" :key="o.value" :value="o.value">{{ o.label }} — {{ o.hint }}</option></select>
            <div v-else class="range"><input type="range" :min="p.min" :max="p.max" :step="p.step" v-model.number="params[p.key]" :disabled="!canEdit" /><span class="val">{{ params[p.key] }}</span></div>
            <div class="hint">{{ p.hint }}</div>
          </div>
          <div class="note" style="font-size:12.5px"><Icon name="zap" :size="15" class="ico" /><div>{{ theme.reserveReason }}。</div></div>
        </div>
      </div>

      <div class="card">
        <div class="card-body stack">
          <div class="field"><label>这次运行的备注（可选）</label><input v-model="label" class="input" placeholder="例如：策略师方案 · 突发周" /></div>
          <div class="field"><label>归到哪个方案版本</label><select v-model="planId" class="select"><option value="">当前方案（{{ project.currentPlan ? 'v' + project.currentPlan.versionNo : '无' }}）</option><option v-for="p in [...project.plans].reverse()" :key="p.id" :value="p.id">v{{ p.versionNo }} {{ p.title }}</option></select></div>
          <div class="row">
            <button class="btn" :disabled="running || !canEdit" @click="run(false)"><Icon name="play" :size="14" />试运行</button>
            <button class="btn btn-primary" :disabled="running || !canEdit" @click="run(true)"><span v-if="running" class="spin"></span><Icon v-else name="flask" :size="14" />运行并保存</button>
          </div>
          <div class="muted small">试运行不记录；运行并保存会进入运行历史，可作为裁决证据和提交证据。</div>
        </div>
      </div>
    </div>

    <div class="col">
      <div class="card">
        <div class="card-head"><h3>{{ sc.name }} · 运行结果</h3><span v-if="result" class="row" style="gap:6px"><span class="badge" :class="result.passed ? 'green' : 'red'">{{ result.passed ? '约束全部满足' : result.failedCount + ' 条约束未满足' }}</span><span v-if="lastSaved" class="badge teal">已保存</span></span></div>
        <div class="card-body" v-if="!result"><Empty icon="flask" title="还没有结果" text="调一调左边的参数，或者先点「试运行」看看现状参数长什么样。" /></div>
        <div class="card-body" v-else>
          <div class="grid grid-4 mb-16"><Kpi v-for="k in kpis" :key="k.label" v-bind="k" /></div>
          <div class="stack mb-16">
            <div v-for="c in result.constraints" :key="c.code" class="cons" :class="c.passed ? 'ok' : 'bad'">
              <span class="mark"><Icon :name="c.passed ? 'check' : 'x'" :size="13" /></span>
              <div><div class="lbl">{{ c.label }}</div><div class="act">本次 {{ c.actual }} {{ c.unit }} / 要求 {{ c.target }} {{ c.unit }}</div></div>
            </div>
          </div>
          <div class="row-between mb-8"><div class="card-title">各时段到达、服务与{{ theme.wasteLabel }}</div><div class="row"><select v-model="day" class="select select-sm" style="width:96px"><option v-for="(d, i) in days" :key="d" :value="i">{{ d }}</option></select></div></div>
          <Bars :items="chart" :series="series" :height="190" />
          <div class="row mt-8" style="gap:12px"><span v-for="s in series" :key="s.key" class="small muted"><span class="dot" :style="{ background: s.color, marginRight: 6 }"></span>{{ s.name }}</span></div>
          <div class="divider"></div>
          <div class="card-title mb-8">我注意到的</div>
          <ul class="insights"><li v-for="(s, i) in result.insights" :key="i">{{ s }}</li></ul>
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-head"><h3>运行历史</h3><span class="muted small">勾选两条可对比</span></div>
        <div class="table-wrap" style="border:none">
          <table class="table">
            <thead><tr><th></th><th>时间</th><th>情境</th><th>备注</th><th>{{ theme.wasteLabel }}减幅</th><th>{{ theme.waitLabel }}</th><th>{{ theme.unservedLabel }}</th><th>成本</th><th>约束</th><th></th></tr></thead>
            <tbody>
              <tr v-for="r in ordered" :key="r.id" :class="{ click: true, on: lastRunId === r.id }" @click="openRun(r)">
                <td @click.stop><input type="checkbox" v-model="picked" :value="r.id" :disabled="picked.length >= 2 && !picked.includes(r.id)" /></td>
                <td class="muted small nowrap">{{ fmtTime(r.createdAt) }}</td>
                <td class="nowrap">{{ r.scenarioName }}</td>
                <td class="small">{{ r.label || '—' }}<span v-if="r.planId" class="muted"> · v{{ project.plans.find((p) => p.id === r.planId)?.versionNo }}</span></td>
                <td class="num">{{ r.metrics.wasteReductionPct }}%</td>
                <td class="num">{{ r.metrics.avgWaitMin }}</td>
                <td class="num" :style="r.metrics.unservedPct > theme.maxUnservedPct ? 'color:var(--danger)' : ''">{{ r.metrics.unservedPct }}%</td>
                <td class="num">{{ r.metrics.costDeltaPct > 0 ? '+' : '' }}{{ r.metrics.costDeltaPct }}%</td>
                <td><span class="badge" :class="r.passed ? 'green' : 'red'">{{ r.passed ? '满足' : '未满足' }}</span></td>
                <td @click.stop><button v-if="canEdit" class="btn btn-sm btn-ghost" @click="useParams(r)">载入</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="compareRows.length === 2" class="card-body compare">
          <div class="card-title mb-8">对比两条运行</div>
          <table class="table"><thead><tr><th></th><th v-for="r in compareRows" :key="r.id">{{ r.scenarioName }} · {{ r.label || fmtTime(r.createdAt) }}</th></tr></thead>
            <tbody><tr v-for="i in 4" :key="i"><td class="muted">{{ metricRow(compareRows[0])[i - 1][0] }}</td><td v-for="r in compareRows" :key="r.id" class="num"><b>{{ metricRow(r)[i - 1][1] }}</b></td></tr></tbody></table>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.scn-tabs { display: grid; gap: 8px; }
.scn { text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); cursor: pointer; font: inherit; display: flex; flex-direction: column; gap: 2px; }
.scn:hover { border-color: var(--accent-line); }
.scn.on { border-color: var(--accent); background: var(--accent-soft); }
.scn small { color: var(--text-3); font-size: 12px; }
.param label { font-weight: 600; font-size: 13.5px; }
.param .hint { font-size: 12px; color: var(--text-3); }
.select-sm { height: 32px; padding: 0 8px; font-size: 13px; }
.insights { margin: 0; padding-left: 18px; color: var(--text-2); font-size: 13.5px; }
tr.on td { background: var(--accent-soft); }
.compare { border-top: 1px solid var(--border); }
</style>
