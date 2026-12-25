<script setup>
// 新情境答辩：开启后 AI 辅助关闭；提交后本地评分器按量规逐维评分并展示要点命中情况。
import { ref, computed } from 'vue';
import { post, toast } from '../../api.js';
import { fmtTime, money } from '../../format.js';

const props = defineProps({ project: Object, defense: Object, canEdit: { type: Boolean, default: true } });
const emit = defineEmits(['changed']);
const answers = ref({});
const busy = ref(false);
const current = computed(() => props.defense);
const questions = computed(() => (current.value && current.value.questions) || []);
const missing = computed(() => questions.value.filter((q) => !String(answers.value[q.id] ?? '').trim()).length);
const ev = computed(() => (current.value && current.value.evaluation) || null);
const tone = (lv) => (lv >= 4 ? 'green' : lv === 3 ? 'blue' : lv === 2 ? 'orange' : 'red');
const letters = ['A', 'B', 'C', 'D'];

async function start() {
  busy.value = true;
  try {
    const d = await post('/api/assess/defenses/start', { projectId: props.project.id });
    Object.keys(answers.value).forEach((k) => delete answers.value[k]);
    emit('changed', d);
  } finally { busy.value = false; }
}
async function submit() {
  busy.value = true;
  try {
    const d = await post(`/api/assess/defenses/${current.value.id}/submit`, { answers: answers.value });
    toast('答辩已提交，评分完成', 'ok');
    emit('changed', d);
  } finally { busy.value = false; }
}
</script>

<template>
  <div v-if="!current" class="card card-pad center" style="padding:32px">
    <span class="avatar" style="width:48px;height:48px;margin:0 auto 12px"><Icon name="shield" :size="22" /></span>
    <h2>新情境答辩</h2>
    <p class="muted mt-8" style="max-width:520px;margin-left:auto;margin-right:auto">你会拿到一个没见过的新情境。答辩期间 <b>AI 辅助全部关闭</b>，由你独立拆解前提、做出取舍。提交后系统按量规逐维评分，教师复核后签发能力凭证。</p>
    <button class="btn btn-primary btn-lg mt-16" :disabled="busy || !canEdit || project.status !== 'reviewed'" @click="start"><Icon name="shield" :size="16" />开始答辩</button>
    <div v-if="project.status !== 'reviewed'" class="muted small mt-8">作品通过教师评审后才能开始答辩。</div>
  </div>

  <div v-else-if="current.status === 'in_progress'" class="grid cols-2-1">
    <div class="card">
      <div class="card-head"><h3>{{ current.scenarioTitle }}</h3><span class="badge red"><Icon name="lock" :size="12" />AI 辅助已关闭</span></div>
      <div class="card-body">
        <div class="quote mb-16">{{ current.brief }}</div>
        <div class="stack">
          <div v-for="(q, i) in questions" :key="q.id" class="q">
            <div class="row-between"><b>{{ i + 1 }}. {{ q.title }}</b><span class="badge gray">{{ { framing: '问题界定', evidence: '证据推理', tradeoff: '约束权衡', transfer: '迁移应用' }[q.dim] }}</span></div>
            <p class="mt-8">{{ q.stem }}</p>
            <div v-if="q.type === 'choice'" class="stack">
              <label v-for="(o, j) in q.options" :key="j" class="radio" :class="{ on: String(answers[q.id]) === String(j) }"><input type="radio" :name="q.id" :checked="String(answers[q.id]) === String(j)" @change="answers[q.id] = String(j)" /><span><span class="badge gray" style="margin-right:8px">{{ letters[j] }}</span>{{ o }}</span></label>
            </div>
            <textarea v-else-if="q.type === 'text'" v-model="answers[q.id]" class="textarea" placeholder="用自己的话写，两三句即可"></textarea>
            <input v-else v-model="answers[q.id]" class="input" :placeholder="`填一个数字（单位：${q.unit}）`" style="max-width:260px" />
          </div>
        </div>
        <div class="row-between mt-16">
          <span class="muted small">还有 {{ missing }} 题未答 · 开始于 {{ fmtTime(current.startedAt) }}</span>
          <button class="btn btn-primary" :disabled="missing > 0 || busy" @click="submit"><span v-if="busy" class="spin"></span><Icon v-else name="send" :size="14" />提交答辩</button>
        </div>
      </div>
    </div>
    <div class="col">
      <div class="note danger"><Icon name="lock" :size="18" class="ico" /><div><b>这是一次脱离 AI 的作答。</b>Agent 面板不可用，后端也会拒绝委托请求。</div></div>
      <div class="card card-pad small">
        <div class="card-title mb-8">评分看什么</div>
        <p class="muted">开放题按要点逐条核对；数值题看是否按新条件重新估算；选择题看动作是否守住约束。提交后你能看到每一题的要点命中情况。</p>
      </div>
    </div>
  </div>

  <div v-else-if="ev" class="col">
    <div class="card accent card-pad">
      <div class="row-between"><div><div class="card-title mb-8">答辩评分 · {{ current.scenarioTitle }}</div><h2 style="font-size:26px">综合水平：{{ ev.levelLabel }}</h2><p class="muted mt-8">{{ ev.feedback }}</p></div><div class="center"><div class="big-number">{{ ev.overall }}</div><div class="muted small">四级量规综合分</div></div></div>
    </div>
    <div class="grid grid-4">
      <div v-for="d in ev.dimensions" :key="d.code" class="kpi">
        <div class="label">{{ d.name }}<span class="muted"> · 权重 {{ d.weight }}%</span></div>
        <div class="value" :class="tone(d.level)">{{ d.level }}<small>/ 4 级</small></div>
        <div class="foot"><b>{{ d.levelLabel }}</b> · {{ d.descriptor }}</div>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><h3>逐题要点核对</h3><span class="badge">本地评分器 {{ ev.gradedBy }}</span></div>
      <div class="card-body stack">
        <div v-for="q in ev.questions" :key="q.id" class="q">
          <div class="row-between"><b>{{ q.title }}</b><span class="badge" :class="q.score >= 0.85 ? 'green' : q.score >= 0.45 ? 'orange' : 'red'">{{ Math.round(q.score * 100) }}%</span></div>
          <div class="quote mt-8 small">{{ q.answer || '未作答' }}</div>
          <div v-if="q.keyPoints" class="tag-row mt-8"><span v-for="k in q.keyPoints" :key="k.point" class="chip" :style="k.hit ? 'border-color:#bfe3cf;background:var(--ok-soft);color:var(--ok)' : 'border-color:#f0c4bf;background:var(--danger-soft);color:var(--danger)'"><Icon :name="k.hit ? 'check' : 'x'" :size="12" />{{ k.point }}</span></div>
          <div v-if="q.note" class="muted small mt-8">{{ q.note }}<template v-if="q.type === 'number'"> · 基准估算 {{ Number(q.expected).toLocaleString() }}</template><template v-if="q.type === 'choice' && q.score < 1"> · 正确选项：{{ letters[q.correct] }}</template></div>
        </div>
      </div>
    </div>
    <div v-if="current.status === 'evaluated'" class="note info"><Icon name="clock" :size="18" class="ico" /><div>评分已生成，等待教师复核并签发能力凭证。教师可以逐维调整水平等级。</div></div>
    <div v-else class="note ok"><Icon name="award" :size="18" class="ico" /><div><b>教师已签发能力凭证。</b><RouterLink to="/profile" class="link">到能力档案查看</RouterLink></div></div>
  </div>
</template>

<style scoped>
.q { padding: 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface-2); }
</style>
