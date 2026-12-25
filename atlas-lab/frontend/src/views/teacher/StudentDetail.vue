<script setup>
// 学生回放：能力档案 + 每个项目的完整过程时间线 + 诊断、提交、答辩记录。
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { get } from '../../api.js';
import { fmtTime, relTime } from '../../format.js';

const route = useRoute();
const d = ref(null);
const openProject = ref('');
const radar = computed(() => d.value ? { axes: d.value.dimensions.map((x) => x.name), series: [{ name: '起点', color: '#9aa2b2', values: d.value.dimensions.map((x) => x.pre ?? 0) }, { name: '现在', color: '#0f7b6c', values: d.value.dimensions.map((x) => x.post ?? 0) }] } : null);
const LABEL = { hypothesis: '提出假设', delegation: '委托 Agent', agent_verdict: '裁决', plan_created: '方案', run: '沙盘运行' };
const DIM = { framing: '问题界定', evidence: '证据推理', tradeoff: '约束权衡', transfer: '迁移应用' };
const STATUS = { pending: '待评审', returned: '已退回', passed: '评审通过' };
async function load() {
  d.value = await get(`/api/assess/students/${route.params.id}`);
  if (!openProject.value && d.value.timelines.length) openProject.value = d.value.timelines[0].projectId;
}
watch(() => route.params.id, load);
onMounted(load);
</script>

<template>
  <div class="page" v-if="d">
    <div class="page-head">
      <div><div class="row mb-8"><RouterLink to="/teaching/students" class="link small">学生画像</RouterLink><span class="muted">/</span></div><h1>{{ d.credentials[0]?.studentName || route.params.id }} 的学习画像</h1><div class="sub">所有内容来自学生的真实操作记录</div></div>
      <span v-if="d.levelLabel" class="badge accent" style="height:28px;font-size:13px">综合水平：{{ d.levelLabel }}</span>
    </div>

    <div class="grid cols-1-2 mb-16">
      <div class="card card-pad center"><Radar v-if="radar" v-bind="radar" :size="280" /><div class="row mt-8" style="justify-content:center"><span class="small muted"><span class="dot" style="background:#9aa2b2;margin-right:6px"></span>起点诊断</span><span class="small muted"><span class="dot" style="background:#0f7b6c;margin-right:6px"></span>现在</span></div></div>
      <div class="grid grid-2">
        <div v-for="x in d.dimensions" :key="x.code" class="card card-pad">
          <div class="row-between"><b>{{ x.name }}</b><span v-if="x.levelLabel" class="badge" :class="x.level >= 3 ? 'green' : 'orange'">{{ x.level }} 级 · {{ x.levelLabel }}</span></div>
          <div class="row mt-8" style="gap:6px"><span class="muted small">起点</span><b>{{ x.pre ?? '—' }}</b><Icon name="arrow-right" :size="14" class="muted" /><span class="muted small">现在</span><b :style="x.growth > 0 ? 'color:var(--ok)' : ''">{{ x.post ?? '—' }}</b></div>
          <div class="muted small mt-8">带数字的假设、附证据的裁决等过程数据：{{ x.process === null ? '暂无' : Math.round(x.process) }}</div>
        </div>
      </div>
    </div>

    <div class="grid grid-2 mb-16">
      <div class="card"><div class="card-head"><h3>起点诊断</h3></div><div class="card-body stack">
        <div v-for="g in d.diagnostics" :key="g.id" class="row-between"><span class="small">{{ g.challengeTitle }}</span><span class="tag-row"><span v-for="(s, k) in g.scores || {}" :key="k" class="badge" :class="s >= 1 ? 'green' : 'orange'">{{ DIM[k] }} {{ s >= 1 ? '稳' : '弱' }}</span></span></div>
        <div v-if="!d.diagnostics.length" class="muted small">未做诊断</div>
      </div></div>
      <div class="card"><div class="card-head"><h3>凭证与答辩</h3></div><div class="card-body stack">
        <div v-for="c in d.credentials" :key="c.id" class="row-between"><span>{{ c.challengeTitle }} · {{ c.level }}</span><span class="badge gray mono">{{ c.code }}</span></div>
        <div v-for="f in d.defenses" :key="f.id" class="row-between small"><span>答辩 · {{ f.scenarioTitle }}</span><span class="badge" :class="f.status === 'issued' ? 'green' : 'blue'">{{ { in_progress: '进行中', evaluated: '待签发', issued: '已签发' }[f.status] }}{{ f.overall ? ' · ' + f.overall : '' }}</span></div>
        <div v-if="!d.defenses.length" class="muted small">未参加答辩</div>
      </div></div>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>过程回放</h3>
        <div class="row">
          <button v-for="t in d.timelines" :key="t.projectId" class="btn btn-sm" :class="{ 'btn-primary': openProject === t.projectId }" @click="openProject = t.projectId">{{ t.challengeTitle }}<span v-if="t.events.length" class="badge gray" style="margin-left:6px">{{ t.events.length }}</span></button>
        </div>
      </div>
      <div class="card-body">
        <div v-if="!d.timelines.length" class="muted small">这个学生还没有项目。</div>
        <div v-for="t in d.timelines" :key="t.projectId" v-show="openProject === t.projectId">
          <div class="row mb-12"><DictBadge type="project.status" :code="t.status" /><span class="muted small">{{ t.events.length }} 条记录，从领取到现在的每一步</span></div>
          <div class="grid cols-2-1">
            <div class="tl">
              <div v-for="(e, i) in t.events" :key="e.id + i" class="tl-item" :class="e.aiInvolved ? 'ai' : 'me'">
                <div class="t">{{ fmtTime(e.at) }} · {{ LABEL[e.type] || e.type }}<template v-if="e.aiInvolved"> · 涉及 AI</template></div>
                <div class="h">{{ e.title }}</div>
                <div class="d">{{ e.detail }}</div>
                <div v-if="e.reasoning" class="d">{{ e.type === 'delegation' ? '' : '理由：' }}{{ e.reasoning }}</div>
                <div v-if="e.evidence?.length" class="row mt-8"><span v-for="ev in e.evidence" :key="ev.id" class="basis run">{{ ev.scenarioName }} · {{ ev.passed ? '满足约束' : '未满足' }}</span></div>
              </div>
            </div>
            <div class="col">
              <div class="card card-pad small"><div class="card-title mb-8">提交记录</div>
                <div v-for="s in d.submissions.filter((x) => x.projectId === t.projectId)" :key="s.id" class="mb-12"><div class="row-between"><span>第 {{ s.round }} 次 · v{{ s.versionNo }}</span><span class="badge" :class="s.status === 'passed' ? 'green' : s.status === 'returned' ? 'red' : 'orange'">{{ STATUS[s.status] }}</span></div><div v-if="s.reviewNote" class="muted mt-8">{{ s.reviewNote }}</div></div>
                <div v-if="!d.submissions.some((x) => x.projectId === t.projectId)" class="muted">未提交</div>
              </div>
              <div class="card card-pad small"><div class="card-title mb-8">误区</div>
                <div v-for="m in d.misconceptions" :key="m.code" class="row-between"><DictBadge type="misconception" :code="m.code" /><span class="badge" :class="m.active ? 'orange' : 'green'">{{ m.active ? '仍在' : '已干预' }}</span></div>
                <div v-if="!d.misconceptions.length" class="muted">未识别到</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
