<script setup>
import { inject, computed } from 'vue';
import { relTime } from '../../../format.js';

const ctx = inject('ctx');
const { project, theme, timeline, latestRuns } = ctx;
const runs = computed(() => project.value.latestRuns || []);
// 时间线里的事件类型 → 中文标签（未知类型原样显示，便于发现新类型）
const TYPE = {
  hypothesis: '提出假设', hypothesis_created: '提出假设', delegation: '委托 Agent', agent_verdict: '裁决', agent_task_done: 'Agent 产出已处理',
  plan: '保存方案', plan_created: '制定方案', plan_revised: '修订方案', run: '运行沙盘', sandbox_run: '运行沙盘',
  submission: '提交作品', submission_returned: '作品被退回', submission_passed: '评审通过', defense_started: '开始答辩', defense_submitted: '答辩提交',
  defense_signed: '签发凭证', micro_task: '微任务', task_done: '完成任务', claim: '领取挑战',
};
const typeLabel = (t) => TYPE[t] || String(t || '').replace(/_/g, ' ');
</script>

<template>
  <div class="grid cols-2-1">
    <div class="col">
      <div class="card card-pad">
        <div class="card-title mb-8">这个挑战</div>
        <p style="font-size: 14.5px; line-height: 1.75">{{ project.challenge.brief }}</p>
        <div class="divider"></div>
        <div class="card-title mb-8">你要做到</div>
        <p class="mb-12">{{ project.challenge.goal }}</p>
        <div class="tag-row">
          <span v-for="k in theme.constraints" :key="k.code" class="chip"><Icon name="target" :size="13" />{{ k.label }}</span>
        </div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h3>当前方案</h3><RouterLink v-if="project.currentPlan" :to="`/projects/${project.id}/plan`" class="link small">查看版本</RouterLink></div>
          <div class="card-body">
            <template v-if="project.currentPlan">
              <div class="row"><span class="badge accent">v{{ project.currentPlan.versionNo }}</span><b>{{ project.currentPlan.title }}</b></div>
              <p class="muted small mt-8">{{ project.currentPlan.summary }}</p>
            </template>
            <div v-else class="muted small">还没有方案。到「方案版本」把调好的参数固定下来。</div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>过程数据</h3></div>
          <div class="card-body grid grid-2" style="gap:10px">
            <div><div class="big-number">{{ project.hypothesisCount }}</div><div class="muted small">条假设</div></div>
            <div><div class="big-number">{{ project.delegationCount }}</div><div class="muted small">次委托 Agent</div></div>
            <div><div class="big-number">{{ project.decisionCount }}</div><div class="muted small">个关键判断</div></div>
            <div><div class="big-number">{{ project.runCount }}</div><div class="muted small">次沙盘运行</div></div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>三个情境的最近一次运行</h3><RouterLink :to="`/projects/${project.id}/sandbox`" class="link small">去沙盘</RouterLink></div>
        <div class="card-body">
          <div v-if="!runs.length" class="muted small center" style="padding:12px">还没跑过。先在沙盘里运行一次现状参数，看看基线长什么样。</div>
          <div v-else class="grid grid-3">
            <div v-for="r in runs" :key="r.id" class="run-card" :class="r.passed ? 'ok' : 'bad'">
              <div class="row-between"><b>{{ r.scenarioName }}</b><span class="badge" :class="r.passed ? 'green' : 'red'">{{ r.passed ? '全部满足' : r.failedLabels.length + ' 条未满足' }}</span></div>
              <div class="small mt-8">{{ theme.wasteLabel }}减少 <b>{{ r.metrics.wasteReductionPct }}%</b> · {{ theme.waitLabel }} <b>{{ r.metrics.avgWaitMin }}</b> 分钟 · {{ theme.unservedLabel }} <b>{{ r.metrics.unservedPct }}%</b></div>
              <div v-if="r.failedLabels.length" class="muted small mt-8">未满足：{{ r.failedLabels.join('；') }}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>我的假设</h3><RouterLink :to="`/projects/${project.id}/collaborate`" class="link small">去写</RouterLink></div>
        <div class="card-body">
          <div v-if="!project.hypotheses.length" class="muted small">还没有假设。工作从一句"我认为…因为…"开始。</div>
          <div v-for="h in project.hypotheses" :key="h.id" class="hyp"><Icon name="chat" :size="15" style="color:var(--accent)" /><div><div>{{ h.text }}</div><div v-if="h.metric" class="muted small">指标：{{ h.metric }}</div></div></div>
        </div>
      </div>
    </div>

    <div class="col">
      <div class="card">
        <div class="card-head"><h3>合成数据速览</h3><span class="badge">合成数据</span></div>
        <div class="card-body small">
          <div class="kv mb-12"><span class="k">现状{{ theme.wasteLabel }}</span><span>每周 {{ Number(theme.baseline.metrics.waste).toLocaleString() }} {{ theme.unit }}</span><span class="k">现状{{ theme.waitLabel }}</span><span>{{ theme.baseline.metrics.avgWaitMin }} 分钟</span><span class="k">现状未服务</span><span>{{ theme.baseline.metrics.unservedPct }}%</span></div>
          <div class="stack" style="gap:6px"><div v-for="f in theme.dataset.facts" :key="f.id" class="fact"><b>{{ f.title }}</b><span class="muted">{{ f.detail }}</span></div></div>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h3>过程记录</h3><span class="muted small">{{ timeline.length }} 条</span></div>
        <div class="card-body scroll-y" style="max-height:520px">
          <div v-if="!timeline.length" class="muted small">还没有记录。</div>
          <div v-else class="tl">
            <div v-for="(e, i) in [...timeline].reverse()" :key="e.id + i" class="tl-item" :class="e.aiInvolved ? 'ai' : 'me'">
              <div class="t">{{ relTime(e.at) }} · {{ typeLabel(e.type) }}<span v-if="e.aiInvolved"> · 涉及 AI</span></div>
              <div class="h">{{ e.title }}</div>
              <div class="d">{{ e.detail }}</div>
              <div v-if="e.reasoning" class="d muted">{{ e.type === 'delegation' ? '' : '理由：' }}{{ e.reasoning }}</div>
              <div v-if="e.evidence && e.evidence.length" class="row mt-8"><span v-for="ev in e.evidence" :key="ev.id" class="basis run">{{ ev.scenarioName }} · {{ ev.passed ? '满足约束' : '未满足' }}</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.run-card { padding: 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface-2); }
.run-card.ok { border-color: #bfe3cf; background: var(--ok-soft); }
.run-card.bad { border-color: #f0c4bf; background: var(--danger-soft); }
.hyp { display: flex; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--border); }
.hyp:last-child { border-bottom: none; }
.fact { display: flex; flex-direction: column; }
</style>
