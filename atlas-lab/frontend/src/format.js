const pad = (n) => String(n).padStart(2, '0');

export function fmtTime(ms) {
  if (!ms) return '—';
  const d = new Date(Number(ms));
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtDate(ms) {
  if (!ms) return '—';
  const d = new Date(Number(ms));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function relTime(ms) {
  if (!ms) return '—';
  const diff = Date.now() - Number(ms);
  const m = Math.round(diff / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.round(h / 24)} 天前`;
}

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const num = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('zh-CN'));
export const pct = (n, digits = 1) => (n === null || n === undefined ? '—' : `${Number(n).toFixed(digits)}%`);
export const signed = (n, digits = 1) => (n === null || n === undefined ? '—' : `${n > 0 ? '+' : ''}${Number(n).toFixed(digits)}`);
export const money = (n) => (n === null || n === undefined ? '—' : `¥${Number(n).toLocaleString('zh-CN')}`);

export function cut(s, n = 40) {
  if (!s) return '';
  return s.length > n ? s.slice(0, n) + '…' : s;
}
