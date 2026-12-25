<script setup>
// 答辩评审：看 AI 关闭状态下的作答与评分器的逐题要点核对，可逐维调整后签发凭证。
import { ref, computed, onMounted } from 'vue';
import { get, post, toast } from '../../api.js';
import { fmtTime } from '../../format.js';
import { usePolling } from '../../composables/poll.js';

const all = ref([]);
const filter = ref('evaluated');
const d = ref(null);
const adjust = ref({});
const note = ref('');
const busy = ref(false);
const letters = ['A', 'B', 'C', 'D'];
const STATUS = { in_progress: ['orange', '答辩中'], evaluated: ['blue', '待签发'], issued: ['green', '已签发'] };
const rows = computed(() => (filter.value === 'all' ? all.value : all.value.filter((x) => x.status === filter.value)).sort((a, b) => b.startedAt - a.startedAt));
async function load() {
  all.value = await get('/api/assess/defenses');
  if (d.value && d.value.status === 'in_progress') { try { d.value = await get(`/api/assess/defenses/${d.value.id}`, { silent: true }); } catch { /* 稍后再试 */ } }
  // 还没选中任何一条时，自动打开当前筛选下的第一条，进来就能复核
  if (!d.value && rows.value.length) await open(rows.value[0]);
}
async function open(x) {
  d.value = await get(`/api/assess/defenses/${x.id}`);
  // 调整框默认停在评分器给出的等级上，教师只改自己不认同的维度
  adjust.value = Object.fromEntries((d.value.evaluation?.dimensions || []).map((dim) => [dim.code, dim.level]));
  note.value = '';
}
async function sign() {
  busy.value = true;
  try {
    const r = await post(`/api/assess/defenses/${d.value.id}/sign`, { scores: adjust.value, note: note.value });
    toast(`凭证 ${r.credential.code} 已签发`, 'ok');
    d.value = await get(`/api/assess/defenses/${d.value.id}`);
    await load();
  } finally { busy.value = false; }
}
const overall = computed(() => {
  if (!d.value?.evaluation) return null;
  let w = 0, ws = 0;
  for (const dim of d.value.evaluation.dimensions) { w += (adjust.value[dim.code] ?? dim.level) * dim.weight; ws += dim.weight; }
  return ws ? (w / ws).toFixed(2) : null;
});
const labelOf = (dim, lv) => (dim.levelLabel && lv === dim.level ? dim.levelLabel : ['需要支持', '有意识但不稳', '熟练运用', '迁移自如'][lv - 1]);
onMounted(load);
usePolling(load); // 学生提交答辩后自动出现评分
</script>

