<script setup>
// 个人能力档案：前测（起点诊断）→ 过程判断质量 → 后测（答辩评分），每项都能追溯到证据。
import { ref, computed, onMounted } from 'vue';
import { get, post, toast } from '../../api.js';
import { fmtTime, relTime, money } from '../../format.js';

const p = ref(null);
const radar = computed(() => p.value ? {
  axes: p.value.dimensions.map((d) => d.name),
  series: [
    { name: '起点诊断', color: '#9aa2b2', values: p.value.dimensions.map((d) => d.pre ?? 0) },
    { name: '答辩后', color: '#3452d6', values: p.value.dimensions.map((d) => d.post ?? 0) },
  ],
} : null);
const tone = (lv) => (lv >= 4 ? 'green' : lv === 3 ? 'blue' : lv === 2 ? 'orange' : 'red');
const stats = computed(() => p.value ? [
  ['关键判断', p.value.decisionStats.total, '其中涉及 AI ' + p.value.decisionStats.aiInvolved],
  ['带数字的假设', `${p.value.decisionStats.hypothesesWithNumber} / ${p.value.decisionStats.hypotheses}`, '可检验的假设比例'],
  ['附证据的裁决', `${p.value.decisionStats.verdictsWithEvidence} / ${p.value.decisionStats.verdicts}`, '采纳或驳回时给了沙盘证据'],
  ['全情境站得住的方案', `${p.value.decisionStats.plansRobust} / ${p.value.decisionStats.plans}`, '三情境都不破约束的版本'],
] : []);
async function claim(c) {
  const d = await post('/api/learn/projects/claim', { challengeId: c.id });
  toast(`已领取「${c.title}」`, 'ok');
  const diag = d.tasks.find((t) => t.kind === 'diagnostic');
  window.location.hash = diag && diag.link.diagnosticId ? `#/diagnostic/${diag.link.diagnosticId}` : `#/projects/${d.id}`;
}
onMounted(async () => { p.value = await get('/api/assess/profile'); });
</script>

<template>
  <div class="page" v-if="p">
    <div class="page-head">
      <div><h1>能力档案</h1><div class="sub">按「{{ p.rubricName }}」评估 · 前测来自起点诊断，后测由答辩评分、过程判断与起点综合而成</div></div>
      <span v-if="p.levelLabel" class="badge accent" style="height:28px;font-size:13px">综合水平：{{ p.levelLabel }}</span>
    </div>

    <div class="grid cols-1-2">
      <div class="card card-pad center">
        <Radar v-if="radar" v-bind="radar" :size="300" />
        <div class="row mt-8" style="justify-content:center"><span class="small muted"><span class="dot" style="background:#9aa2b2;margin-right:6px"></span>起点诊断</span><span class="small muted"><span class="dot" style="background:#3452d6;margin-right:6px"></span>答辩后</span></div>
        <div v-if="p.dimensions.some((d) => d.post === null)" class="muted small mt-8">完成一次答辩后，才会生成"答辩后"的曲线。</div>
      </div>
      <div class="grid grid-2">
        <div v-for="d in p.dimensions" :key="d.code" class="card card-pad">
          <div class="row-between"><b>{{ d.name }}</b><span v-if="d.levelLabel" class="badge" :class="tone(d.level)">{{ d.level }} 级 · {{ d.levelLabel }}</span></div>
          <div class="row mt-12" style="align-items:baseline; gap:6px">
            <span class="muted small">起点</span><span class="big-number" style="font-size:22px">{{ d.pre ?? '—' }}</span>
            <Icon name="arrow-right" :size="15" class="muted" />
            <span class="muted small">现在</span><span class="big-number" style="font-size:22px" :style="d.growth > 0 ? 'color:var(--ok)' : ''">{{ d.post ?? '—' }}</span>
            <span v-if="d.growth !== null" class="badge" :class="d.growth > 0 ? 'green' : d.growth < 0 ? 'red' : 'gray'">{{ d.growth > 0 ? '+' : '' }}{{ d.growth }}</span>
          </div>
          <div class="muted small mt-8">过程判断 {{ d.process === null ? '暂无数据' : Math.round(d.process) + ' 分' }} · 答辩 {{ d.defense === null ? '未参加' : Math.round(d.defense) + ' 分' }}</div>
          <div v-if="d.descriptor" class="quote small mt-8">{{ d.descriptor }}</div>
        </div>
      </div>
    </div>

    <div class="grid grid-4 mt-16">
      <Kpi v-for="s in stats" :key="s[0]" :label="s[0]" :value="s[1]" :foot="s[2]" />
    </div>

    <div class="grid grid-2 mt-16">
      <div class="card">
        <div class="card-head"><h3>能力凭证</h3><span class="muted small">{{ p.credentials.length }} 张</span></div>
        <div class="card-body">
          <div v-if="!p.credentials.length" class="muted small">还没有凭证。完成一次挑战并通过答辩后由教师签发。</div>
          <div v-for="c in p.credentials" :key="c.id" class="cred">
            <div class="row-between"><div><div class="row"><Icon name="award" :size="18" style="color:var(--warn)" /><b>{{ c.challengeTitle }}</b><span class="badge accent">{{ c.level }}</span></div><div class="muted small mt-8">{{ c.rubricName }} · 签发人 {{ c.issuedByName }} · {{ fmtTime(c.issuedAt) }}</div></div><span class="badge gray mono">{{ c.code }}</span></div>
            <div class="tag-row mt-8"><span v-for="d in c.scores" :key="d.code" class="chip">{{ d.name }} {{ d.level }} 级</span></div>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h3>被识别到的误区</h3><span class="muted small">{{ p.misconceptions.length }} 项</span></div>
        <div class="card-body stack">
          <div v-if="!p.misconceptions.length" class="muted small">目前没有从你的判断里识别到误区。</div>
          <div v-for="m in p.misconceptions" :key="m.code" class="row-between">
            <div><DictBadge type="misconception" :code="m.code" /><span class="muted small"> · 出现 {{ m.hitCount }} 次 · {{ relTime(m.lastSeen) }}</span><div class="muted small">{{ m.lastEvidence }}</div></div>
            <span class="badge" :class="m.active ? 'orange' : 'green'">{{ m.active ? '仍在' : '已通过微任务干预' }}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="card mt-16">
      <div class="card-head"><h3>下一个挑战</h3><span class="muted small">按你最弱的维度推荐</span></div>
      <div class="card-body grid grid-3">
        <div v-for="c in p.recommendations" :key="c.id" class="rec" :class="c.state">
          <div class="row-between"><DictBadge type="challenge.theme" :code="c.theme" /><span class="badge" :class="c.state === 'done' ? 'green' : c.state === 'active' ? 'orange' : 'accent'">{{ { done: '已完成', active: '进行中', available: '可领取' }[c.state] }}</span></div>
          <b class="mt-8">{{ c.title }}</b>
          <div class="small mt-8" style="color:var(--accent)">{{ c.reason }}</div>
          <button v-if="c.state === 'available'" class="btn btn-sm btn-primary mt-12" @click="claim(c)">领取</button>
          <RouterLink v-if="c.state === 'active' && c.myProjectId" :to="`/projects/${c.myProjectId}`" class="btn btn-sm mt-12">继续</RouterLink>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cred { padding: 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface-2); margin-bottom: 10px; }
.rec { display: flex; flex-direction: column; padding: 14px; border: 1px solid var(--border); border-radius: 10px; }
.rec.done { opacity: 0.6; }
.rec.active { border-color: #f3dcb2; background: var(--warn-soft); }
</style>
