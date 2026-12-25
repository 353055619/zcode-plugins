<script setup>
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { login, isAdmin, logout } from '../store.js';

const route = useRoute();
const router = useRouter();
const username = ref('');
const password = ref('');
const busy = ref(false);
const error = ref('');

function fillDemo() { username.value = 'admin'; password.value = 'admin123'; error.value = ''; }

async function submit() {
  busy.value = true;
  error.value = '';
  try {
    await login(username.value.trim(), password.value);
    if (!isAdmin.value) {
      error.value = '工服控制台只对管理员开放，请换管理员账号。';
      logout();
      return;
    }
    router.push(typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/') ? route.query.redirect : '/');
  } catch (e) {
    error.value = e.message || '登录失败';
  } finally {
    busy.value = false;
  }
}
onMounted(fillDemo);
</script>

<template>
  <div class="login">
    <section class="intro">
      <div class="brand" style="padding:0">
        <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--accent)" />
          <path d="M9 22V10h3v4h8v-4h3v12h-3v-5h-8v5z" fill="#fff" opacity=".92" />
        </svg>
        <div><div class="brand-name">工服控制台</div><div class="brand-sub">未来学习工坊 · 平台管理</div></div>
      </div>
      <h1>路由、字典与账号，<br />在这里改，全平台生效</h1>
      <ul class="points">
        <li><b>路由表</b><span>决定网关把哪些路径转给哪个服务；改完 5 秒内生效，可随时启停。</span></li>
        <li><b>数据字典</b><span>挑战状态、难度、项目阶段这些选项的唯一来源，业务页面直接读取。</span></li>
        <li><b>账号</b><span>维护演示用的学生、教师与管理员账号。</span></li>
      </ul>
      <div class="foot">工服控制台是独立界面，由工服服务自己提供，与业务前端分开部署。</div>
    </section>

    <section class="pane">
      <form class="card form" @submit.prevent="submit">
        <h2>管理员登录</h2>
        <p class="muted small mb-16">仅限本机实验环境。没有管理员账号时请联系平台维护者。</p>
        <div v-if="error" class="note danger mb-12"><Icon name="alert" :size="16" class="ico" /><div>{{ error }}</div></div>
        <div class="field"><label for="u">登录名</label><input id="u" v-model="username" class="input" autocomplete="username" placeholder="例如 admin" /></div>
        <div class="field"><label for="p">密码</label><input id="p" v-model="password" type="password" class="input" autocomplete="current-password" placeholder="密码" /></div>
        <button class="btn btn-primary btn-lg" :disabled="busy || !username || !password" type="submit"><span v-if="busy" class="spin"></span><template v-else>登录</template></button>
        <div class="divider"></div>
        <div class="muted small">演示环境已预置管理员账号</div>
        <button type="button" class="quick" @click="fillDemo">
          <span class="avatar">管理</span>
          <span class="grow" style="text-align:left"><b>平台管理员</b><small class="muted">admin / admin123</small></span>
          <span class="badge accent">填入</span>
        </button>
      </form>
    </section>
  </div>
</template>

<style scoped>
.login { min-height: 100vh; display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); }
.intro { background: linear-gradient(160deg, #1f2430 0%, #2a2216 100%); color: #fff; padding: 56px 64px; display: flex; flex-direction: column; justify-content: center; }
.intro h1 { font-size: 34px; line-height: 1.3; letter-spacing: -0.01em; margin: 36px 0 26px; font-weight: 650; }
.points { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 12px; max-width: 520px; }
.points li { display: grid; grid-template-columns: 84px 1fr; gap: 14px; padding: 13px 16px; border-radius: 10px; background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.08); }
.points b { color: #fbd38d; }
.points span { color: #c9d0dd; font-size: 13.5px; line-height: 1.65; }
.foot { margin-top: 36px; font-size: 12.5px; color: #8d95a6; }
.pane { display: flex; align-items: center; justify-content: center; padding: 40px 24px; }
.form { width: 400px; max-width: 100%; padding: 28px; display: flex; flex-direction: column; gap: 12px; }
.quick { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border-strong); background: var(--surface); cursor: pointer; font: inherit; text-align: left; color: var(--text); }
.quick:hover { border-color: var(--accent); background: var(--accent-soft); }
.quick small { display: block; }
@media (max-width: 860px) { .login { grid-template-columns: 1fr; } .intro { display: none; } }
</style>
