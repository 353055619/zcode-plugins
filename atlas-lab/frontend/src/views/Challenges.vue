<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { get, post, toast } from '../api.js';
import { isStudent, isTeacher } from '../store.js';
import { relTime } from '../format.js';
import { dictItems } from '../store.js';

const router = useRouter();
const list = ref([]);
const loading = ref(true);
const theme = ref('');
const themes = dictItems('challenge.theme');

async function load() {
  loading.value = true;
  try { list.value = await get(`/api/learn/challenges${theme.value ? '?theme=' + theme.value : ''}`); } finally { loading.value = false; }
}
async function claim(c) {
  const d = await post('/api/learn/projects/claim', { challengeId: c.id });
  const diag = d.tasks.find((t) => t.kind === 'diagnostic');
  toast(`已领取「${c.title}」，先花 3 分钟做起点诊断`, 'ok');
  router.push(diag && diag.link.diagnosticId ? `/diagnostic/${diag.link.diagnosticId}` : `/projects/${d.id}`);
}
onMounted(load);
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>挑战大厅</h1><div class="sub">每个挑战都是一个校园里的真实难题，配一套可运行的合成数据和约束。</div></div>
      <div class="row">
        <select v-model="theme" class="select" style="width:160px" @change="load"><option value="">全部主题</option><option v-for="t in themes" :key="t.code" :value="t.code">{{ t.label }}</option></select>
        <RouterLink v-if="isTeacher" to="/teaching/challenges" class="btn"><Icon name="edit" :size="15" />管理挑战</RouterLink>
      </div>
    </div>
    <div v-if="loading" class="grid grid-3"><div class="skeleton" style="height:220px" v-for="i in 3" :key="i"></div></div>
    <div v-else-if="!list.length" class="card"><Empty title="没有符合条件的挑战" /></div>
    <div v-else class="grid grid-3">
      <article v-for="c in list" :key="c.id" class="card hover challenge" :class="{ draft: c.status !== 'published' }">
        <div class="challenge-top" :class="c.theme">
          <div class="row-between">
            <DictBadge type="challenge.theme" :code="c.theme" plain class="theme-name" />
            <DictBadge type="challenge.level" :code="c.difficulty" />
          </div>
          <h2 class="mt-12">{{ c.title }}</h2>
          <p class="tagline">{{ c.themeTagline }}</p>
        </div>
        <div class="card-body">
          <p class="brief">{{ c.brief }}</p>
          <div class="row-between mt-12">
            <span class="muted small">{{ c.projectCount }} 人参与<template v-if="isTeacher"> · <DictBadge type="challenge.status" :code="c.status" /></template></span>
            <template v-if="isStudent">
              <button v-if="c.myProjectId" class="btn btn-sm" @click="router.push(`/projects/${c.myProjectId}`)">继续项目</button>
              <button v-else class="btn btn-primary btn-sm" @click="claim(c)"><Icon name="plus" :size="14" />领取挑战</button>
            </template>
          </div>
          <RouterLink :to="`/challenges/${c.id}`" class="link small mt-8">查看详情与数据</RouterLink>
        </div>
      </article>
    </div>
  </div>
</template>

<style scoped>
.challenge { display: flex; flex-direction: column; }
.challenge-top { padding: 16px 18px 14px; border-bottom: 1px solid var(--border); background: var(--surface-2); border-radius: 12px 12px 0 0; }
.challenge-top h2 { font-size: 17px; }
.tagline { color: var(--text-2); font-size: 13px; margin-top: 4px; }
.theme-name { font-weight: 650; color: var(--text-2); }
.brief { font-size: 13.5px; color: var(--text-2); display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.challenge.draft { opacity: 0.85; }
</style>
