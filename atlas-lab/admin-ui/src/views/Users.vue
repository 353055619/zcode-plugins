<script setup>
// 账号：维护演示环境的学生、教师与管理员账号。
import { ref, reactive, computed, onMounted } from 'vue';
import { api, toast, fail } from '../api.js';
import { user } from '../store.js';
import Modal from '../components/Modal.vue';

const list = ref([]);
const loaded = ref(false);
const role = ref('');
const q = ref('');
const modal = ref(false);
const saving = ref(false);
const form = reactive(blank());
const ROLES = [
  { value: 'student', label: '学生', hint: '可领取挑战、使用 Agent 团队、参加答辩' },
  { value: 'teacher', label: '教师', hint: '发布挑战、评审作品、签发凭证、查看学情' },
  { value: 'admin', label: '管理员', hint: '可进入工服控制台' },
];

function blank() { return { id: '', username: '', name: '', role: 'student', className: '', studentNo: '', title: '', password: '' }; }

const filtered = computed(() => list.value.filter((u) => (!role.value || u.role === role.value) && (!q.value || u.name.includes(q.value) || u.username.includes(q.value) || (u.className || '').includes(q.value))));
const countByRole = (r) => list.value.filter((u) => u.role === r).length;
const roleLabel = (r) => (ROLES.find((x) => x.value === r) || {}).label || r;
const isEdit = computed(() => !!form.id);
const isSelf = computed(() => !!form.id && !!user.value && user.value.id === form.id);

async function load() {
  try { list.value = await api('GET', '/users'); } catch (e) { fail(e); }
  loaded.value = true;
}
onMounted(load);

