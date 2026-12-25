<script setup>
// 提交作品与证据：必须附当前方案版本的运行记录；教师退回后修改重交；通过后进入答辩。
import { ref, computed, inject, watch } from 'vue';
import { get, post, toast } from '../../../api.js';
import { fmtTime } from '../../../format.js';
import { useRouter } from 'vue-router';

const ctx = inject('ctx');
const router = useRouter();
const { project, theme, runs, submissions, defenses, canEdit, loadAll } = ctx;
const note = ref('');
const evidence = ref([]);
const busy = ref(false);
const reviewDetail = ref(null);
const subs = computed(() => [...submissions.value].sort((a, b) => b.submittedAt - a.submittedAt));
const candidates = computed(() => runs.value.filter((r) => project.value.currentPlan && r.planId === project.value.currentPlan.id).sort((a, b) => b.createdAt - a.createdAt));
const lastReturned = computed(() => [...submissions.value].sort((a, b) => b.round - a.round).find((s) => s.status === 'returned'));
const defense = computed(() => [...(defenses.value || [])].sort((a, b) => b.startedAt - a.startedAt).find((d) => ['in_progress', 'evaluated', 'issued'].includes(d.status)));
const canSubmit = computed(() => ['active', 'returned'].includes(project.value.status));
// 列表项里没有题目和评分明细，进入页面时取一次完整答辩
const defenseDetail = ref(null);
watch(defense, async (d) => {
  defenseDetail.value = d;
  if (d) { try { defenseDetail.value = await get(`/api/assess/defenses/${d.id}`, { silent: true }); } catch { /* 明细取不到时至少展示列表项 */ } }
}, { immediate: true });
const STATUS = { pending: ['orange', '待评审'], returned: ['red', '已退回'], passed: ['green', '评审通过'] };

async function submit() {
  busy.value = true;
  try {
    await post('/api/assess/submissions', { projectId: project.value.id, planId: project.value.currentPlan.id, evidenceRunIds: evidence.value, note: note.value });
    toast('作品已提交，等待教师评审', 'ok');
    note.value = ''; evidence.value = [];
    await loadAll();
  } finally { busy.value = false; }
}
async function openReview(s) { reviewDetail.value = await get(`/api/assess/submissions/${s.id}`); }
async function startDefense() {
  busy.value = true;
  try {
    const d = await post('/api/assess/defenses/start', { projectId: project.value.id });
    router.push(`/defense/${d.id}`);
  } finally { busy.value = false; }
}
</script>

