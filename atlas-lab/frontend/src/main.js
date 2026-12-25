import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router.js';
import { restore } from './store.js';
import './styles.css';
import Icon from './components/Icon.vue';
import { Badge, DictBadge, Kpi, Empty, Modal, Toasts, Bars, Radar } from './components/base.js';

const app = createApp(App);
app.component('Icon', Icon);
for (const [name, c] of Object.entries({ Badge, DictBadge, Kpi, Empty, Modal, Bars, Radar })) app.component(name, c);
// 先恢复会话（校验本地令牌、加载字典），再挂载并触发首个路由
restore().finally(async () => {
  app.use(router);
  // 等首个路由确定后再挂载，避免先闪一下外壳再跳登录页
  try { await router.isReady(); } catch { /* 导航失败也照常挂载，由路由器展示 */ }
  app.mount('#app');
});