function create() { Object.assign(form, blank()); modal.value = true; }
// 后端的空字段是 null，表单里统一成空串
function edit(u) { Object.assign(form, blank(), u, { className: u.className || '', studentNo: u.studentNo || '', title: u.title || '', password: '' }); modal.value = true; }
async function save() {
  saving.value = true;
  try {
    const body = { name: form.name.trim(), role: form.role, className: form.className.trim() || null, studentNo: form.studentNo.trim() || null, title: form.title.trim() || null };
    if (isEdit.value) {
      if (form.password) body.password = form.password;
      await api('PUT', `/users/${form.id}`, body);
      toast(form.password ? '账号已更新，密码已重置' : '账号已更新');
    } else {
      await api('POST', '/users', { ...body, username: form.username.trim(), password: form.password });
      toast(`账号已创建，可以用 ${form.username.trim()} 登录业务前端`);
    }
    modal.value = false;
    await load();
  } catch (e) { fail(e); } finally { saving.value = false; }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>账号</h1><div class="sub">演示环境预置了 4 名学生、2 名教师和 1 名管理员；新增的账号立即可以在业务前端登录</div></div>
      <button class="btn btn-primary" @click="create"><Icon name="plus" :size="15" />新增账号</button>
    </div>

    <div class="card">
      <div class="card-head" style="flex-wrap:wrap">
        <div class="tabs">
          <button class="tab" :class="{ on: !role }" @click="role = ''">全部 <span class="muted">{{ list.length }}</span></button>
          <button v-for="r in ROLES" :key="r.value" class="tab" :class="{ on: role === r.value }" @click="role = r.value">{{ r.label }} <span class="muted">{{ countByRole(r.value) }}</span></button>
        </div>
        <input v-model="q" class="input sm" style="width:220px" placeholder="按姓名、登录名或班级筛选" />
      </div>
      <div v-if="!loaded" class="card-body"><div class="skeleton" style="height:200px"></div></div>
      <div v-else class="table-wrap">
        <table class="table">
          <thead><tr><th>姓名</th><th>登录名</th><th>角色</th><th>班级 / 学号</th><th>职务</th><th></th></tr></thead>
          <tbody>
            <tr v-for="u in filtered" :key="u.id">
              <td><div class="row" style="gap:10px"><span class="avatar">{{ u.name.slice(-2) }}</span><b>{{ u.name }}</b><span v-if="user && u.id === user.id" class="badge accent">当前登录</span></div></td>
              <td class="mono">{{ u.username }}</td>
              <td><span class="badge" :class="u.role === 'admin' ? 'orange' : u.role === 'teacher' ? 'teal' : 'blue'">{{ roleLabel(u.role) }}</span></td>
              <td>{{ u.className || '—' }}<span v-if="u.studentNo" class="muted small"> · {{ u.studentNo }}</span></td>
              <td class="muted small">{{ u.title || '—' }}</td>
              <td class="nowrap" style="text-align:right"><button class="btn btn-sm btn-ghost" @click="edit(u)">编辑</button></td>
            </tr>
          </tbody>
        </table>
        <div v-if="!filtered.length" class="empty">没有符合条件的账号</div>
      </div>
    </div>

    <Modal :open="modal" :title="isEdit ? `编辑账号 · ${form.name}` : '新增账号'" @close="modal = false">
      <form id="user-form" class="stack" @submit.prevent="save">
        <div class="grid grid-2">
          <div class="field"><label>姓名</label><input v-model="form.name" class="input" maxlength="64" /></div>
          <div class="field"><label>登录名</label><input v-model="form.username" class="input mono" :disabled="isEdit" maxlength="32" placeholder="英文、数字或下划线，3–32 位" /><span class="hint">{{ isEdit ? '登录名创建后不能改' : '用于登录业务前端' }}</span></div>
        </div>
        <div class="field"><label>角色</label>
          <div class="tag-row">
            <label v-for="r in ROLES" :key="r.value" class="role-opt" :class="{ on: form.role === r.value }">
              <input type="radio" v-model="form.role" :value="r.value" :disabled="isSelf" /><b>{{ r.label }}</b><small>{{ r.hint }}</small>
            </label>
          </div>
          <span v-if="isSelf" class="hint">不能修改自己的角色，避免被锁在控制台外</span>
        </div>
        <div v-if="form.role === 'student'" class="grid grid-2">
          <div class="field"><label>班级</label><input v-model="form.className" class="input" maxlength="64" placeholder="例如 计科2401" /></div>
          <div class="field"><label>学号</label><input v-model="form.studentNo" class="input" maxlength="32" /></div>
        </div>
        <div v-else class="field"><label>职务 / 说明</label><input v-model="form.title" class="input" maxlength="128" :placeholder="form.role === 'teacher' ? '例如 计算机学院 · 实践教学' : '例如 平台管理员'" /></div>
        <div class="field"><label>{{ isEdit ? '重置密码' : '初始密码' }}</label><input v-model="form.password" type="password" class="input" autocomplete="new-password" :placeholder="isEdit ? '留空表示不修改' : '至少 6 位'" /><span class="hint">演示环境里的密码仅用于本机登录</span></div>
      </form>
      <template #foot>
        <button class="btn" @click="modal = false">取消</button>
        <button class="btn btn-primary" type="submit" form="user-form" :disabled="saving || !form.name.trim() || (!isEdit && (form.username.trim().length < 3 || form.password.length < 6)) || (isEdit && form.password && form.password.length < 6)"><span v-if="saving" class="spin"></span>{{ isEdit ? '保存修改' : '创建账号' }}</button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.tabs { display: flex; gap: 2px; }
.tab { padding: 8px 12px; border: none; background: none; cursor: pointer; font: inherit; color: var(--text-2); border-bottom: 2px solid transparent; }
.tab.on { color: var(--accent); border-bottom-color: var(--accent); font-weight: 600; }
.role-opt { flex: 1; display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border: 1px solid var(--border-strong); border-radius: 10px; cursor: pointer; background: var(--surface); }
.role-opt input { position: absolute; opacity: 0; pointer-events: none; }
.role-opt.on { border-color: var(--accent); background: var(--accent-soft); }
.role-opt small { color: var(--text-3); font-size: 12px; line-height: 1.5; }
</style>
