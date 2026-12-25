<script setup>
// 调用追踪：网关记录的真实接口按日调用量，以及凭请求 ID 追溯某一次调用。
import { ref, onMounted, watch } from 'vue';
import { get } from '../../api.js';
import { today } from '../../format.js';

const date = ref(today());
const daily = ref(null);
const trend = ref([]);
const reqs = ref([]);
const one = ref(null);
const f = ref({ q: '', userId: '', service: '', minStatus: '' });
async function load() {
  [daily.value, trend.value] = await Promise.all([get(`/gateway/stats/daily?date=${date.value}`), get('/gateway/stats/trend?days=7')]);
  await search();
}
async function search() {
  const p = new URLSearchParams({ date: date.value, limit: 60 });
  if (f.value.q) p.set('q', f.value.q);
  if (f.value.userId) p.set('userId', f.value.userId);
  if (f.value.service) p.set('service', f.value.service);
  if (f.value.minStatus) p.set('minStatus', f.value.minStatus);
  reqs.value = (await get(`/gateway/stats/requests?${p}`)).items;
  one.value = null;
}
async function trace(r) { one.value = await get(`/gateway/stats/requests/${r.request_id}`); }
const maxIface = ref(1);
watch(daily, (d) => { maxIface.value = Math.max(1, ...(d?.interfaces || []).map((i) => i.count)); });
const copy = async (text) => { try { await navigator.clipboard.writeText(text); } catch { /* 浏览器不允许时忽略 */ } };
onMounted(load);
watch(date, load);
</script>

