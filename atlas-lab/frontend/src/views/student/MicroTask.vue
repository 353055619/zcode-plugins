<script setup>
// 教师针对某个误区下发的微任务：一道情境题，答对才算完成。
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { get, post, toast } from '../../api.js';
import { fmtTime } from '../../format.js';

const route = useRoute();
const router = useRouter();
const m = ref(null);
const picked = ref(undefined);
const note = ref('');
const result = ref(null);
const busy = ref(false);
const letters = ['A', 'B', 'C', 'D'];

async function load() { m.value = await get(`/api/assess/micro-tasks/${route.params.id}`); }
async function submit() {
  busy.value = true;
  try {
    result.value = await post(`/api/assess/micro-tasks/${m.value.id}/complete`, { optionIndex: picked.value, note: note.value });
    if (result.value.correct) toast('微任务完成，这个误区标记为已干预', 'ok');
  } finally { busy.value = false; }
}
onMounted(load);
</script>

<template>
  <div class="page" v-if="m">
    <div class="page-head">
      <div><div class="row mb-8"><DictBadge type="task.kind" code="micro" /><DictBadge type="misconception" :code="m.code" /></div><h1>{{ m.title }}</h1><div class="sub">教师下发 · 约 1 分钟 · 收到于 {{ fmtTime(m.createdAt) }}</div></div>
    </div>
    <div class="grid cols-2-1">
      <div class="card">
        <div class="card-body">
          <div v-if="m.intervention" class="quote mb-16">{{ m.intervention.taskText }}</div>
          <p class="stem">{{ m.intervention.question }}</p>
          <div class="stack">
            <label v-for="(o, i) in m.intervention.options" :key="i" class="radio" :class="{ on: picked === i }">
              <input type="radio" name="opt" :checked="picked === i" :disabled="result && result.correct" @change="picked = i" />
              <span><span class="badge gray" style="margin-right:8px">{{ letters[i] }}</span>{{ o }}</span>
            </label>
          </div>
          <div class="field mt-16"><label>一句话说说你为什么这样选（可选）</label><textarea v-model="note" class="textarea" placeholder="写下你的理由，教师能看到" :disabled="result && result.correct"></textarea></div>
          <div v-if="result" class="note mt-16" :class="result.correct ? 'ok' : 'warn'">
            <Icon :name="result.correct ? 'check' : 'alert'" :size="18" class="ico" />
            <div><b>{{ result.correct ? '答对了。' : '还不对，再想想。' }}</b>{{ result.correct ? result.explain : '换个思路再选一次，教师给的题目通常在考"先验证再下结论"。' }}</div>
          </div>
          <div class="row mt-16">
            <button v-if="!(result && result.correct)" class="btn btn-primary" :disabled="picked === undefined || busy" @click="submit"><span v-if="busy" class="spin"></span>提交答案</button>
            <RouterLink v-else to="/today" class="btn btn-primary">回到今日任务<Icon name="arrow-right" :size="15" /></RouterLink>
            <span v-if="m.attempts > 1 && !(result && result.correct)" class="muted small">已尝试 {{ m.attempts }} 次</span>
          </div>
        </div>
      </div>
      <div class="card card-pad">
        <div class="card-title mb-8">为什么会有这道题</div>
        <p class="small muted">教师从班级的学情数据里发现你在项目里有「<DictBadge type="misconception" :code="m.code" plain />」的判断习惯，用一道短题帮你换一个角度看。它不计入成绩，只记入能力档案的过程数据。</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stem { font-size: 16px; font-weight: 600; margin-bottom: 14px; line-height: 1.7; }
</style>
