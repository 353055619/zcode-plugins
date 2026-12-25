<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { get, post, toast } from '../api.js';
import { isStudent } from '../store.js';

const route = useRoute();
const router = useRouter();
const c = ref(null);
const busy = ref(false);
const ds = computed(() => (c.value && c.value.datasetSummary) || { slots: [] });

async function load() { c.value = await get(`/api/learn/challenges/${route.params.id}`); }
async function claim() {
  busy.value = true;
  try {
    const d = await post('/api/learn/projects/claim', { challengeId: c.value.id });
    const diag = d.tasks.find((t) => t.kind === 'diagnostic');
    toast('已领取，先做起点诊断', 'ok');
    router.push(diag && diag.link.diagnosticId ? `/diagnostic/${diag.link.diagnosticId}` : `/projects/${d.id}`);
  } finally { busy.value = false; }
}
onMounted(load);
</script>

<template>
  <div class="page" v-if="c">
    <div class="page-head">
      <div>
        <div class="row mb-8"><DictBadge type="challenge.theme" :code="c.theme" /><DictBadge type="challenge.level" :code="c.difficulty" /><DictBadge type="challenge.status" :code="c.status" /></div>
        <h1>{{ c.title }}</h1>
        <div class="sub">{{ c.themeTagline }}</div>
      </div>
      <button v-if="isStudent && !c.myProjectId" class="btn btn-primary btn-lg" :disabled="busy" @click="claim"><Icon name="plus" :size="16" />领取挑战</button>
      <RouterLink v-else-if="isStudent" :to="`/projects/${c.myProjectId}`" class="btn btn-primary">继续项目</RouterLink>
    </div>

    <div class="grid cols-2-1">
      <div class="col">
        <div class="card card-pad"><div class="card-title mb-8">挑战背景</div><p style="font-size:15px;line-height:1.75">{{ c.brief }}</p></div>
        <div class="card card-pad">
          <div class="card-title mb-8">你要做到</div>
          <p class="mb-12">{{ c.goal }}</p>
          <div class="card-title mb-8">五条约束（沙盘会逐条判定）</div>
          <div class="stack">
            <div v-for="k in c.constraints" :key="k.code" class="row"><Icon name="target" :size="15" style="color:var(--accent)" /><span>{{ k.label }}</span></div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>评价量规</h3><span v-if="c.rubric" class="badge accent">{{ c.rubric.name }}</span></div>
          <div class="card-body" v-if="c.rubric">
            <div class="grid grid-2">
              <div v-for="d in c.rubric.dimensions" :key="d.code" class="dim">
                <div class="row-between"><b>{{ d.name }}</b><span class="muted small">权重 {{ d.weight }}%</span></div>
                <div class="muted small">{{ d.desc }}</div>
              </div>
            </div>
          </div>
          <div v-else class="card-body muted small">{{ c.rubricWarning || '未配置量规' }}</div>
        </div>
      </div>

      <div class="col">
        <div class="card">
          <div class="card-head"><h3>三个情境</h3></div>
          <div class="card-body stack">
            <div v-for="(s, i) in c.scenarios" :key="s.code" class="scn">
              <span class="badge" :class="i === 0 ? 'green' : i === 1 ? 'red' : 'orange'">{{ s.name }}</span>
              <div class="muted small mt-8">{{ s.description }}</div>
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>合成客流数据</h3><span class="badge">合成数据</span></div>
          <div class="card-body">
            <p class="muted small mb-12">日均 {{ ds.avgPerDay?.toLocaleString() }} 人次{{ c.unit ? '，以「' + c.unit + '」计量' : '' }}。近 4 周的客流曲线如下，备餐与成本数据在沙盘里。</p>
            <table class="table"><thead><tr><th>时段</th><th class="tr">日均人次</th><th class="tr">占比</th></tr></thead>
              <tbody><tr v-for="s in ds.slots" :key="s.slot"><td class="mono">{{ s.slot }}</td><td class="tr num">{{ Number(s.avgPerDay).toLocaleString() }}</td><td class="tr num">{{ Math.round(s.share * 100) }}%</td></tr></tbody></table>
          </div>
        </div>
        <div class="note info"><Icon name="info" :size="16" class="ico" /><div>领取后，系统会先用 5 道题摸清你的起点，再为你生成个性化学习计划。</div></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dim { padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-2); }
.scn { padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; }
</style>