<template>
  <div class="page" v-if="daily">
    <div class="page-head">
      <div><h1>调用追踪</h1><div class="sub">每一次经网关的接口调用都会落库：谁、何时、调了哪个接口、状态与耗时、请求 ID</div></div>
      <input type="date" v-model="date" class="input" style="width:170px" />
    </div>
    <div class="grid grid-4 mb-16">
      <Kpi label="当日调用总数" :value="Number(daily.total).toLocaleString()" :foot="`覆盖 ${daily.byService.length} 个服务`" />
      <Kpi label="出错调用" :value="daily.errors" :tone="daily.errors ? 'warn' : 'ok'" :foot="daily.errors ? '4xx / 5xx 响应' : '全部成功'" />
      <Kpi label="平均耗时" :value="Math.round(daily.avgMs)" unit="ms" foot="网关侧计时" />
      <Kpi label="近 7 天" :value="Number(trend.reduce((n, t) => n + t.count, 0)).toLocaleString()" foot="含今天" />
    </div>

    <div class="grid grid-2 mb-16">
      <div class="card"><div class="card-head"><h3>近 7 天调用量</h3></div><div class="card-body">
        <div v-for="t in trend" :key="t.log_day" class="row" style="gap:10px;margin-bottom:8px"><span class="mono small" style="width:96px">{{ t.log_day }}</span><div class="progress grow"><div :style="{ width: (t.count / Math.max(1, ...trend.map((x) => x.count)) * 100) + '%' }"></div></div><b class="num" style="width:60px;text-align:right">{{ t.count }}</b></div>
        <div v-if="!trend.length" class="muted small">暂无数据</div>
      </div></div>
      <div class="card"><div class="card-head"><h3>按服务</h3></div><div class="card-body">
        <div v-for="s in daily.byService" :key="s.service" class="row" style="gap:10px;margin-bottom:8px"><span class="badge accent" style="width:76px;justify-content:center">{{ s.service }}</span><div class="progress grow"><div :style="{ width: (s.count / Math.max(1, ...daily.byService.map((x) => x.count)) * 100) + '%' }"></div></div><b class="num" style="width:60px;text-align:right">{{ s.count }}</b><span class="muted small" style="width:90px">{{ s.errors }} 错 · {{ Math.round(s.avg_ms) }} ms</span></div>
      </div></div>
    </div>

    <div class="card mb-16">
      <div class="card-head"><h3>按接口（路径中的 ID 段已归一）</h3><span class="muted small">{{ daily.interfaces.length }} 个接口</span></div>
      <div class="table-wrap" style="border:none; max-height:420px; overflow:auto">
        <table class="table"><thead><tr><th>接口</th><th>服务</th><th>调用量</th><th></th><th>错误</th><th>平均耗时</th><th>最近调用</th></tr></thead>
          <tbody><tr v-for="i in daily.interfaces" :key="i.method + i.path_tpl"><td class="mono small"><span class="badge gray" style="margin-right:6px">{{ i.method }}</span>{{ i.path_tpl }}</td><td><span class="badge accent">{{ i.service }}</span></td><td class="num"><b>{{ i.count }}</b></td><td style="min-width:140px"><div class="progress"><div :style="{ width: (i.count / maxIface * 100) + '%' }"></div></div></td><td class="num" :style="i.errors ? 'color:var(--danger)' : ''">{{ i.errors }}</td><td class="num">{{ Math.round(i.avg_ms) }} ms</td><td class="muted small nowrap">{{ i.last_at ? new Date(i.last_at).toTimeString().slice(0, 8) : '—' }}</td></tr></tbody>
        </table>
      </div>
    </div>

    <div class="grid cols-2-1">
      <div class="card">
        <div class="card-head"><h3>请求列表</h3></div>
        <form class="card-body row" @submit.prevent="search">
          <input v-model="f.q" class="input" style="width:220px" placeholder="请求 ID 或路径片段" />
          <input v-model="f.userId" class="input" style="width:110px" placeholder="用户 ID，如 s1" />
          <select v-model="f.service" class="select" style="width:120px"><option value="">全部服务</option><option v-for="s in daily.byService" :key="s.service" :value="s.service">{{ s.service }}</option></select>
          <select v-model="f.minStatus" class="select" style="width:120px"><option value="">全部状态</option><option value="400">仅出错</option><option value="500">仅 5xx</option></select>
          <button class="btn btn-primary"><Icon name="search" :size="14" />查询</button>
        </form>
        <div class="table-wrap" style="border:none; max-height:460px; overflow:auto">
          <table class="table"><thead><tr><th>时间</th><th>请求</th><th>服务</th><th>用户</th><th>状态</th><th>耗时</th><th>请求 ID</th></tr></thead>
            <tbody><tr v-for="r in reqs" :key="r.request_id + r.id" class="click" :class="{ on: one && one.request_id === r.request_id }" @click="trace(r)">
              <td class="mono small nowrap">{{ new Date(r.created_at).toTimeString().slice(0, 8) }}</td>
              <td class="small"><b>{{ r.method }}</b> {{ r.path }}</td><td><span class="badge accent">{{ r.service }}</span></td><td class="small">{{ r.user_id || '—' }}<span v-if="r.user_role" class="muted"> · {{ { student: '学生', teacher: '教师', admin: '管理员' }[r.user_role] }}</span></td>
              <td><span class="badge" :class="r.status < 400 ? 'green' : r.status < 500 ? 'orange' : 'red'">{{ r.status }}</span></td><td class="num nowrap">{{ r.duration_ms }} ms</td><td class="mono small nowrap">{{ r.request_id }}</td></tr>
            </tbody></table>
        </div>
      </div>
      <div class="col">
        <div class="card">
          <div class="card-head"><h3>单次调用</h3><button v-if="one" class="btn btn-sm btn-ghost" @click="copy(one.request_id)"><Icon name="copy" :size="14" />复制请求 ID</button></div>
          <div v-if="!one" class="card-body muted small">在左侧点一条请求，或输入完整请求 ID 查询。学生在页面上看到的每个报错都带请求 ID，可以在这里定位。</div>
          <div v-else class="card-body">
            <div class="kv">
              <span class="k">请求 ID</span><code>{{ one.request_id }}</code>
              <span class="k">时间</span><span>{{ new Date(one.created_at).toLocaleString('zh-CN') }}</span>
              <span class="k">接口</span><span class="mono small">{{ one.method }} {{ one.path }}</span>
              <span class="k">命中路由</span><span class="mono small">{{ one.route_id }}</span>
              <span class="k">转发到</span><span>已知服务 <b>{{ one.service }}</b></span>
              <span class="k">调用者</span><span>{{ one.user_id || '未登录' }} · {{ { student: '学生', teacher: '教师', admin: '管理员' }[one.user_role] || '—' }}</span>
              <span class="k">结果</span><span><span class="badge" :class="one.status < 400 ? 'green' : 'red'">{{ one.status }}</span> {{ one.duration_ms }} ms<span v-if="one.error" class="badge red"> {{ one.error }}</span></span>
            </div>
            <div class="note mt-12" style="font-size:12.5px"><Icon name="route" :size="15" class="ico" /><div>同一个请求 ID 会出现在：浏览器收到的响应头、业务服务日志、网关访问日志。拿它就能串起一次调用的全链路。</div></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
tr.on td { background: var(--accent-soft); }
</style>
