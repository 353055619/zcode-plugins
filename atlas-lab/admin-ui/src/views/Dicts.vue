<script setup>
// 数据字典：业务页面里所有「状态 / 类型」选项的唯一来源。这里改名称、颜色、启停，业务端下次读取就生效。
import { ref, reactive, computed, onMounted } from 'vue';
import { api, toast, fail } from '../api.js';
import Modal from '../components/Modal.vue';
import Empty from '../components/Empty.vue';

const data = ref(null);
const current = ref('');
const loaded = ref(false);
const typeModal = ref(false);
const itemModal = ref(false);
const saving = ref(false);
const typeForm = reactive({ code: '', name: '', remark: '' });
const itemForm = reactive({ id: '', code: '', label: '', color: 'gray', sortOrder: 99, enabled: true });

const COLORS = { gray: '#4b5468', green: '#1a7f4b', blue: '#2b6cb0', teal: '#0f7b6c', orange: '#a86500', red: '#c0362c', purple: '#6a4fc1' };
// 各业务页面在哪里用到这类字典（给管理员看的说明）
const USAGE = {
  'challenge.status': '挑战大厅的开放 / 草稿状态，教学端挑战管理',
  'challenge.theme': '挑战卡片与项目工作台的主题标签',
  'challenge.level': '挑战难度标签；教师新建挑战时的难度选项（学习服务按这里校验）',
  'project.status': '今日任务、项目工作台步骤条、学生画像的阶段',
  'task.kind': '今日任务与个性化学习计划里的任务类型',
  'agent.role': 'Agent 协作页里的研究员 / 质疑者 / 策略师',
  'verdict': '学生对 Agent 产出的裁决：采纳或驳回',
  'misconception': '学情与误区页识别出的误区类别',
  'submission.status': '作品评审里的待评审 / 已退回 / 已通过',
  'defense.scenario': '新情境答辩的情境类型',
};

const types = computed(() => (data.value ? data.value.types : []));
const items = computed(() => (data.value && data.value.items[current.value]) || []);
const type = computed(() => types.value.find((t) => t.code === current.value));
const countOf = (code) => ((data.value && data.value.items[code]) || []).length;

async function load() {
  try {
    data.value = await api('GET', '/dicts');
    if (!types.value.some((t) => t.code === current.value)) current.value = types.value[0] ? types.value[0].code : '';
  } catch (e) { fail(e); }
  loaded.value = true;
}
onMounted(load);

function openNewType() { Object.assign(typeForm, { code: '', name: '', remark: '' }); typeModal.value = true; }
function openRename(t) { Object.assign(typeForm, { code: t.code, name: t.name, remark: t.remark || '' }); typeModal.value = true; }
async function saveType() {
  saving.value = true;
  try {
    if (types.value.some((t) => t.code === typeForm.code)) {
      await api('PUT', `/dicts/${typeForm.code}`, { name: typeForm.name, remark: typeForm.remark });
      toast('字典类型已更新');
    } else {
      await api('POST', '/dicts', typeForm);
      toast('字典类型已创建，可以开始添加选项');
      current.value = typeForm.code;
    }
    typeModal.value = false;
    await load();
  } catch (e) { fail(e); } finally { saving.value = false; }
}
async function removeType(t) {
  const n = countOf(t.code);
  if (!window.confirm(`删除字典「${t.name}」及其 ${n} 个选项？已经在用的业务数据会显示不出标签。`)) return;
  try { await api('DELETE', `/dicts/${t.code}`); toast('字典类型已删除'); await load(); } catch (e) { fail(e); }
}

