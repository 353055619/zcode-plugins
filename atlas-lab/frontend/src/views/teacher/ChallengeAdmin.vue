<script setup>
// 挑战发布与 AI 使用边界：教师决定挑战内容，以及学生能委托哪些 Agent、委托多少次、裁决是否必须带证据。
import { ref, reactive, computed, onMounted } from 'vue';
import { get, post, put, toast } from '../../api.js';
import { fmtTime } from '../../format.js';
import { dictItems } from '../../store.js';

const list = ref([]);
const themes = ref([]);
const rubrics = ref([]);
const selectedId = ref('');
const form = reactive({});
const policy = reactive({});
const busy = ref(false);
const dirty = ref(false);
const selected = computed(() => list.value.find((c) => c.id === selectedId.value));
const isEdit = computed(() => !!form.id && !form.id.startsWith('new'));

async function load() {
  [list.value, themes.value, rubrics.value] = await Promise.all([get('/api/learn/challenges'), get('/api/learn/sandbox/themes'), get('/api/assess/rubrics')]);
  if (!selectedId.value && list.value.length) select(list.value[0]);
}
function select(c) {
  selectedId.value = c.id;
  Object.assign(form, { id: c.id, title: c.title, theme: c.theme, difficulty: c.difficulty, rubricId: c.rubricId, brief: c.brief, goal: c.goal, status: c.status, projectCount: c.projectCount });
  loadPolicy(c.id, c.title);
}
async function loadPolicy(id, title) {
  const p = await get(`/api/assess/ai-policies/${id}`);
  Object.assign(policy, p, { challengeTitle: title });
}
function create() {
  selectedId.value = 'new';
  Object.assign(form, { id: 'new', title: '', theme: themes.value[0]?.code, difficulty: dictItems('challenge.level')[0]?.code, rubricId: rubrics.value.find((r) => r.status === 'published')?.id, brief: '', goal: '', status: 'draft', projectCount: 0 });
  Object.assign(policy, { challengeId: 'new', allowResearcher: true, allowQuestioner: true, allowStrategist: true, maxDelegations: 20, requireEvidenceOnVerdict: false, notes: '', default: true });
}
async function save() {
  busy.value = true;
  try {
    const body = { title: form.title, theme: form.theme, difficulty: form.difficulty, rubricId: form.rubricId, brief: form.brief, goal: form.goal };
    const saved = isEdit.value ? await put(`/api/learn/challenges/${form.id}`, body) : await post('/api/learn/challenges', body);
    toast(isEdit.value ? '挑战已更新' : '挑战已创建为草稿', 'ok');
    await load();
    select(list.value.find((c) => c.id === saved.id));
  } finally { busy.value = false; }
}
async function act(action) {
  const c = await post(`/api/learn/challenges/${form.id}/${action}`);
  toast(action === 'publish' ? '挑战已发布，学生可以领取了' : '挑战已归档', 'ok');
  await load(); select(list.value.find((x) => x.id === c.id));
}
async function savePolicy() {
  if (form.id === 'new') return toast('先保存挑战，再设置 AI 使用边界', 'error');
  await put(`/api/assess/ai-policies/${form.id}`, policy);
  toast('AI 使用边界已保存，学生下一次委托就会按新边界执行', 'ok');
}
const themeName = (code) => themes.value.find((t) => t.code === code)?.name || code;
onMounted(load);
</script>

