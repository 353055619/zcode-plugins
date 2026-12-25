// 通用小组件：徽标、字典徽标、指标块、空状态、弹层、轻提示、雷达图与柱状图。
import { toasts, dismiss, trail } from '../api.js';
import { dictLabel, dictColor } from '../store.js';
import Icon from './Icon.vue';

export const Badge = {
  props: { color: { type: String, default: 'gray' } },
  template: `<span class="badge" :class="color"><slot /></span>`,
};

export const DictBadge = {
  props: { type: String, required: true, code: String, fallback: String, plain: Boolean },
  setup: () => ({ dictLabel, dictColor }),
  template: `<span v-if="plain">{{ dictLabel(type, code, fallback) }}</span><span v-else class="badge" :class="dictColor(type, code)">{{ dictLabel(type, code, fallback) }}</span>`,
};

export const Kpi = {
  props: { label: String, value: [String, Number], unit: String, foot: String, tone: String, icon: String },
  components: { Icon },
  template: `
    <div class="kpi" :class="tone">
      <div class="label"><Icon v-if="icon" :name="icon" :size="14" />{{ label }}</div>
      <div class="value">{{ value }}<small v-if="unit">{{ unit }}</small></div>
      <div class="foot" v-if="foot">{{ foot }}</div>
    </div>`,
};

export const Empty = {
  props: { icon: { type: String, default: 'compass' }, title: String, text: String },
  components: { Icon },
  template: `
    <div class="empty">
      <div class="ring"><Icon :name="icon" :size="24" /></div>
      <h3>{{ title }}</h3>
      <p v-if="text">{{ text }}</p>
      <div class="row" style="justify-content:center"><slot /></div>
    </div>`,
};

export const Modal = {
  props: { open: Boolean, title: String, wide: Boolean },
  emits: ['close'],
  components: { Icon },
  template: `
    <div v-if="open" class="modal-mask" @click.self="$emit('close')">
      <div class="modal" :class="{ wide }" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>{{ title }}</h3><button class="btn btn-ghost btn-sm" @click="$emit('close')" aria-label="关闭"><Icon name="x" /></button></div>
        <div class="modal-body"><slot /></div>
        <div class="modal-foot" v-if="$slots.foot"><slot name="foot" /></div>
      </div>
    </div>`,
};

export const Toasts = {
  setup: () => ({ toasts, dismiss }),
  template: `
    <div class="toasts">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="t.kind">
        <span>{{ t.text }}</span>
        <span class="x" @click="dismiss(t.id)">关闭</span>
      </div>
    </div>`,
};

/** 柱状图：items = [{ label, values: [{ key, value }] }]，series = [{ key, name, color }] */
export const Bars = {
  props: { items: Array, series: Array, height: { type: Number, default: 180 } },
  computed: {
    view() {
      const items = this.items || [];
      const max = Math.max(1, ...items.flatMap((i) => i.values.map((v) => v.value || 0)));
      const w = 760, h = this.height, padL = 36, padB = 28, padT = 8;
      const iw = (w - padL - 8) / Math.max(1, items.length);
      const bw = Math.max(3, (iw - 10) / Math.max(1, this.series.length));
      const bars = [];
      items.forEach((it, i) => {
        const x0 = padL + i * iw + 5;
        it.values.forEach((v, j) => {
          const bh = (h - padT - padB) * ((v.value || 0) / max);
          bars.push({ x: x0 + j * bw, y: h - padB - bh, w: Math.max(2, bw - 1), h: bh, color: (this.series.find((s) => s.key === v.key) || {}).color || '#999', label: it.label, name: (this.series.find((s) => s.key === v.key) || {}).name, value: v.value });
        });
      });
      return { w, h, bars, max, padL, padB, iw };
    },
    yTicks() {
      const n = 4;
      return Array.from({ length: n + 1 }, (_, i) => Math.round((this.view.max * i) / n));
    },
  },
  template: `
    <svg :viewBox="'0 0 ' + view.w + ' ' + view.h" style="width:100%;height:auto" role="img">
      <g v-for="(t, i) in yTicks" :key="i">
        <line :x1="view.padL" :x2="view.w - 8" :y1="view.h - view.padB - (view.h - 8 - view.padB) * i / yTicks.length + 0" :y2="view.h - view.padB - (view.h - 8 - view.padB) * i / yTicks.length" stroke="#e6e9f0" stroke-width="1" />
        <text :x="view.padL - 6" :y="view.h - view.padB - (view.h - 8 - view.padB) * i / yTicks.length + 4" text-anchor="end" font-size="10" fill="#9aa2b2">{{ t }}</text>
      </g>
      <rect v-for="(b, i) in view.bars" :key="i" :x="b.x" :y="b.y" :width="b.w" :height="b.h" :fill="b.color" rx="1.5">
        <title>{{ b.label }} · {{ b.name }}：{{ b.value }}</title>
      </rect>
      <text v-for="(it, i) in items" :key="'l' + i" :x="view.padL + i * view.iw + view.iw / 2" :y="view.h - 10" text-anchor="middle" font-size="10.5" fill="#6b7385">{{ it.label }}</text>
    </svg>`,
};

