import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router.js';
import { restore } from './store.js';
import './styles.css';
import Icon from './components/Icon.vue';

const app = createApp(App);
app.component('Icon', Icon);

// 先恢复会话再挂载，避免先闪一下登录页
restore().finally(async () => {
  app.use(router);
  try { await router.isReady(); } catch { /* 导航失败也照常挂载 */ }
  app.mount('#app');
});
