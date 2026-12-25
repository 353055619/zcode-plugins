// 学生端共用：项目阶段顺序、任务到页面的跳转。
import { dictItems } from '../../store.js';

export const STAGES = ['claimed', 'diagnosing', 'active', 'submitted', 'reviewed', 'defending', 'credentialed'];

export function stageIndex(status) {
  if (status === 'returned') return 2;
  return Math.max(0, STAGES.indexOf(status));
}

/** 把一条任务映射到能完成它的页面。 */
export function taskRoute(task) {
  const pid = task.projectId;
  const link = task.link || {};
  switch (task.kind) {
    case 'diagnostic': return link.diagnosticId ? `/diagnostic/${link.diagnosticId}` : `/projects/${pid}`;
    case 'micro': return link.microTaskId ? `/micro/${link.microTaskId}` : null;
    case 'hypothesis':
    case 'delegate': return `/projects/${pid}/collaborate`;
    case 'sandbox': return `/projects/${pid}/sandbox`;
    case 'plan': return `/projects/${pid}/plan`;
    case 'submit':
    case 'revise': return `/projects/${pid}/submit`;
    case 'defense': return `/projects/${pid}/defense`;
    case 'profile': return '/profile';
    case 'claim': return '/challenges';
    default: return pid ? `/projects/${pid}` : null;
  }
}

export const SOURCE_LABEL = { plan: '学习计划', teacher: '教师下发', system: '系统' };
export const AGENT_NAMES = { researcher: '研究员', questioner: '质疑者', strategist: '策略师' };
export const AGENT_DESC = {
  researcher: '读数据、做对照实验，给出带依据的发现',
  questioner: '专门找反例，并告诉你怎么验证它',
  strategist: '在数据上寻优，给出看起来最优的参数组合',
};
export const TASK_TYPES = {
  researcher: [{ type: 'analyze_hypothesis', label: '分析我的假设' }, { type: 'data_profile', label: '数据画像' }],
  questioner: [{ type: 'challenge_hypothesis', label: '质疑这条假设' }, { type: 'challenge_plan', label: '质疑当前方案' }],
  strategist: [{ type: 'optimize', label: '方案寻优' }, { type: 'sensitivity', label: '敏感度分析' }],
};

export const COLORS = ['#3452d6', '#0f7b6c', '#d97706', '#c0362c', '#6a4fc1', '#2b6cb0'];

export function difficultyLabel(code) {
  return (dictItems('challenge.level').find((i) => i.code === code) || {}).label || code;
}