function openNewItem() { Object.assign(itemForm, { id: '', code: '', label: '', color: 'gray', sortOrder: 99, enabled: true }); itemModal.value = true; }
function openEditItem(i) { Object.assign(itemForm, i); itemModal.value = true; }
async function saveItem() {
  saving.value = true;
  try {
    if (itemForm.id) {
      await api('PUT', `/dicts/items/${itemForm.id}`, { label: itemForm.label, color: itemForm.color, sortOrder: itemForm.sortOrder, enabled: itemForm.enabled });
      toast('选项已更新');
    } else {
      await api('POST', `/dicts/${current.value}/items`, itemForm);
      toast('选项已添加');
    }
    itemModal.value = false;
    await load();
  } catch (e) { fail(e); } finally { saving.value = false; }
}
async function toggleItem(i) {
  try { await api('PUT', `/dicts/items/${i.id}`, { enabled: !i.enabled }); toast(i.enabled ? '选项已停用，业务页面不再显示它' : '选项已启用'); await load(); } catch (e) { fail(e); }
}
async function removeItem(i) {
  if (!window.confirm(`删除选项「${i.label}」（${i.code}）？`)) return;
  try { await api('DELETE', `/dicts/items/${i.id}`); toast('选项已删除'); await load(); } catch (e) { fail(e); }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>数据字典</h1><div class="sub">业务页面里所有状态、类型选项的唯一来源。改完即保存，各服务最多 30 秒后读到新值</div></div>
      <button class="btn btn-primary" @click="openNewType"><Icon name="plus" :size="15" />新建字典类型</button>
    </div>

    <div v-if="!loaded" class="skeleton" style="height:260px"></div>
    <div v-else class="split">
      <div class="card">
        <div class="list-item" v-for="t in types" :key="t.code" :class="{ on: t.code === current }" @click="current = t.code">
          <div style="min-width:0"><b>{{ t.name }}</b><div class="muted small mono ellipsis">{{ t.code }}</div></div>
          <span class="badge gray">{{ countOf(t.code) }}</span>
        </div>
        <div v-if="!types.length" class="empty">还没有字典类型</div>
      </div>

      <div class="col">
        <div class="card" v-if="type">
          <div class="card-head">
            <div><h3>{{ type.name }}<span class="muted small mono" style="margin-left:8px">{{ type.code }}</span></h3><div class="muted small">{{ type.remark || '没有说明' }}</div></div>
            <div class="row"><button class="btn btn-sm" @click="openRename(type)"><Icon name="edit" :size="13" />改名称</button><button class="btn btn-sm" style="color:var(--danger)" @click="removeType(type)"><Icon name="trash" :size="13" />删除类型</button></div>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th style="width:56px">启用</th><th>选项编码</th><th>显示名称</th><th>颜色</th><th>排序</th><th></th></tr></thead>
              <tbody>
                <tr v-for="i in items" :key="i.id" :class="{ off: !i.enabled }">
                  <td><label class="switch"><input type="checkbox" :checked="i.enabled" @change="toggleItem(i)" /></label></td>
                  <td class="mono">{{ i.code }}</td>
                  <td><span class="badge" :style="{ background: COLORS[i.color] + '1f', color: COLORS[i.color] || '#4b5468' }">{{ i.label }}</span></td>
                  <td class="muted small"><span class="swatch" :style="{ background: COLORS[i.color] || '#4b5468' }"></span>{{ i.color || '默认' }}</td>
                  <td class="num muted">{{ i.sortOrder }}</td>
                  <td class="nowrap" style="text-align:right"><button class="btn btn-sm btn-ghost" @click="openEditItem(i)">编辑</button><button class="btn btn-sm btn-ghost" style="color:var(--danger)" @click="removeItem(i)">删除</button></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="!items.length" class="empty">这个类型下还没有选项</div>
          <div class="card-body row-between" style="border-top:1px solid var(--border)">
            <span class="muted small">{{ USAGE[type.code] || '暂无使用说明' }}</span>
            <button class="btn btn-sm btn-primary" @click="openNewItem"><Icon name="plus" :size="13" />添加选项</button>
          </div>
        </div>
        <div v-else class="card"><Empty icon="list" title="选择或新建一个字典类型" text="字典类型是一组选项的集合，例如「挑战状态」下有草稿、开放领取、已归档。" /></div>
      </div>
    </div>

    <Modal :open="typeModal" :title="types.some((t) => t.code === typeForm.code) ? '修改字典类型' : '新建字典类型'" @close="typeModal = false">
      <form id="type-form" class="stack" @submit.prevent="saveType">
        <div class="field"><label>类型编码</label><input v-model="typeForm.code" class="input mono" :disabled="types.some((t) => t.code === typeForm.code)" maxlength="40" placeholder="例如 project.status" /><span class="hint">小写字母开头，可含数字和 . _ -；创建后不能改</span></div>
        <div class="field"><label>显示名称</label><input v-model="typeForm.name" class="input" maxlength="64" placeholder="例如 项目阶段" /></div>
        <div class="field"><label>说明</label><input v-model="typeForm.remark" class="input" maxlength="255" placeholder="这组选项用在哪里" /></div>
      </form>
      <template #foot>
        <button class="btn" @click="typeModal = false">取消</button>
        <button class="btn btn-primary" type="submit" form="type-form" :disabled="saving || !typeForm.name || !/^[a-z][a-z0-9_.-]{1,40}$/.test(typeForm.code)"><span v-if="saving" class="spin"></span>保存</button>
      </template>
    </Modal>

    <Modal :open="itemModal" :title="itemForm.id ? '编辑选项' : `给「${type && type.name}」添加选项`" @close="itemModal = false">
      <form id="item-form" class="stack" @submit.prevent="saveItem">
        <div class="grid grid-2">
          <div class="field"><label>选项编码</label><input v-model="itemForm.code" class="input mono" :disabled="!!itemForm.id" maxlength="64" placeholder="例如 in_review" /><span class="hint">{{ itemForm.id ? '编码创建后不能改（业务数据按编码引用）' : '业务数据按这个编码保存' }}</span></div>
          <div class="field"><label>显示名称</label><input v-model="itemForm.label" class="input" maxlength="64" placeholder="例如 评审中" /></div>
        </div>
        <div class="grid grid-2">
          <div class="field"><label>标签颜色</label>
            <div class="tag-row" style="margin-top:2px">
              <button v-for="(hex, key) in COLORS" :key="key" type="button" class="swatch-btn" :class="{ on: itemForm.color === key }" :style="{ '--c': hex }" :title="key" @click="itemForm.color = key"></button>
            </div>
            <span class="hint">预览：<span class="badge" :style="{ background: (COLORS[itemForm.color] || '#4b5468') + '1f', color: COLORS[itemForm.color] || '#4b5468' }">{{ itemForm.label || '显示名称' }}</span></span>
          </div>
          <div class="field"><label>排序</label><input v-model.number="itemForm.sortOrder" type="number" class="input" /><span class="hint">数字小的排前面</span></div>
        </div>
        <div class="field"><label class="switch"><input type="checkbox" v-model="itemForm.enabled" /><span>{{ itemForm.enabled ? '启用：业务页面显示这个选项' : '停用：保留历史数据，但不再显示' }}</span></label></div>
      </form>
      <template #foot>
        <button class="btn" @click="itemModal = false">取消</button>
        <button class="btn btn-primary" type="submit" form="item-form" :disabled="saving || !itemForm.code.trim() || !itemForm.label.trim()"><span v-if="saving" class="spin"></span>保存</button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
tr.off td { color: var(--text-3); }
.swatch-btn { width: 26px; height: 26px; border-radius: 8px; border: 2px solid transparent; background: var(--c); cursor: pointer; padding: 0; }
.swatch-btn.on { border-color: var(--text); box-shadow: 0 0 0 2px #fff inset; }
</style>