<template>
  <div class="grid cols-2-1">
    <div class="col">
      <div v-if="canSubmit" class="card">
        <div class="card-head"><h3>{{ subs.length ? '重新提交作品' : '提交作品与证据' }}</h3><DictBadge type="project.status" :code="project.status" /></div>
        <div class="card-body stack">
          <div v-if="lastReturned && project.status === 'returned'" class="note danger"><Icon name="alert" :size="18" class="ico" /><div><b>教师退回了第 {{ lastReturned.round }} 次提交：</b>{{ lastReturned.reviewNote }}<div class="muted small mt-8">{{ lastReturned.reviewedByName }} · {{ fmtTime(lastReturned.reviewedAt) }}</div></div></div>
          <div v-if="!project.currentPlan" class="note warn"><Icon name="info" :size="16" class="ico" /><div>还没有方案版本。先到「方案版本」保存一版。</div></div>
          <template v-else>
            <div class="kv"><span class="k">提交方案</span><span><span class="badge accent">v{{ project.currentPlan.versionNo }}</span> {{ project.currentPlan.title }}</span><span class="k">说明</span><span class="small">{{ project.currentPlan.summary }}</span></div>
            <div class="field"><label>附沙盘证据 <span class="badge red">至少一条</span></label>
              <div v-if="!candidates.length" class="muted small">当前方案版本还没有运行记录。到沙盘里用这版参数运行并保存（运行时选择该版本）。</div>
              <div v-else class="stack">
                <label v-for="r in candidates" :key="r.id" class="check"><input type="checkbox" :value="r.id" v-model="evidence" /><span>{{ r.label || '未命名' }} · {{ r.scenarioName }} <span class="badge" :class="r.passed ? 'green' : 'red'">{{ r.passed ? '满足约束' : '未满足' }}</span> <span class="muted small">{{ r.metrics.wasteReductionPct }}% · {{ fmtTime(r.createdAt) }}</span></span></label>
              </div>
            </div>
            <div class="field"><label>给教师的话（可选）</label><textarea v-model="note" class="textarea" placeholder="你的方案最想让人看到什么？哪次判断最难？"></textarea></div>
            <div><button class="btn btn-primary" :disabled="busy || !evidence.length" @click="submit"><span v-if="busy" class="spin"></span><Icon v-else name="send" :size="14" />提交给教师</button></div>
          </template>
        </div>
      </div>

      <div v-else-if="project.status === 'submitted'" class="note info"><Icon name="clock" :size="18" class="ico" /><div>作品已提交，等待教师评审。评审结果会出现在这里和今日任务里。</div></div>

      <div class="card">
        <div class="card-head"><h3>提交历史</h3><span class="muted small">{{ subs.length }} 次</span></div>
        <div class="table-wrap" style="border:none">
          <table class="table" v-if="subs.length">
            <thead><tr><th>轮次</th><th>方案</th><th>证据</th><th>状态</th><th>教师意见</th><th>时间</th></tr></thead>
            <tbody><tr v-for="s in subs" :key="s.id" class="click" @click="openReview(s)"><td class="nowrap">第 {{ s.round }} 次</td><td>v{{ s.versionNo }} {{ s.planTitle }}</td><td>{{ s.evidence?.length || 0 }} 条</td><td><span class="badge" :class="STATUS[s.status][0]">{{ STATUS[s.status][1] }}</span></td><td class="small">{{ s.reviewNote || '—' }}</td><td class="muted small nowrap">{{ fmtTime(s.submittedAt) }}</td></tr></tbody>
          </table>
          <div v-else class="card-body muted small">还没有提交过。</div>
        </div>
      </div>
    </div>

    <div class="col">
      <!-- 侧栏只放摘要与入口；作答和逐题评分在独立答辩页里，宽度才够 -->
      <div v-if="!defense" class="card">
        <div class="card-head"><h3>新情境答辩</h3><span class="badge red"><Icon name="lock" :size="12" />AI 关闭</span></div>
        <div class="card-body">
          <p class="small">你会拿到一个没见过的新情境，由你独立拆解前提、做出取舍。提交后系统按量规逐维评分，教师复核后签发能力凭证。</p>
          <button class="btn btn-primary" :disabled="busy || !canEdit || project.status !== 'reviewed'" @click="startDefense"><span v-if="busy" class="spin"></span><Icon v-else name="shield" :size="15" />开始答辩</button>
          <div v-if="project.status !== 'reviewed'" class="muted small mt-8">作品通过教师评审后才能开始答辩。</div>
        </div>
      </div>

      <div v-else-if="defense.status === 'in_progress'" class="card">
        <div class="card-head"><h3>答辩进行中</h3><DictBadge type="defense.scenario" :code="defense.scenario" /></div>
        <div class="card-body">
          <p class="small">{{ defense.brief }}</p>
          <RouterLink :to="`/defense/${defense.id}`" class="btn btn-primary"><Icon name="edit" :size="15" />继续作答</RouterLink>
          <div class="muted small mt-8">答辩期间 AI 辅助全部关闭，可以随时回来接着写。</div>
        </div>
      </div>

      <div v-else class="card">
        <div class="card-head"><h3>答辩结果</h3><DictBadge type="defense.scenario" :code="defense.scenario" /></div>
        <div class="card-body">
          <div class="row-between"><div><div class="muted small">综合水平</div><h2>{{ defense.levelLabel }}</h2></div><div class="center"><div class="big-number">{{ defense.overall }}</div><div class="muted small">四级量规</div></div></div>
          <div v-if="defenseDetail && defenseDetail.evaluation" class="stack mt-12">
            <div v-for="d in defenseDetail.evaluation.dimensions" :key="d.code" class="row-between small"><span>{{ d.name }}</span><b>{{ d.level }} 级 · {{ d.levelLabel }}</b></div>
          </div>
          <div class="note mt-12" :class="defense.status === 'issued' ? 'ok' : 'info'"><Icon :name="defense.status === 'issued' ? 'award' : 'clock'" :size="16" class="ico" /><div>{{ defense.status === 'issued' ? '教师已签发能力凭证，可在能力档案查看。' : '评分已生成，等待教师复核并签发凭证。' }}</div></div>
          <RouterLink :to="`/defense/${defense.id}`" class="btn mt-12">查看逐题评分</RouterLink>
        </div>
      </div>
    </div>

    <Modal :open="!!reviewDetail" title="提交详情" wide @close="reviewDetail = null">
      <template v-if="reviewDetail">
        <div class="kv mb-16"><span class="k">状态</span><span><span class="badge" :class="STATUS[reviewDetail.status][0]">{{ STATUS[reviewDetail.status][1] }}</span></span><span class="k">说明</span><span>{{ reviewDetail.note || '—' }}</span><span class="k">教师意见</span><span>{{ reviewDetail.reviewNote || '—' }}</span></div>
        <table class="table"><thead><tr><th>情境</th><th>备注</th><th>运行编号</th></tr></thead><tbody><tr v-for="e in reviewDetail.evidence" :key="e.runId"><td>{{ theme.scenarios.find((s) => s.code === e.scenario)?.name || e.scenario }}</td><td>{{ e.label || '未命名' }}</td><td class="mono small muted">{{ e.runId }}</td></tr></tbody></table>
      </template>
    </Modal>
  </div>
</template>