<template>
  <div class="page split">
    <div class="col">
      <div class="tabs card" style="padding:0 8px">
        <button v-for="f in [['evaluated', '待签发'], ['in_progress', '答辩中'], ['issued', '已签发'], ['all', '全部']]" :key="f[0]" class="tab" :class="{ on: filter === f[0] }" @click="filter = f[0]">{{ f[1] }}</button>
      </div>
      <div class="card">
        <div v-if="!rows.length" class="empty">这一类里还没有答辩</div>
        <div v-for="x in rows" :key="x.id" class="item" :class="{ on: d && d.id === x.id }" @click="open(x)">
          <div class="row-between"><b>{{ x.studentName }}</b><span class="badge" :class="STATUS[x.status][0]">{{ STATUS[x.status][1] }}</span></div>
          <div class="small mt-8">{{ x.challengeTitle }} · {{ x.scenarioTitle }}</div>
          <div class="muted small"><Icon name="lock" :size="12" /> AI 关闭 · {{ fmtTime(x.startedAt) }}<template v-if="x.overall !== null && x.overall !== undefined"> · 综合 {{ x.overall }}（{{ x.levelLabel }}）</template></div>
        </div>
      </div>
    </div>

    <div v-if="d" class="col">
      <div class="card card-pad">
        <div class="row-between">
          <div><div class="row"><span class="avatar">{{ (d.studentName || '?').slice(-2) }}</span><b>{{ d.studentName }}</b><DictBadge type="defense.scenario" :code="d.scenario" /><span class="badge red"><Icon name="lock" :size="12" />AI 辅助已关闭</span></div><div class="muted small mt-8">{{ d.challengeTitle }} · {{ fmtTime(d.startedAt) }}</div></div>
          <span class="badge" :class="STATUS[d.status][0]">{{ STATUS[d.status][1] }}</span>
        </div>
        <div v-if="d.status === 'in_progress'" class="note info mt-12"><Icon name="clock" :size="16" class="ico" /><div>学生还在作答，提交后会自动评分。</div></div>
      </div>

      <div v-if="d.evaluation" class="card">
        <div class="card-head"><h3>评分与调整</h3><span class="badge">评分器 {{ d.evaluation.gradedBy }}<template v-if="d.evaluation.adjustedBy"> · 已由 {{ d.evaluation.adjustedBy }} 调整</template></span></div>
        <div class="card-body">
          <div class="table-wrap mb-12" style="border:none"><table class="table"><thead><tr><th>维度</th><th>评分器</th><th>教师调整</th><th>水平</th></tr></thead>
            <tbody><tr v-for="dim in d.evaluation.dimensions" :key="dim.code">
              <td><b>{{ dim.name }}</b><span class="muted small"> · 权重 {{ dim.weight }}%</span></td>
              <td>{{ dim.autoLevel }} 级 <span class="muted small">（得分 {{ Math.round(dim.score * 100) }}）</span></td>
              <td><select v-if="d.status === 'evaluated'" v-model.number="adjust[dim.code]" class="input" style="width:80px;padding:4px 8px"><option v-for="n in 4" :key="n" :value="n">{{ n }}</option></select><span v-else>{{ dim.level }} 级</span></td>
              <td><span class="badge" :class="['red', 'orange', 'blue', 'green'][(adjust[dim.code] ?? dim.level) - 1]">{{ labelOf(dim, adjust[dim.code] ?? dim.level) }}</span></td>
            </tr></tbody></table></div>
          <div class="row-between"><span>综合 <b class="big-number" style="font-size:22px">{{ overall }}</b> / 4</span><span v-if="d.status === 'evaluated'" class="muted small">不调整则按评分器等级签发</span></div>
          <div class="divider"></div>
          <div class="card-title mb-8">逐题要点核对</div>
          <div class="stack">
            <div v-for="q in d.evaluation.questions" :key="q.id" class="q">
              <div class="row-between"><b>{{ q.title }}</b><span class="badge" :class="q.score >= 0.85 ? 'green' : q.score >= 0.45 ? 'orange' : 'red'">{{ Math.round(q.score * 100) }}%</span></div>
              <div class="quote small mt-8">{{ q.type === 'choice' ? (q.answer ? letters[Number(q.answer)] + '．' + (d.questions.find((x) => x.id === q.id)?.options || [])[Number(q.answer)] : '未作答') : q.answer || '未作答' }}</div>
              <div v-if="q.keyPoints" class="tag-row mt-8"><span v-for="k in q.keyPoints" :key="k.point" class="chip" :style="k.hit ? 'border-color:#bfe3cf;background:var(--ok-soft);color:var(--ok)' : 'border-color:#f0c4bf;background:var(--danger-soft);color:var(--danger)'"><Icon :name="k.hit ? 'check' : 'x'" :size="12" />{{ k.point }}</span></div>
              <div v-if="q.note" class="muted small mt-8">{{ q.note }}</div>
            </div>
          </div>
        </div>
      </div>

      <div v-if="d.status === 'evaluated'" class="card">
        <div class="card-head"><h3>签发能力凭证</h3></div>
        <div class="card-body stack">
          <textarea v-model="note" class="textarea" placeholder="写在凭证上的评语（可选）"></textarea>
          <div><button class="btn btn-primary" :disabled="busy" @click="sign"><span v-if="busy" class="spin"></span><Icon v-else name="award" :size="15" />确认签发</button></div>
        </div>
      </div>
      <div v-if="d.credential" class="note ok"><Icon name="award" :size="18" class="ico" /><div><b>已签发 {{ d.credential.code }}</b> · {{ d.credential.level }}<div class="muted small mt-8">学生可在能力档案里查看；任何人可用编号在 /api/assess/credentials/verify 核验。</div></div></div>
    </div>
  </div>
</template>

<style scoped>
.item { padding: 12px 16px; border-bottom: 1px solid var(--border); cursor: pointer; }
.item:hover { background: var(--surface-2); }
.item.on { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
.q { padding: 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface-2); }
</style>
