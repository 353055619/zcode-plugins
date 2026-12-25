<script setup>
// 路由表：工服里维护，网关每 5 秒拉取一次。这里能增删改、启停，并查看网关实际加载的版本与匹配结果。
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue';
import { api, gw, toast, fail } from '../api.js';
import Modal from '../components/Modal.vue';

const data = ref(null);
const gateway = ref(null);
const gatewayError = ref('');
const loaded = ref(false);
const editing = ref(false);
const saving = ref(false);
const form = reactive(blank());
const lookupPath = ref('/api/learn/projects/mine');
const lookup = ref(null);

const SERVICE_NAMES = { common: '工服', learn: '学习任务与智能协作', assess: '实践评估与能力档案' };
const synced = computed(() => !!(data.value && gateway.value && gateway.value.version === data.value.version));
const fmtTime = (ts) => (ts ? new Date(ts).toLocaleString('zh-CN', { hour12: false }) : '—');

function blank() {
  return { id: '', name: '', prefix: '/api/', targetService: 'learn', stripPrefix: true, sortOrder: 50, remark: '' };
}

async function loadRoutes() {
  try { data.value = await api('GET', '/routes'); } catch (e) { fail(e); }
}
async function loadGateway() {
  try { gateway.value = await gw('GET', '/gateway/routes'); gatewayError.value = ''; } catch (e) { gatewayError.value = e.message; }
}
async function loadAll() { await Promise.all([loadRoutes(), loadGateway()]); loaded.value = true; }

let timer;
onMounted(() => { loadAll(); timer = setInterval(loadGateway, 5000); });
onBeforeUnmount(() => clearInterval(timer));

