<script setup>
import { ref, computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { login, DEMO_ACCOUNTS, user } from '../store.js';
import { toast } from '../api.js';

const route = useRoute();
const router = useRouter();
const username = ref('');
const password = ref('');
const busy = ref(false);
const students = DEMO_ACCOUNTS.filter((a) => a.role === 'student');
const teachers = DEMO_ACCOUNTS.filter((a) => a.role === 'teacher');
const canSubmit = computed(() => username.value.trim() && password.value);

async function submit() {
  if (!canSubmit.value || busy.value) return;
  busy.value = true;
  try {
    const u = await login(username.value.trim(), password.value);
    toast(`欢迎回来，${u.name}`, 'ok');
    router.replace(route.query.redirect || '/');
  } catch (e) { /* 已提示 */ } finally { busy.value = false; }
}
function fill(a) { username.value = a.username; password.value = a.password; }
</script>

<template>
  <div class="login">
    <section class="hero">
      <div class="brand-line">
        <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true"><rect x="2" y="2" width="28" height="28" rx="8" fill="#3452d6" /><path d="M10 22V10h3v9h9v3z" fill="#fff" opacity=".92" /><circle cx="21.5" cy="12.5" r="3.2" fill="#fff" opacity=".92" /></svg>
        <div><div class="b">未来学习工坊</div><div class="s">第二课堂之外</div></div>
      </div>
      <h1>带着现实难题来，<br />和一支可以质疑的 Agent 团队共事</h1>
      <p class="lead">平台记下你做过的每一个关键判断。最后，你会在关闭 AI 的新情境里独立作答，证明能力真的留下了。</p>
      <ul class="points">
        <li><b>先写假设</b><span>说清楚你认为什么会导致什么，带数字。</span></li>
        <li><b>委托，但别轻信</b><span>研究员给数据，质疑者找反例，策略师的建议未必经得起突发客流。</span></li>
        <li><b>在沙盘里亲眼看</b><span>调备餐策略，看浪费、排队与成本怎么互相牵制。</span></li>
        <li><b>脱离 AI 答辩</b><span>新情境、新条件，按量规评分，教师签发能力凭证。</span></li>
      </ul>
      <div class="hero-foot">
        <span class="badge" style="background:rgba(255,255,255,.14);color:#e8ecff"><Icon name="cpu" :size="13" />Agent 为本地模拟，无需外部密钥</span>
        <span class="badge" style="background:rgba(255,255,255,.14);color:#e8ecff">客流与成本均为合成数据</span>
      </div>
    </section>
    <section class="panel">
      <form class="card card-pad form" @submit.prevent="submit">
        <h2>进入工坊</h2>
        <p class="muted small mb-16">演示环境，账号已预置。选一个身份直接进入。</p>
        <div class="field mb-12"><label for="u">账号</label><input id="u" class="input" v-model="username" placeholder="例如 student" autocomplete="username" /></div>
        <div class="field mb-16"><label for="p">密码</label><input id="p" class="input" type="password" v-model="password" placeholder="例如 student123" autocomplete="current-password" /></div>
        <button class="btn btn-primary btn-lg btn-block" :disabled="!canSubmit || busy"><span v-if="busy" class="spin"></span><span>{{ busy ? '登录中…' : '登录' }}</span></button>
        <div class="divider"></div>
        <div class="card-title mb-8">学生</div>
        <div class="quick">
          <button v-for="a in students" :key="a.username" type="button" class="quick-item" @click="fill(a)">
            <span class="avatar">{{ a.name.slice(-2) }}</span><span><b>{{ a.name }}</b><small>{{ a.className }}</small></span>
          </button>
        </div>
        <div class="card-title mb-8 mt-12">教师 / 教学管理</div>
        <div class="quick">
          <button v-for="a in teachers" :key="a.username" type="button" class="quick-item" @click="fill(a)">
            <span class="avatar">{{ a.name.slice(-2) }}</span><span><b>{{ a.name }}</b><small>{{ a.title }}</small></span>
          </button>
        </div>
        <p class="muted small mt-16">工服控制台（路由表、数据字典）在 <a href="http://127.0.0.1:18110/admin/" target="_blank" rel="noopener">另一个独立界面</a>，使用管理员账号 admin 登录。</p>
      </form>
    </section>
  </div>
</template>

<style scoped>
.login { min-height: 100vh; display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(360px, 0.9fr); }
.hero { background: linear-gradient(160deg, #1f2a55 0%, #3452d6 78%, #4b6ae6 100%); color: #fff; padding: 48px 56px; display: flex; flex-direction: column; gap: 22px; }
.brand-line { display: flex; align-items: center; gap: 12px; }
.brand-line .b { font-weight: 700; }
.brand-line .s { font-size: 12px; opacity: .75; }
h1 { font-size: 34px; line-height: 1.3; letter-spacing: -0.01em; font-weight: 700; max-width: 560px; margin-top: 20px; }
.lead { font-size: 16px; opacity: .9; max-width: 520px; }
.points { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 14px; max-width: 560px; }
.points li { display: grid; grid-template-columns: 140px 1fr; gap: 14px; padding: 12px 14px; background: rgba(255,255,255,.08); border-radius: 10px; border: 1px solid rgba(255,255,255,.12); }
.points b { font-weight: 650; }
.points span { opacity: .88; font-size: 14px; }
.hero-foot { margin-top: auto; display: flex; gap: 8px; flex-wrap: wrap; }
.panel { display: flex; align-items: center; justify-content: center; padding: 32px; background: var(--bg); }
.form { width: 100%; max-width: 420px; }
.quick { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.quick-item { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); cursor: pointer; font: inherit; text-align: left; color: var(--text); }
.quick-item:hover { border-color: var(--accent-line); background: var(--accent-soft); }
.quick-item small { display: block; color: var(--text-3); font-size: 12px; }
@media (max-width: 900px) { .login { grid-template-columns: 1fr; } .hero { padding: 32px 24px; } h1 { font-size: 26px; } .points li { grid-template-columns: 1fr; } }
</style>
