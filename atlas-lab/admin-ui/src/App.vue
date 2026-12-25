<script setup>
// 控制台外壳：石墨侧栏 + 顶栏（路由同步状态、请求链路、当前管理员）。
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { user, logout } from './store.js';
import { trail, GATEWAY, FRONTEND } from './api.js';
import Toasts from './components/Toasts.vue';

const route = useRoute();
const router = useRouter();
const trailOpen = ref(false);
const NAV = [
  { to: '/', icon: 'grid', title: '总览' },
  { to: '/routes', icon: 'route', title: '路由表' },
  { to: '/dicts', icon: 'list', title: '数据字典' },
  { to: '/users', icon: 'users', title: '账号' },
];
const isOn = (to) => (to === '/' ? route.path === '/' : route.path.startsWith(to));
const fmt = (at) => new Date(at).toTimeString().slice(0, 8);
const onKey = (e) => { if (e.key === 'Escape') trailOpen.value = false; };
watch(() => route.fullPath, () => { trailOpen.value = false; });
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
function signOut() { logout(); router.push('/login'); }
</script>

<template>
  <router-view v-if="route.path === '/login'" />
  <div v-else class="shell">
    <aside class="side">
      <RouterLink to="/" class="brand">
        <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--accent)" />
          <path d="M9 22V10h3v4h8v-4h3v12h-3v-5h-8v5z" fill="#fff" opacity=".92" />
        </svg>
        <div><div class="brand-name">工服控制台</div><div class="brand-sub">未来学习工坊</div></div>
      </RouterLink>
      <nav class="nav">
        <RouterLink v-for="n in NAV" :key="n.to" :to="n.to" class="nav-item" :class="{ on: isOn(n.to) }"><Icon :name="n.icon" :size="17" /><span>{{ n.title }}</span></RouterLink>
      </nav>
      <div class="side-foot">这里的改动直接生效：网关每 5 秒读取路由表，字典被各业务服务按需拉取。</div>
    </aside>

    <div class="main">
      <header class="topbar">
        <h1 class="page-title">{{ route.meta.title }}</h1>
        <div class="grow"></div>
        <a class="btn btn-ghost btn-sm" :href="FRONTEND + '/'" target="_blank" rel="noopener" title="新窗口打开学生 / 教学管理端"><Icon name="external" :size="14" />业务前端</a>
        <a class="btn btn-ghost btn-sm" :href="GATEWAY + '/gateway/health'" target="_blank" rel="noopener" title="新窗口打开网关健康页"><Icon name="activity" :size="14" />网关健康</a>
        <button class="btn btn-ghost btn-sm" @click="trailOpen = true" title="本页的接口调用与请求 ID"><Icon name="route" :size="14" />请求链路<span class="badge gray">{{ trail.length }}</span></button>
        <div class="row" style="gap:8px">
          <span class="avatar">{{ (user && user.name || '?').slice(-2) }}</span>
          <span class="small"><b>{{ user && user.name }}</b><span class="muted"> · 管理员</span></span>
          <button class="btn btn-ghost btn-sm" @click="signOut"><Icon name="logout" :size="14" />退出</button>
        </div>
      </header>
      <main class="content"><RouterView /></main>
    </div>

    <div v-if="trailOpen">
      <div class="drawer-mask" @click="trailOpen = false"></div>
      <aside class="drawer" aria-label="请求链路">
        <div class="modal-head"><div><h3>请求链路</h3><div class="muted small">本页最近 60 次接口调用，每次都有请求 ID</div></div><button class="btn btn-ghost btn-sm" @click="trailOpen = false" aria-label="关闭"><Icon name="x" :size="16" /></button></div>
        <div class="scroll-body">
          <div v-if="!trail.length" class="empty">还没有请求</div>
          <table v-else class="table">
            <thead><tr><th>时间</th><th>请求</th><th>状态</th><th>耗时</th><th>请求 ID</th></tr></thead>
            <tbody><tr v-for="(t, i) in trail" :key="t.at + i">
              <td class="mono nowrap">{{ fmt(t.at) }}</td>
              <td class="mono">{{ t.method }} {{ t.path }}</td>
              <td><span class="badge" :class="t.status < 400 ? 'green' : t.status < 500 ? 'orange' : 'red'">{{ t.status }}</span></td>
              <td class="mono nowrap">{{ t.ms }} ms</td>
              <td class="mono small">{{ t.id || '—' }}</td>
            </tr></tbody>
          </table>
        </div>
      </aside>
    </div>
    <Toasts />
  </div>
</template>
