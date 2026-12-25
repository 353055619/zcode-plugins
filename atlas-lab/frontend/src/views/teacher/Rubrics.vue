<script setup>
// 评价量规：2–6 个维度，每个维度四级水平描述；答辩与能力档案都按它评分。
import { ref, computed, onMounted } from 'vue';
import { get, post, put, toast } from '../../api.js';
import { fmtTime } from '../../format.js';

const list = ref([]);
const sel = ref('');
const form = ref(null);
const busy = ref(false);
const weightSum = computed(() => (form.value?.dimensions || []).reduce((n, d) => n + (Number(d.weight) || 0), 0));
const selected = computed(() => list.value.find((r) => r.id === sel.value));

async function load() { list.value = await get('/api/assess/rubrics'); }
function select(r) { sel.value = r.id; form.value = JSON.parse(JSON.stringify(r)); }
function blank() {
  sel.value = 'new';
  form.value = { id: 'new', name: '新的量规', description: '', status: 'draft', dimensions: [
    { code: 'framing', name: '问题界定', weight: 25, desc: '', levels: [1, 2, 3, 4].map((l) => ({ level: l, label: ['需要支持', '有意识但不稳', '熟练运用', '迁移自如'][l - 1], desc: '' })) },
    { code: 'transfer', name: '迁移应用', weight: 25, desc: '', levels: [1, 2, 3, 4].map((l) => ({ level: l, label: ['需要支持', '有意识但不稳', '熟练运用', '迁移自如'][l - 1], desc: '' })) },
  ] };
}
function addDim() {
  if (form.value.dimensions.length >= 6) return toast('最多 6 个维度', 'error');
  form.value.dimensions.push({ code: 'dim' + (form.value.dimensions.length + 1), name: '新维度', weight: 10, desc: '', levels: [1, 2, 3, 4].map((l) => ({ level: l, label: ['需要支持', '有意识但不稳', '熟练运用', '迁移自如'][l - 1], desc: '' })) });
}
function removeDim(i) { if (form.value.dimensions.length > 2) form.value.dimensions.splice(i, 1); }
async function save() {
  busy.value = true;
  try {
    const body = { name: form.value.name, description: form.value.description, dimensions: form.value.dimensions };
    const saved = form.value.id === 'new' ? await post('/api/assess/rubrics', body) : await put(`/api/assess/rubrics/${form.value.id}`, body);
    toast('量规已保存', 'ok');
    await load();
    select(saved);
  } finally { busy.value = false; }
}
async function publish() { const r = await post(`/api/assess/rubrics/${form.value.id}/publish`); toast('量规已发布，可用于挑战', 'ok'); await load(); select(r); }
async function archive() { const r = await post(`/api/assess/rubrics/${form.value.id}/archive`); await load(); select(r); }
onMounted(async () => { await load(); if (list.value.length) select(list.value[0]); });
</script>

<template>
  <div class="page split">
    <div class="col">
      <div class="row-between"><h2>量规</h2><button class="btn btn-primary btn-sm" @click="blank"><Icon name="plus" :size="14" />新建量规</button></div>
      <div class="card">
        <div v-for="r in list" :key="r.id" class="item" :class="{ on: r.id === sel }" @click="select(r)">
          <div class="row-between"><b>{{ r.name }}</b><span class="badge" :class="r.status === 'published' ? 'green' : 'gray'">{{ { draft: '草稿', published: '已发布', archived: '已归档' }[r.status] }}</span></div>
          <div class="muted small mt-8">{{ r.dimensions.length }} 个维度 · 更新于 {{ fmtTime(r.updatedAt) }}</div>
        </div>
        <div v-if="sel === 'new'" class="item on"><b>新量规（未保存）</b></div>
      </div>
      <div class="card card-pad small muted" style="margin-top:12px">权重会自动归一为 100。每个维度恰好四级，从"需要支持"到"迁移自如"。</div>
    </div>

    <div v-if="form" class="col">
      <div class="card">
        <div class="card-head"><h3>{{ form.id === 'new' ? '新建量规' : '编辑量规' }}</h3><div class="row"><button v-if="form.id !== 'new' && form.status !== 'published'" class="btn btn-sm" @click="publish"><Icon name="send" :size="13" />发布</button><button v-if="form.id !== 'new' && form.status !== 'archived'" class="btn btn-sm" @click="archive">归档</button></div></div>
        <form class="card-body stack" @submit.prevent="save">
          <div class="grid grid-2">
            <div class="field"><label>名称</label><input v-model="form.name" class="input" /></div>
            <div class="field"><label>权重合计</label><div class="row" style="height:37px"><b>{{ weightSum }}</b><span class="muted small">保存时归一为 100</span></div></div>
          </div>
          <div class="field"><label>说明</label><input v-model="form.description" class="input" /></div>
          <div class="row-between mt-8"><div class="card-title">维度（{{ form.dimensions.length }}/6）</div><button type="button" class="btn btn-sm" @click="addDim"><Icon name="plus" :size="13" />加一个维度</button></div>
          <div v-for="(d, i) in form.dimensions" :key="i" class="dim">
            <div class="grid grid-4" style="align-items:end">
              <div class="field"><label>编码</label><input v-model="d.code" class="input mono" /></div>
              <div class="field"><label>名称</label><input v-model="d.name" class="input" /></div>
              <div class="field"><label>权重</label><input type="number" min="1" v-model.number="d.weight" class="input" /></div>
              <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-sm btn-ghost" :disabled="form.dimensions.length <= 2" @click="removeDim(i)"><Icon name="trash" :size="14" />删除</button></div>
            </div>
            <div class="field mt-8"><label>维度说明</label><input v-model="d.desc" class="input" /></div>
            <div class="stack mt-8" style="gap:6px">
              <div v-for="l in d.levels" :key="l.level" class="row" style="align-items:flex-start">
                <span class="badge" :class="['red', 'orange', 'blue', 'green'][l.level - 1]" style="margin-top:8px;width:34px;justify-content:center">{{ l.level }} 级</span>
                <input v-model="l.label" class="input" style="width:130px" />
                <textarea v-model="l.desc" class="textarea" rows="1" style="min-height:37px" :placeholder="`达到第 ${l.level} 级时学生能做到什么（至少 6 个字）`"></textarea>
              </div>
            </div>
          </div>
          <button class="btn btn-primary" :disabled="busy || form.name.length < 2 || form.dimensions.some((d) => d.levels.some((l) => l.desc.length < 6))"><span v-if="busy" class="spin"></span><Icon v-else name="check" :size="15" />保存量规</button>
        </form>
      </div>
    </div>
  </div>
</template>

<style scoped>
.item { padding: 12px 16px; border-bottom: 1px solid var(--border); cursor: pointer; }
.item:hover { background: var(--surface-2); }
.item.on { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
.dim { padding: 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface-2); }
</style>
