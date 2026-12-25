<script setup>
// 方案版本：把调好的参数固定下来才能提交；修订要写原因；两版可按情境对比。
import { inject, ref, computed, watch, onMounted } from 'vue';
import { get, post, toast } from '../../../api.js';
import { fmtTime } from '../../../format.js';

const ctx = inject('ctx');
const { project, theme, runs, canEdit, sandboxParams, loadAll, pending, goTab } = ctx;

const title = ref('');
const summary = ref('');
const reason = ref('');
const basis = ref('');
const hypIds = ref([]);
const busy = ref(false);
const feedback = ref(null);
const cmpA = ref(''); const cmpB = ref(''); const cmp = ref(null);
const versions = computed(() => [...project.value.plans].reverse());
const spec = computed(() => Object.fromEntries(theme.value.params.map((p) => [p.key, p])));
const chips = (params) => Object.entries(params || {}).map(([k, v]) => `${spec.value[k]?.label || k}：${k === 'forecast' ? (spec.value.forecast.options.find((o) => o.value === v) || {}).label || v : v}`);
const latestTwo = () => { if (versions.value.length >= 2) { cmpA.value = versions.value[1].id; cmpB.value = versions.value[0].id; } };
watch(versions, latestTwo, { immediate: true });
// 没进过沙盘就直接来保存时，以当前方案（或现状）的参数为起点，避免保存空参数
onMounted(() => { if (!Object.keys(sandboxParams).length) Object.assign(sandboxParams, project.value.currentPlan ? project.value.currentPlan.params : theme.value.baseline.params); });

async function create() {
  busy.value = true;
  try {
    const d = await post(`/api/learn/projects/${project.value.id}/plans`, { title: title.value, summary: summary.value, params: { ...sandboxParams }, basis: basis.value || undefined, revisionReason: reason.value || undefined, hypothesisIds: hypIds.value });
    feedback.value = d;
    title.value = ''; summary.value = ''; reason.value = ''; basis.value = '';
    toast(`方案 v${d.versionNo} 已保存`, 'ok');
    await loadAll();
  } finally { busy.value = false; }
}
async function compare() {
  if (!cmpA.value || !cmpB.value || cmpA.value === cmpB.value) return;
  cmp.value = await get(`/api/learn/projects/${project.value.id}/plans/compare?planA=${cmpA.value}&planB=${cmpB.value}`);
}
watch([cmpA, cmpB], compare);
const metric = (m) => m ? [[`${theme.value.wasteLabel}减幅`, `${m.wasteReductionPct}%`], [theme.value.waitLabel, `${m.avgWaitMin} 分`], [`${theme.value.unservedLabel}`, `${m.unservedPct}%`], ['成本', `${m.costDeltaPct > 0 ? '+' : ''}${m.costDeltaPct}%`]] : [];
function openInSandbox(p) { pending.params = p.params; pending.scenario = 'normal'; pending.runNow = false; goTab('sandbox'); }
</script>