function create() { Object.assign(form, blank(), { targetService: data.value.knownServices[0] }); editing.value = true; }
function edit(r) { Object.assign(form, r); editing.value = true; }
async function save() {
  saving.value = true;
  try {
    if (form.id) await api('PUT', `/routes/${form.id}`, form);
    else await api('POST', '/routes', form);
    toast(form.id ? '路由已更新，工服版本号已递增' : '路由已新增');
    editing.value = false;
    await loadAll();
  } catch (e) { fail(e); } finally { saving.value = false; }
}
async function toggle(r) {
  try { await api('POST', `/routes/${r.id}/toggle`); toast(r.enabled ? '路由已停用，网关将不再转发该前缀' : '路由已启用'); await loadAll(); } catch (e) { fail(e); }
}
async function remove(r) {
  if (!window.confirm(`删除路由「${r.name}」（${r.prefix}）？该前缀的请求将无法经网关访问。`)) return;
  try { await api('DELETE', `/routes/${r.id}`); toast('路由已删除'); await loadAll(); } catch (e) { fail(e); }
}
async function refreshNow() {
  try { const g = await gw('POST', '/gateway/routes/refresh'); gateway.value = g; toast(g.version === data.value.version ? '网关已加载工服当前版本' : '网关已刷新，但版本仍不一致'); } catch (e) { fail(e); }
}
async function doLookup() {
  try { lookup.value = await gw('GET', '/gateway/routes/lookup?path=' + encodeURIComponent(lookupPath.value)); } catch (e) { fail(e); }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>路由表</h1><div class="sub">以 <code>/api/</code> 开头的前缀，按最长匹配转发到目标服务；勾选「去前缀」后业务服务收到的是去掉前缀的路径</div></div>
      <div class="row">
        <button class="btn" @click="refreshNow" :disabled="!loaded"><Icon name="refresh" :size="14" />让网关立即刷新</button>
        <button class="btn btn-primary" @click="create" :disabled="!loaded"><Icon name="plus" :size="15" />新增路由</button>
      </div>
    </div>

    <div class="note mb-16" :class="gatewayError ? 'danger' : synced ? 'ok' : 'warn'">
      <Icon :name="gatewayError ? 'alert' : synced ? 'check' : 'clock'" :size="17" class="ico" />
      <div v-if="gatewayError"><b>连不上网关：</b>{{ gatewayError }}。这里的修改仍会保存，网关恢复后自动拉取。</div>
      <div v-else-if="synced"><b>网关已加载工服当前版本。</b>工服版本 {{ fmtTime(data && data.version) }}，网关加载于 {{ fmtTime(gateway && gateway.loadedAt) }}，共 {{ gateway && gateway.rules.length }} 条启用规则；每 5 秒自动重新拉取。</div>
      <div v-else-if="loaded"><b>工服有新改动，网关尚未加载。</b>工服版本 {{ fmtTime(data && data.version) }}，网关加载的是 {{ fmtTime(gateway && gateway.version) }}，最多 5 秒后生效。</div>
    </div>

    <div v-if="!loaded" class="skeleton" style="height:260px"></div>
    <div v-else-if="data" class="card">
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th style="width:56px">启用</th><th>名称</th><th>路径前缀</th><th>目标服务</th><th>去前缀</th><th>排序</th><th>最近更新</th><th></th></tr></thead>
          <tbody>
            <tr v-for="r in data.routes" :key="r.id" :class="{ off: !r.enabled }">
              <td><label class="switch" :title="r.enabled ? '停用后网关不再转发该前缀' : '启用'"><input type="checkbox" :checked="r.enabled" @change="toggle(r)" /></label></td>
              <td><b>{{ r.name }}</b><div v-if="r.remark" class="muted small">{{ r.remark }}</div></td>
              <td class="mono">{{ r.prefix }}</td>
              <td><span class="badge accent">{{ r.targetService }}</span><span class="muted small"> {{ SERVICE_NAMES[r.targetService] || '' }}</span></td>
              <td class="muted small">{{ r.stripPrefix ? '是' : '否' }}</td>
              <td class="num muted">{{ r.sortOrder }}</td>
              <td class="muted small nowrap">{{ fmtTime(r.updatedAt) }}</td>
              <td class="nowrap" style="text-align:right"><button class="btn btn-sm btn-ghost" @click="edit(r)">编辑</button><button class="btn btn-sm btn-ghost" style="color:var(--danger)" @click="remove(r)">删除</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="!data.routes.length" class="empty">还没有路由。</div>
    </div>

    <div class="cols-2-1 mt-16">
      <div class="card">
        <div class="card-head"><h3>路由匹配测试</h3><span class="muted small">由网关实时计算，用的就是它当前加载的路由表</span></div>
        <div class="card-body">
          <form class="row" @submit.prevent="doLookup">
            <input v-model="lookupPath" class="input mono grow" placeholder="例如 /api/learn/projects/mine" />
            <button class="btn btn-primary" type="submit"><Icon name="search" :size="14" />看会转到哪</button>
          </form>
          <div v-if="lookup" class="mt-12">
            <div v-if="lookup.matched" class="note ok mb-12"><Icon name="check" :size="16" class="ico" /><div>命中「{{ lookup.route.name }}」（前缀 <code>{{ lookup.route.prefix }}</code>），转发到 <b>{{ lookup.route.targetService }}</b>，服务收到的路径是 <code>{{ lookup.targetPath }}</code>。</div></div>
            <div v-else class="note warn mb-12"><Icon name="help" :size="16" class="ico" /><div>没有路由匹配这个路径，网关会直接返回 404。</div></div>
            <div class="kv small">
              <span class="k">计算依据</span><span>网关路由表版本 {{ fmtTime(lookup.tableVersion) }}</span>
              <span class="k">转发目标</span><span class="mono">{{ lookup.willForwardTo }}</span>
            </div>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h3>网关当前加载</h3><span class="muted small">每 5 秒刷新</span></div>
        <div class="card-body">
          <div v-if="gatewayError" class="muted small">{{ gatewayError }}</div>
          <template v-else-if="gateway">
            <div class="kv small mb-12">
              <span class="k">版本</span><span>{{ fmtTime(gateway.version) }}</span>
              <span class="k">加载时间</span><span>{{ fmtTime(gateway.loadedAt) }}</span>
              <span class="k">来源</span><span class="mono">{{ gateway.source }}</span>
              <span class="k">上次拉取</span><span>{{ fmtTime(gateway.lastAttemptAt) }}</span>
            </div>
            <div v-if="gateway.lastError" class="note danger"><Icon name="alert" :size="16" class="ico" /><div>{{ gateway.lastError }}</div></div>
            <div v-else class="stack" style="gap:6px">
              <div v-for="r in gateway.rules" :key="r.id" class="row-between small" style="padding:6px 10px;border:1px solid var(--border);border-radius:8px">
                <span class="mono">{{ r.prefix }}</span><span class="badge accent">{{ r.targetService }}</span>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>

    <Modal :open="editing" :title="form.id ? '编辑路由' : '新增路由'" @close="editing = false">
      <form id="route-form" class="stack" @submit.prevent="save">
        <div class="field"><label>名称</label><input v-model="form.name" class="input" maxlength="32" placeholder="例如：学习任务与智能协作" /></div>
        <div class="grid grid-2">
          <div class="field"><label>路径前缀</label><input v-model="form.prefix" class="input mono" placeholder="/api/xxx" /><span class="hint">必须以 /api/ 开头，不能有通配符</span></div>
          <div class="field"><label>目标服务</label><select v-model="form.targetService" class="select"><option v-for="s in data.knownServices" :key="s" :value="s">{{ s }} · {{ SERVICE_NAMES[s] || '' }}</option></select><span class="hint">只能是本项目已知的服务</span></div>
        </div>
        <div class="grid grid-2">
          <div class="field"><label>排序</label><input v-model.number="form.sortOrder" type="number" class="input" /><span class="hint">数字小的排前面；匹配仍按最长前缀</span></div>
          <div class="field"><label>转发时去掉前缀</label><label class="switch"><input type="checkbox" v-model="form.stripPrefix" /><span>{{ form.stripPrefix ? '去掉（业务服务收到短路径）' : '保留' }}</span></label></div>
        </div>
        <div class="field"><label>备注</label><input v-model="form.remark" class="input" maxlength="255" placeholder="这条路由负责什么" /></div>
      </form>
      <template #foot>
        <button class="btn" @click="editing = false">取消</button>
        <button class="btn btn-primary" type="submit" form="route-form" :disabled="saving || form.name.length < 2 || !form.prefix.startsWith('/api/')"><span v-if="saving" class="spin"></span>{{ form.id ? '保存修改' : '创建路由' }}</button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
tr.off td { color: var(--text-3); }
tr.off td .mono { text-decoration: line-through; }
</style>