/** 雷达图：axes = ['问题界定', ...]，series = [{ name, color, values: [0..100] }] */
export const Radar = {
  props: { axes: Array, series: Array, size: { type: Number, default: 300 } },
  computed: {
    geom() {
      const n = (this.axes || []).length || 1;
      const c = 150, R = 112;
      const pt = (i, r) => { const a = (-Math.PI / 2) + (i * 2 * Math.PI) / n; return [c + r * Math.cos(a), c + r * Math.sin(a)]; };
      const rings = [0.25, 0.5, 0.75, 1].map((f) => this.axes.map((_, i) => pt(i, R * f).join(',')).join(' '));
      const spokes = this.axes.map((_, i) => [c, c, ...pt(i, R)]);
      const labels = this.axes.map((a, i) => { const [x, y] = pt(i, R + 18); return { x, y, t: a.name || a }; });
      const polys = (this.series || []).map((s) => ({ ...s, points: s.values.map((v, i) => pt(i, (Math.max(0, Math.min(100, v || 0)) / 100) * R).join(',')).join(' ') }));
      const dots = (this.series || []).map((s) => ({ ...s, pts: s.values.map((v, i) => pt(i, (Math.max(0, Math.min(100, v || 0)) / 100) * R)) }));
      return { rings, spokes, labels, polys, dots, c };
    },
  },
  template: `
    <svg :viewBox="'0 0 300 300'" :style="{ width: size + 'px', height: size + 'px' }" role="img" aria-label="能力雷达图">
      <polygon v-for="(r, i) in geom.rings" :key="i" :points="r" fill="none" stroke="#e2e6ee" />
      <line v-for="(s, i) in geom.spokes" :key="'s' + i" :x1="s[0]" :y1="s[1]" :x2="s[2]" :y2="s[3]" stroke="#e2e6ee" />
      <polygon v-for="(p, i) in geom.polys" :key="'p' + i" :points="p.points" :fill="p.color" fill-opacity="0.16" :stroke="p.color" stroke-width="2" stroke-linejoin="round" />
      <template v-for="(s, i) in geom.dots" :key="'d' + i">
        <circle v-for="(d, j) in s.pts" :key="j" :cx="d[0]" :cy="d[1]" r="3.2" :fill="s.color" />
      </template>
      <text v-for="(l, i) in geom.labels" :key="'l' + i" :x="l.x" :y="l.y + 4" text-anchor="middle" font-size="12" fill="#4b5468" font-weight="600">{{ l.t }}</text>
    </svg>`,
};

export const TrailDrawer = {
  props: { open: Boolean },
  emits: ['close'],
  components: { Icon },
  setup: () => ({ trail, fmt: (at) => new Date(at).toTimeString().slice(0, 8) }),
  template: `
    <div v-if="open">
      <div class="drawer-mask" @click="$emit('close')"></div>
      <aside class="drawer" aria-label="请求链路">
        <div class="modal-head"><div><h3>请求链路</h3><div class="muted small">本页最近 60 次接口调用，每次都有网关分配的请求 ID</div></div><button class="btn btn-ghost btn-sm" @click="$emit('close')" aria-label="关闭"><Icon name="x" /></button></div>
        <div class="scroll-body">
          <div v-if="!trail.length" class="empty">还没有请求</div>
          <table v-else class="table">
            <thead><tr><th>时间</th><th>请求</th><th>状态</th><th>耗时</th><th>请求 ID</th></tr></thead>
            <tbody>
              <tr v-for="t in trail" :key="t.id + t.at">
                <td class="mono">{{ fmt(t.at) }}</td>
                <td><span class="badge" :class="t.service" style="margin-right:6px">{{ t.service }}</span><span class="mono">{{ t.method }} {{ t.path }}</span></td>
                <td><span class="badge" :class="t.status < 400 ? 'green' : t.status < 500 ? 'orange' : 'red'">{{ t.status }}</span></td>
                <td class="mono">{{ t.ms }} ms</td>
                <td class="mono small">{{ t.id }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </aside>
    </div>`,
};