<template>
  <div class="grid cols-2-1">
    <div class="col">
      <div class="card">
        <div class="card-head"><h3>方案版本</h3><span class="muted small">{{ versions.length }} 版</span></div>
        <div class="card-body">
          <div v-if="!versions.length" class="muted small mb-12">还没有方案。右边把沙盘里当前的参数写成第一版。</div>
          <div v-for="v in versions" :key="v.id" class="ver" :class="{ current: v.status === 'current' }">
            <div class="row-between mb-8"><div class="row"><span class="badge accent">v{{ v.versionNo }}</span><b>{{ v.title }}</b><span class="badge" :class="v.status === 'current' ? 'green' : 'gray'">{{ v.status === 'current' ? '当前' : '已被取代' }}</span></div><span class="muted small">{{ fmtTime(v.createdAt) }}</span></div>
            <p class="small">{{ v.summary }}</p>
            <div class="tag-row mt-8"><span v-for="c in chips(v.params)" :key="c" class="chip">{{ c }}</span></div>
            <div v-if="v.basis" class="muted small mt-8">依据：{{ v.basis }}</div>
            <div class="row mt-8"><button class="btn btn-sm btn-ghost" @click="openInSandbox(v)"><Icon name="flask" :size="14" />在沙盘打开</button><RouterLink :to="`/projects/${project.id}/sandbox`" class="btn btn-sm btn-ghost" @click="openInSandbox(v)"><Icon name="compare" :size="14" />查看运行</RouterLink></div>
          </div>
        </div>
      </div>

      <div class="card" v-if="versions.length >= 2">
        <div class="card-head"><h3>对比两个版本</h3><div class="row"><select v-model="cmpA" class="select select-sm"><option v-for="v in versions" :key="v.id" :value="v.id">v{{ v.versionNo }}</option></select><span class="muted">对比</span><select v-model="cmpB" class="select select-sm"><option v-for="v in versions" :key="v.id" :value="v.id">v{{ v.versionNo }}</option></select></div></div>
        <div class="card-body" v-if="cmp">
          <table class="table">
            <thead><tr><th>情境</th><th v-for="k in 4" :key="k"></th></tr></thead>
            <tbody>
              <template v-for="(sa, i) in cmp.planA.scenarios" :key="sa.scenario">
                <tr><td colspan="5" class="bg">{{ sa.scenarioName }}</td></tr>
                <tr v-for="side in ['A', 'B']" :key="sa.scenario + side">
                  <td><span class="badge" :class="side === 'A' ? 'gray' : 'accent'">v{{ (side === 'A' ? cmp.planA : cmp.planB).versionNo }}</span></td>
                  <td v-for="(row, j) in metric((side === 'A' ? cmp.planA : cmp.planB).scenarios[i].metrics)" :key="j" class="num">{{ row[1] }}</td>
                  <td><span class="badge" :class="(side === 'A' ? cmp.planA : cmp.planB).scenarios[i].passed ? 'green' : 'red'">{{ (side === 'A' ? cmp.planA : cmp.planB).scenarios[i].passed ? '满足' : '未满足' }}</span><div class="muted small">{{ (side === 'A' ? cmp.planA : cmp.planB).scenarios[i].source === 'run' ? '来自你的运行记录' : '按参数计算' }}</div></td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="col">
      <div v-if="canEdit" class="card">
        <div class="card-head"><h3>{{ versions.length ? '修订为新版本' : '保存为第一版方案' }}</h3></div>
        <form class="card-body stack" @submit.prevent="create">
          <div class="note" style="font-size:12.5px"><Icon name="flask" :size="15" class="ico" /><div>使用沙盘当前参数：<span class="tag-row" style="margin-top:4px"><span v-for="c in chips(sandboxParams)" :key="c" class="chip">{{ c }}</span></span></div></div>
          <div class="field"><label>方案名称</label><input v-model="title" class="input" placeholder="例如：加入实时校正与机动产能" /></div>
          <div class="field"><label>方案说明</label><textarea v-model="summary" class="textarea" placeholder="你调了哪些参数、为什么这样调、预期效果是什么（至少 15 个字）"></textarea></div>
          <div v-if="versions.length" class="field"><label>修订原因</label><textarea v-model="reason" class="textarea" placeholder="上一版哪里不行、你改了什么（修订必须写原因）"></textarea></div>
          <div v-else class="field"><label>依据（可选）</label><input v-model="basis" class="input" placeholder="例如：突发周运行记录、质疑者的反例" /></div>
          <div class="field"><label>基于哪些假设</label><div class="stack"><label v-for="h in project.hypotheses" :key="h.id" class="check"><input type="checkbox" :value="h.id" v-model="hypIds" /><span class="small">{{ h.text }}</span></label><span v-if="!project.hypotheses.length" class="muted small">还没有假设</span></div></div>
          <button class="btn btn-primary" :disabled="busy || title.trim().length < 2 || summary.trim().length < 15 || (versions.length > 0 && reason.trim().length < 8)"><span v-if="busy" class="spin"></span><Icon v-else name="check" :size="15" />保存方案</button>
        </form>
      </div>
      <div v-if="feedback" class="card">
        <div class="card-head"><h3>服务端对 v{{ feedback.versionNo }} 的三情境检查</h3></div>
        <div class="card-body stack">
          <div v-for="s in feedback.sim" :key="s.scenario" class="row-between"><span>{{ s.scenarioName }}</span><span class="badge" :class="s.passed ? 'green' : 'red'">{{ s.passed ? '满足全部约束' : '未满足' }}</span></div>
          <div v-for="(w, i) in feedback.warnings" :key="i" class="note warn" style="font-size:12.5px"><Icon name="alert" :size="15" class="ico" /><div>{{ w }}</div></div>
          <div v-if="!feedback.warnings.length && feedback.sim.every((s) => s.passed)" class="note ok" style="font-size:12.5px"><Icon name="check" :size="15" class="ico" /><div>三个情境都站得住，可以去提交了。</div></div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ver { padding: 14px; border: 1px solid var(--border); border-radius: 10px; margin-bottom: 12px; background: var(--surface-2); }
.ver.current { border-color: var(--accent-line); background: var(--accent-soft); }
td.bg { background: var(--surface-2); font-weight: 600; color: var(--text-3); font-size: 12px; }
.select-sm { height: 30px; padding: 0 8px; font-size: 13px; width: auto; }
</style>
