<script setup>
// 学情与误区：共性误区 → 发起针对性微任务 → 学生完成后看到变化。
import { ref, computed, onMounted, watch } from 'vue';
import { get, post, toast } from '../../api.js';
import { fmtTime, relTime } from '../../format.js';
import { usePolling } from '../../composables/poll.js';

const cls = ref('');
const classes = ref([]);
const list = ref([]);
const interventions = ref([]);
const detail = ref(null);
const modal = ref(false);
const busy = ref(false);
const form = ref({});

async function load() {
  const ov = await get('/api/assess/overview');
  classes.value = ov.classes;
  await reload();
}
async function reload() {
  [list.value, interventions.value] = await Promise.all([get(`/api/assess/insights/misconceptions${cls.value ? '?className=' + encodeURIComponent(cls.value) : ''}`), get('/api/assess/interventions')]);
}
watch(cls, reload);
function open(m) {
  const t = m.template;
  form.value = { code: m.code, title: t.title, taskText: t.taskText, question: t.question, options: [...t.options], correctIndex: t.correctIndex, studentIds: m.students.map((s) => s.studentId), className: cls.value || m.students[0]?.className || '' };
  modal.value = true;
}
async function create() {
  busy.value = true;
  try {
    const d = await post('/api/assess/interventions', form.value);
    modal.value = false;
    toast(`微任务已下发给 ${form.value.studentIds.length} 名学生`, 'ok');
    await reload();
    detail.value = d;
  } finally { busy.value = false; }
}
async function openDetail(iv) { detail.value = await get(`/api/assess/interventions/${iv.id}`); }
async function closeIv(iv) { await post(`/api/assess/interventions/${iv.id}/close`); await reload(); detail.value = null; }
const STATUS = { todo: ['gray', '未开始'], done: ['green', '已完成'] };
const initials = (n) => (n || '?').slice(-2);
onMounted(load);
usePolling(reload); // 学生完成微任务后变化自动出现
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>学情与误区</h1><div class="sub">误区从学生的关键判断里自动识别；发起微任务后，学生答对即算干预到位</div></div>
      <select v-model="cls" class="select" style="width:150px"><option value="">全部班级</option><option v-for="c in classes" :key="c" :value="c">{{ c }}</option></select>
    </div>

    <div class="grid cols-2-1">
      <div class="col">
        <div v-for="m in list" :key="m.code" class="card">
          <div class="card-head">
            <div class="row"><DictBadge type="misconception" :code="m.code" /><span class="muted small">{{ { 'blind-adopt': '没附任何证据就采纳了 Agent 的结论', 'surface-trust': '采纳了策略师的方案，却没在突发情境里查过', 'vague-hypothesis': '假设里没有数字目标，无法被检验', 'constraint-blind': '没跑过的情境就定了方案', 'stubborn-reject': '驳回了反例，但没给依据' }[m.code] }}</span></div>
            <div class="row"><b>{{ m.activeCount }}</b><span class="muted small">人仍在</span><span v-if="m.resolvedCount" class="badge green">{{ m.resolvedCount }} 人已消除</span></div>
          </div>
          <div class="card-body">
            <div v-if="!m.students.length && !m.resolvedCount" class="muted small">本班暂无。</div>
            <div v-else class="table-wrap" style="border:none">
              <table class="table"><thead><tr><th>学生</th><th>次数</th><th>最近一次的判断</th><th>时间</th></tr></thead>
                <tbody><tr v-for="s in m.students" :key="s.studentId"><td><div class="row"><span class="avatar sm">{{ initials(s.studentName) }}</span><b>{{ s.studentName }}</b><span class="muted small">{{ s.className }}</span></div></td><td class="num">{{ s.hitCount }}</td><td class="small">{{ s.lastEvidence }}</td><td class="muted small nowrap">{{ relTime(s.lastSeen) }}</td></tr></tbody>
              </table>
            </div>
            <div class="row mt-12"><button class="btn btn-primary btn-sm" :disabled="!m.students.length" @click="open(m)"><Icon name="send" :size="14" />发起针对性微任务</button><span class="muted small">{{ m.template.title }}</span></div>
          </div>
        </div>
      </div>

      <div class="col">
        <div class="card">
          <div class="card-head"><h3>已发起的干预</h3><span class="muted small">{{ interventions.length }} 次</span></div>
          <div v-if="!interventions.length" class="card-body muted small">还没有发起过干预。</div>
          <div v-for="iv in interventions" :key="iv.id" class="item" :class="{ on: detail && detail.id === iv.id }" @click="openDetail(iv)">
            <div class="row-between"><b>{{ iv.title }}</b><DictBadge type="misconception" :code="iv.code" /></div>
            <div class="muted small mt-8">{{ iv.studentIds.length }} 名学生 · {{ fmtTime(iv.createdAt) }} · <span class="badge" :class="iv.status === 'open' ? 'green' : 'gray'">{{ iv.status === 'open' ? '进行中' : '已结束' }}</span></div>
          </div>
        </div>

        <div v-if="detail" class="card">
          <div class="card-head"><h3>干预详情</h3><button v-if="detail.status === 'open'" class="btn btn-sm" @click="closeIv(detail)">结束干预</button></div>
          <div class="card-body">
            <div class="quote small mb-12">{{ detail.question }}</div>
            <div class="grid grid-3 mb-12">
              <Kpi label="干预前仍在误区" :value="detail.baseline.activeCount" unit="人" />
              <Kpi label="已完成微任务" :value="detail.current.done" unit="人" :tone="detail.current.done ? 'ok' : ''" />
              <Kpi label="全班仍在该误区" :value="detail.current.stillActiveInClass" unit="人" :tone="detail.current.stillActiveInClass < detail.baseline.activeCount ? 'ok' : 'warn'" :foot="`未开始 ${detail.current.notStarted} · 答错待重试 ${detail.current.inProgress}`" />
            </div>
            <table class="table"><thead><tr><th>学生</th><th>状态</th><th>尝试</th><th>完成时间</th></tr></thead>
              <tbody><tr v-for="t in detail.tasks" :key="t.id"><td><b>{{ t.studentName }}</b></td><td><span class="badge" :class="t.status === 'done' ? 'green' : t.attempts ? 'orange' : 'gray'">{{ t.status === 'done' ? '已完成' : t.attempts ? '答错待重试' : '未开始' }}</span></td><td class="num">{{ t.attempts || 0 }}</td><td class="muted small">{{ t.completedAt ? fmtTime(t.completedAt) : '—' }}</td></tr></tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <Modal :open="modal" title="发起针对性微任务" @close="modal = false">
      <form class="stack" @submit.prevent="create">
        <div class="note" style="font-size:12.5px"><Icon name="info" :size="15" class="ico" /><div>微任务是一道理境选择题，会出现在学生的今日任务里。答对后，该误区标记为"已干预"。</div></div>
        <div class="field"><label>针对的误区</label><DictBadge type="misconception" :code="form.code" /></div>
        <div class="field"><label>标题</label><input v-model="form.title" class="input" /></div>
        <div class="field"><label>给学生的说明</label><textarea v-model="form.taskText" class="textarea"></textarea></div>
        <div class="field"><label>题目</label><textarea v-model="form.question" class="textarea"></textarea></div>
        <div class="field"><label>选项（勾选正确项）</label>
          <div class="stack"><div v-for="(o, i) in form.options" :key="i" class="row"><input type="radio" name="correct" :checked="form.correctIndex === i" @change="form.correctIndex = i" /><input v-model="form.options[i]" class="input" /></div></div>
        </div>
        <div class="field"><label>发给谁</label><div class="stack" style="max-height:180px;overflow:auto">
          <div v-for="m in list.find((x) => x.code === form.code)?.students || []" :key="m.studentId" class="row-between">
            <label class="check"><input type="checkbox" :value="m.studentId" v-model="form.studentIds" /><span>{{ m.studentName }} <span class="muted small">{{ m.className }} · {{ m.hitCount }} 次</span></span></label>
          </div>
        </div></div>
      </form>
      <template #foot><button class="btn" @click="modal = false">取消</button><button class="btn btn-primary" :disabled="busy || !form.studentIds?.length || form.question?.length < 8" @click="create"><span v-if="busy" class="spin"></span>下发</button></template>
    </Modal>
  </div>
</template>

<style scoped>
.item { padding: 12px 16px; border-bottom: 1px solid var(--border); cursor: pointer; }
.item:hover { background: var(--surface-2); }
.item.on { background: var(--accent-soft); }
</style>