<template>
  <div class="page split">
    <div class="col">
      <div class="row-between"><h2>挑战</h2><button class="btn btn-primary btn-sm" @click="create"><Icon name="plus" :size="14" />新建挑战</button></div>
      <div class="card">
        <div v-for="c in list" :key="c.id" class="item" :class="{ on: c.id === selectedId }" @click="select(c)">
          <div class="row-between"><b>{{ c.title }}</b><DictBadge type="challenge.status" :code="c.status" /></div>
          <div class="row mt-8" style="gap:6px"><DictBadge type="challenge.theme" :code="c.theme" /><DictBadge type="challenge.level" :code="c.difficulty" /><span class="muted small">{{ c.projectCount }} 人参与</span></div>
        </div>
        <div v-if="selectedId === 'new'" class="item on"><div class="row-between"><b>新挑战（未保存）</b><span class="badge gray">草稿</span></div></div>
      </div>
    </div>

    <div class="col" v-if="selectedId">
      <div class="card">
        <div class="card-head"><h3>{{ isEdit ? '编辑挑战' : '新建挑战' }}</h3><span v-if="isEdit" class="muted small">最近更新 {{ fmtTime(selected?.updatedAt) }}</span></div>
        <form class="card-body stack" @submit.prevent="save">
          <div class="field"><label>标题</label><input v-model="form.title" class="input" placeholder="例如：食堂浪费减三成，排队不变长" /></div>
          <div class="grid grid-3">
            <div class="field"><label>沙盘主题</label><select v-model="form.theme" class="select"><option v-for="t in themes" :key="t.code" :value="t.code">{{ t.name }}</option></select></div>
            <div class="field"><label>难度</label><select v-model="form.difficulty" class="select"><option v-for="l in dictItems('challenge.level')" :key="l.code" :value="l.code">{{ l.label }}</option></select><span class="hint">选项来自工服数据字典</span></div>
            <div class="field"><label>评价量规</label><select v-model="form.rubricId" class="select"><option v-for="r in rubrics" :key="r.id" :value="r.id">{{ r.name }}{{ r.status === 'published' ? '' : '（未发布）' }}</option></select></div>
          </div>
          <div class="field"><label>挑战背景</label><textarea v-model="form.brief" class="textarea" rows="4"></textarea></div>
          <div class="field"><label>学生要做到</label><textarea v-model="form.goal" class="textarea" rows="2"></textarea></div>
          <div class="row">
            <button class="btn btn-primary" :disabled="busy || form.title.length < 4 || form.brief.length < 10"><span v-if="busy" class="spin"></span><Icon v-else name="check" :size="15" />保存</button>
            <template v-if="isEdit">
              <button v-if="form.status !== 'published'" type="button" class="btn" @click="act('publish')"><Icon name="send" :size="14" />发布</button>
              <button v-if="form.status !== 'archived'" type="button" class="btn" @click="act('archive')"><Icon name="box" :size="14" />归档</button>
            </template>
          </div>
          <div v-if="isEdit && form.status === 'draft'" class="note warn" style="font-size:12.5px"><Icon name="info" :size="15" class="ico" /><div>发布前请确认量规已发布（{{ rubrics.find((r) => r.id === form.rubricId)?.status === 'published' ? '当前量规已发布' : '当前量规未发布' }}）。发布后学生立即能在挑战大厅看到。</div></div>
        </form>
      </div>

      <div class="card">
        <div class="card-head"><h3>AI 使用边界</h3><span class="badge" :class="policy.default ? 'gray' : 'accent'">{{ policy.default ? '默认（未单独设置）' : '已设置' }}</span></div>
        <form class="card-body stack" @submit.prevent="savePolicy">
          <p class="muted small">学习服务在学生每次委托时实时读取这里的设置；答辩期间无论怎么设置，AI 辅助都会关闭。</p>
          <div class="grid grid-3">
            <label class="switch"><input type="checkbox" v-model="policy.allowResearcher" @change="policy.default = false" /><span>研究员</span></label>
            <label class="switch"><input type="checkbox" v-model="policy.allowQuestioner" @change="policy.default = false" /><span>质疑者</span></label>
            <label class="switch"><input type="checkbox" v-model="policy.allowStrategist" @change="policy.default = false" /><span>策略师</span></label>
          </div>
          <div class="grid grid-2">
            <div class="field"><label>每个项目最多委托次数</label><input type="number" min="0" max="200" v-model.number="policy.maxDelegations" class="input" @change="policy.default = false" /></div>
            <div class="field"><label>裁决是否必须附沙盘证据</label><label class="switch"><input type="checkbox" v-model="policy.requireEvidenceOnVerdict" @change="policy.default = false" /><span>{{ policy.requireEvidenceOnVerdict ? '必须附证据' : '不强制' }}</span></label></div>
          </div>
          <div class="field"><label>给学生的说明</label><input v-model="policy.notes" class="input" placeholder="例如：本周练习先自己写假设，再委托质疑者" @change="policy.default = false" /></div>
          <div><button class="btn btn-primary" :disabled="!isEdit"><Icon name="check" :size="15" />保存边界</button></div>
        </form>
      </div>
    </div>
  </div>
</template>

<style scoped>
.item { padding: 12px 16px; border-bottom: 1px solid var(--border); cursor: pointer; }
.item:hover { background: var(--surface-2); }
.item.on { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
.item:last-child { border-bottom: none; }
</style>
