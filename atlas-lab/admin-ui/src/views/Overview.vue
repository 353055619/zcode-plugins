<script setup>
// 总览：各服务健康、路由版本是否已同步到网关、今天经网关的调用量。
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { api, gw, fail, FRONTEND, GATEWAY } from '../api.js';

const d = ref(null);
const stats = ref(null);
const statsError = ref('');
const SERVICE_NAMES = {
  common: '工服 · 账号、路由与字典',
  gateway: 'API 网关',
  learn: '学习任务与智能协作',
  assess: '实践评估与能力档案',
};
const synced = computed(() => !!(d.value && d.value.gatewayRoutes && d.value.gatewayRoutes.version === d.value.routeVersion));
const gwError = computed(() => d.value && d.value.gatewayRoutes && d.value.gatewayRoutes.lastError);
const maxService = computed(() => Math.max(1, ...(stats.value ? stats.value.byService.map((s) => s.count) : [1])));
const fmtTime = (ts) => (ts ? new Date(ts).toLocaleString('zh-CN', { hour12: false }) : '—');

async function load() {
  try { d.value = await api('GET', '/admin/overview'); } catch (e) { fail(e); }
  try { stats.value = await gw('GET', '/gateway/stats/daily'); statsError.value = ''; } catch (e) { statsError.value = e.message; }
}
let timer;
onMounted(() => { load(); timer = setInterval(load, 10000); });
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>总览</h1><div class="sub">四个后端服务的健康、路由版本同步情况、今天的接口调用量（每 10 秒自动刷新）</div></div>
      <button class="btn btn-sm" @click="load"><Icon name="refresh" :size="14" />刷新</button>
    </div>

    <div v-if="!d" class="skeleton" style="height:280px"></div>
    <template v-else>
      <div class="grid grid-4 mb-16">
        <div class="kpi"><div class="label"><Icon name="users" :size="14" />账号</div><div class="value">{{ d.counts.users }}</div><div class="foot">学生、教师与管理员</div></div>
        <div class="kpi"><div class="label"><Icon name="route" :size="14" />路由规则</div><div class="value">{{ d.counts.routes }}</div><div class="foot">网关按前缀最长匹配转发</div></div>
        <div class="kpi"><div class="label"><Icon name="list" :size="14" />字典类型</div><div class="value">{{ d.counts.dictTypes }}</div><div class="foot">{{ d.counts.dictItems }} 个字典项</div></div>
        <div class="kpi" :class="synced ? 'ok' : 'warn'"><div class="label"><Icon name="swap" :size="14" />路由同步</div><div class="value" style="font-size:20px;line-height:34px">{{ synced ? '已同步' : '同步中' }}</div><div class="foot">工服版本 {{ fmtTime(d.routeVersion) }}</div></div>
      </div>

      <div class="cols-2-1">
        <div class="col">
          <div class="card">
            <div class="card-head"><h3>服务状态</h3><span class="muted small">按健康检查接口探测</span></div>
            <table class="table">
              <thead><tr><th>服务</th><th>地址</th><th>状态</th><th>说明</th></tr></thead>
              <tbody>
                <tr v-for="(s, key) in d.services" :key="key">
                  <td><b>{{ SERVICE_NAMES[key] || key }}</b><div class="muted small mono">{{ key }}</div></td>
                  <td class="mono small">{{ s.url.replace(/^https?:\/\//, '') }}</td>
                  <td><span class="badge" :class="s.status === 'UP' ? 'green' : 'red'"><span class="dot"></span>{{ s.status === 'UP' ? '运行中' : '未响应' }}</span></td>
                  <td class="muted small">{{ s.status === 'UP' ? '健康检查 HTTP ' + s.httpStatus : s.httpStatus ? '健康检查返回 HTTP ' + s.httpStatus : '连接失败' }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="card">
            <div class="card-head"><h3>今天经网关的接口调用</h3><span class="badge">{{ stats ? stats.date : '—' }}</span></div>
            <div v-if="statsError" class="card-body"><div class="note danger"><Icon name="alert" :size="16" class="ico" /><div>{{ statsError }}</div></div></div>
            <div v-else-if="stats" class="card-body">
              <div class="row mb-12" style="gap:28px">
                <div><div class="big-number">{{ stats.total.toLocaleString() }}</div><div class="muted small">总调用</div></div>
                <div><div class="big-number" :style="stats.errors ? 'color:var(--warn)' : ''">{{ stats.errors }}</div><div class="muted small">4xx / 5xx 响应</div></div>
                <div><div class="big-number">{{ stats.avgMs.toFixed(1) }}<small class="muted"> ms</small></div><div class="muted small">网关侧平均耗时</div></div>
              </div>
              <div class="stack" style="gap:8px">
                <div v-for="s in stats.byService" :key="s.service" class="row" style="gap:12px">
                  <span class="badge accent" style="width:64px;justify-content:center">{{ s.service }}</span>
                  <div class="progress grow"><div :style="{ width: (s.count / maxService * 100) + '%' }"></div></div>
                  <span class="small num" style="width:150px;text-align:right">{{ s.count.toLocaleString() }} 次<span v-if="s.errors" class="muted"> · {{ s.errors }} 次报错</span></span>
                </div>
              </div>
            </div>
            <div v-else class="card-body"><div class="skeleton" style="height:120px"></div></div>
          </div>
        </div>

        <div class="col">
          <div class="card">
            <div class="card-head"><h3>路由版本</h3><RouterLink to="/routes" class="link small">去路由表</RouterLink></div>
            <div class="card-body">
              <div class="kv">
                <span class="k">工服当前版本</span><span>{{ fmtTime(d.routeVersion) }}</span>
                <span class="k">网关已加载</span><span>{{ fmtTime(d.gatewayRoutes && d.gatewayRoutes.loadedAt) }}</span>
                <span class="k">上次拉取</span><span>{{ fmtTime(d.gatewayRoutes && d.gatewayRoutes.lastAttemptAt) }}</span>
                <span class="k">已加载规则</span><span>{{ (d.gatewayRoutes && d.gatewayRoutes.rules ? d.gatewayRoutes.rules.length : 0) }} 条</span>
              </div>
              <div class="note mt-12" :class="gwError ? 'danger' : synced ? 'ok' : 'warn'">
                <Icon :name="gwError ? 'alert' : synced ? 'check' : 'clock'" :size="16" class="ico" />
                <div v-if="gwError">网关上次拉取失败：{{ gwError }}</div>
                <div v-else-if="synced">网关加载的正是工服当前版本，路由改动已全部生效。</div>
                <div v-else>工服里有新改动，网关会在 5 秒内自动拉取。</div>
              </div>
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h3>入口</h3></div>
            <div class="card-body stack">
              <a class="btn" :href="FRONTEND + '/'" target="_blank" rel="noopener"><Icon name="external" :size="14" />业务前端（学生 / 教学管理）</a>
              <a class="btn" :href="GATEWAY + '/gateway/health'" target="_blank" rel="noopener"><Icon name="activity" :size="14" />网关健康与已加载路由</a>
              <RouterLink to="/routes" class="btn"><Icon name="route" :size="14" />路由表</RouterLink>
              <RouterLink to="/dicts" class="btn"><Icon name="list" :size="14" />数据字典</RouterLink>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
