import { onMounted, onBeforeUnmount } from 'vue';

/**
 * 页面可见时每隔一段时间拉一次最新数据。
 * 用于会变化的队列（待评审作品、待签发答辩、今日任务），对方操作后不用手动刷新。
 */
export function usePolling(fn, ms = 8000) {
  let timer = null;
  const run = () => { if (document.visibilityState === 'visible') fn(); };
  onMounted(() => { timer = setInterval(run, ms); document.addEventListener('visibilitychange', run); });
  onBeforeUnmount(() => { clearInterval(timer); document.removeEventListener('visibilitychange', run); });
}
