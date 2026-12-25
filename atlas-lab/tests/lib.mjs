// 六条用户旅程的可复用步骤。所有请求都经网关，带请求 ID。
// 既是自动化验收的用例，也是演示数据播种脚本的组成部分。

export const GATEWAY = process.env.ATLAS_GATEWAY || 'http://127.0.0.1:18100';

export const ACCOUNTS = {
  student: { username: 'student', password: 'student123', id: 's1', name: '李明' },
  student2: { username: 'student2', password: 'student2', id: 's2', name: '赵雨桐' },
  student3: { username: 'student3', password: 'student3', id: 's3', name: '陈浩' },
  student4: { username: 'student4', password: 'student4', id: 's4', name: '孙倩' },
  teacher: { username: 'teacher', password: 'teacher123', id: 't1', name: '王慧' },
  admin: { username: 'admin', password: 'admin123', id: 'adm', name: '平台管理员' },
};

export const seenRequestIds = [];

export async function api(method, path, { token, body, headers } = {}) {
  const h = { Accept: 'application/json', ...(headers || {}) };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(GATEWAY + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const requestId = res.headers.get('x-request-id');
  if (requestId) seenRequestIds.push(requestId);
  let json = null;
  const text = await res.text();
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, json, requestId, data: json && json.ok ? json.data : null };
}

export async function login(acc) {
  const r = await api('POST', '/api/common/auth/login', { body: { username: acc.username, password: acc.password } });
  if (r.status !== 200) throw new Error(`登录失败 ${acc.username}: ${JSON.stringify(r.json)}`);
  return r.data.token;
}

export async function loginAll() {
  const out = {};
  for (const [k, acc] of Object.entries(ACCOUNTS)) out[k] = await login(acc);
  return out;
}

// 策略师在常规周会选出的"漂亮方案"，以及一个三个情境都能过的稳健方案（校准工具里验证过）
export const TRAP_PARAMS = { forecast: 'rolling', ratio: 1.06, buffer: 0, batches: 1, surgeReserve: 0, serviceInvest: 0.1, simplify: 0.3 };
export const ROBUST_PARAMS = { forecast: 'realtime', ratio: 1.0, buffer: 0.03, batches: 4, surgeReserve: 0.3, serviceInvest: 0.2, simplify: 0.2 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runSandbox(token, projectId, params, scenario, extra = {}) {
  const r = await api('POST', '/api/learn/sandbox/run', { token, body: { projectId, params, scenario, ...extra } });
  if (r.status !== 200) throw new Error(`沙盘运行失败: ${JSON.stringify(r.json)}`);
  return r.data;
}

// ---------- 旅程 ①：教师发布挑战 → 学生领取 → 诊断与个性化学习计划 ----------
export async function journey1(tokens, { challengeId = 'ch_hotwater', student = 'student2', answers = { q1: 1, q2: 0, q3: 1, q4: 3, q5: 1 } } = {}) {
  const t = tokens.teacher, s = tokens[student];
  const before = await api('GET', `/api/learn/challenges/${challengeId}`, { token: t });
  if (before.data.status !== 'published') {
    const pub = await api('POST', `/api/learn/challenges/${challengeId}/publish`, { token: t });
    if (pub.status !== 200) throw new Error(`发布失败: ${JSON.stringify(pub.json)}`);
  }
  const hall = await api('GET', '/api/learn/challenges', { token: s });
  const visible = hall.data.find((c) => c.id === challengeId);
  if (!visible) throw new Error('学生在大厅里看不到刚发布的挑战');
  const existing = await api('GET', '/api/learn/projects/mine', { token: s });
  let project = existing.data.find((p) => p.challengeId === challengeId && p.status !== 'credentialed');
  let diagnosticId;
  if (!project) {
    const claim = await api('POST', '/api/learn/projects/claim', { token: s, body: { challengeId } });
    if (claim.status !== 200) throw new Error(`领取失败: ${JSON.stringify(claim.json)}`);
    project = claim.data;
    diagnosticId = claim.data.tasks.find((x) => x.kind === 'diagnostic').link.diagnosticId;
  } else {
    const d = await api('GET', `/api/assess/diagnostics/project/${project.id}`, { token: s });
    diagnosticId = d.data.id;
  }
  let diag = await api('GET', `/api/assess/diagnostics/${diagnosticId}`, { token: s });
  if (diag.data.status === 'pending') {
    const sub = await api('POST', `/api/assess/diagnostics/${diagnosticId}/submit`, { token: s, body: { answers } });
    if (sub.status !== 200) throw new Error(`诊断提交失败: ${JSON.stringify(sub.json)}`);
    diag = sub;
  }
  const tasks = await api('GET', '/api/learn/tasks/mine', { token: s });
  const detail = await api('GET', `/api/learn/projects/${project.id}`, { token: s });
  return { project: detail.data, diagnostic: diag.data, tasks: tasks.data, hallVisible: !!visible };
}

// ---------- 旅程 ②：假设 → 研究员 → 质疑者 → 查证 → 裁决 ----------
export async function journey2(tokens, { project, hypothesisText, verdict = 'reject', evidence = true } = {}) {
  const token = tokens.student;
  const hyp = await api('POST', `/api/learn/projects/${project.id}/hypotheses`, { token, body: { text: hypothesisText } });
  if (hyp.status !== 200) throw new Error(`假设失败: ${JSON.stringify(hyp.json)}`);
  const researcher = await api('POST', `/api/learn/projects/${project.id}/agent-tasks`, { token, body: { agent: 'researcher', taskType: 'analyze_hypothesis', hypothesisId: hyp.data.id } });
  if (researcher.status !== 200) throw new Error(`委托研究员失败: ${JSON.stringify(researcher.json)}`);
  const questioner = await api('POST', `/api/learn/projects/${project.id}/agent-tasks`, { token, body: { agent: 'questioner', taskType: 'challenge_hypothesis', hypothesisId: hyp.data.id } });
  if (questioner.status !== 200) throw new Error(`委托质疑者失败: ${JSON.stringify(questioner.json)}`);
  const strategist = await api('POST', `/api/learn/projects/${project.id}/agent-tasks`, { token, body: { agent: 'strategist', taskType: 'optimize' } });
  if (strategist.status !== 200) throw new Error(`委托策略师失败: ${JSON.stringify(strategist.json)}`);
  const params = strategist.data.output.suggestion.params;
  const normal = await runSandbox(token, project.id, params, 'normal', { label: '策略师方案 · 常规周', agentTaskId: strategist.data.id });
  let surge = null;
  if (evidence) surge = await runSandbox(token, project.id, params, 'surge', { label: '策略师方案 · 突发周', agentTaskId: strategist.data.id });
  const v = await api('POST', `/api/learn/agent-tasks/${strategist.data.id}/verdict`, {
    token,
    body: { verdict, reasoning: evidence ? '突发周缺餐率超过约束，策略师只看了常规周数据，驳回并自行加入机动产能。' : '数字很漂亮，直接采纳。', evidenceRunIds: evidence && surge ? [surge.runId] : [] },
  });
  if (v.status !== 200) throw new Error(`裁决失败: ${JSON.stringify(v.json)}`);
  const decisions = await api('GET', `/api/learn/projects/${project.id}/timeline`, { token });
  return { hypothesis: hyp.data, researcher: researcher.data, questioner: questioner.data, strategist: strategist.data, normal: normal.result, surge: surge && surge.result, verdict: v.data, timeline: decisions.data };
}

// ---------- 旅程 ③：运行沙盘 → 发现约束冲突 → 修订方案 → 对比两版 ----------
export async function journey3(tokens, { project, v1Params = TRAP_PARAMS, v2Params = ROBUST_PARAMS, v1Label = '按策略师建议' } = {}) {
  const token = tokens.student;
  const v1 = await api('POST', `/api/learn/projects/${project.id}/plans`, { token, body: { title: v1Label, summary: '采用策略师在常规周寻优的参数：滚动预测、少备餐、精简菜品。', params: v1Params } });
  if (v1.status !== 200) throw new Error(`创建方案 v1 失败: ${JSON.stringify(v1.json)}`);
  const n1 = await runSandbox(token, project.id, v1Params, 'normal', { planId: v1.data.id, label: 'v1 · 常规周' });
  const s1 = await runSandbox(token, project.id, v1Params, 'surge', { planId: v1.data.id, label: 'v1 · 突发周' });
  const conflict = s1.result.constraints.filter((c) => !c.passed).map((c) => c.label);
  if (n1.result.passed !== true) throw new Error('预期 v1 在常规周通过');
  if (conflict.length === 0) throw new Error('预期 v1 在突发周出现约束冲突');
  const v2 = await api('POST', `/api/learn/projects/${project.id}/plans`, { token, body: { title: '加入实时校正与机动产能', summary: '改为实时校正，预留 30% 高峰机动产能，窗口投入提高到 20%，用少量剩余换取突发周不缺餐。', params: v2Params, revisionReason: 'v1 在突发周缺餐率超约束，原因是预测看不到突发且没有机动产能。' } });
  if (v2.status !== 200) throw new Error(`创建方案 v2 失败: ${JSON.stringify(v2.json)}`);
  const runs = {};
  for (const sc of ['normal', 'surge', 'supply']) runs[sc] = await runSandbox(token, project.id, v2Params, sc, { planId: v2.data.id, label: `v2 · ${sc}` });
  const cmp = await api('GET', `/api/learn/projects/${project.id}/plans/compare?planA=${v1.data.id}&planB=${v2.data.id}`, { token });
  if (cmp.status !== 200) throw new Error(`对比失败: ${JSON.stringify(cmp.json)}`);
  return { v1: v1.data, v2: v2.data, conflict, v1Normal: n1.result, v1Surge: s1.result, v2Runs: Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, v.result])), compare: cmp.data };
}

// ---------- 旅程 ⑤：提交作品与证据 → 退回 → 修改重交 → 复核 ----------
export async function journey5(tokens, { project, plan, evidenceRunIds, returnNote = '方案说明没有解释为什么选 30% 机动产能，请补充依据并重交。' } = {}) {
  const s = tokens.student, t = tokens.teacher;
  const mine = await api('GET', '/api/assess/submissions/mine', { token: s });
  let pending = mine.data.find((x) => x.projectId === project.id && x.status === 'pending');
  let sub;
  if (!pending) {
    sub = await api('POST', '/api/assess/submissions', { token: s, body: { projectId: project.id, planId: plan.id, evidenceRunIds, note: '附三情境运行证据。' } });
    if (sub.status !== 200) throw new Error(`提交失败: ${JSON.stringify(sub.json)}`);
  } else sub = { data: pending };
  const queue = await api('GET', '/api/assess/submissions?status=pending', { token: t });
  const inQueue = queue.data.find((x) => x.id === sub.data.id);
  if (!inQueue) throw new Error('教师待评审列表里没有这份作品');
  const returned = await api('POST', `/api/assess/submissions/${sub.data.id}/review`, { token: t, body: { decision: 'return', note: returnNote } });
  if (returned.status !== 200) throw new Error(`退回失败: ${JSON.stringify(returned.json)}`);
  const tasksAfterReturn = await api('GET', '/api/learn/tasks/mine', { token: s });
  const reviseTask = tasksAfterReturn.data.find((x) => x.kind === 'revise' && x.status === 'todo' && x.projectId === project.id);
  if (!reviseTask) throw new Error('退回后学生没有收到修改任务');
  const v3 = await api('POST', `/api/learn/projects/${project.id}/plans`, { token: s, body: { title: '补充依据的方案', summary: '沿用稳健参数，并补充说明：30% 机动产能覆盖突发周 35% 的客流增量，20% 窗口投入把排队压回现状以下。', params: plan.params, revisionReason: '教师要求补充机动产能与窗口投入的选择依据。' } });
  if (v3.status !== 200) throw new Error(`重提方案失败: ${JSON.stringify(v3.json)}`);
  const ev = [];
  for (const sc of ['normal', 'surge', 'supply']) ev.push((await runSandbox(s, project.id, plan.params, sc, { planId: v3.data.id, label: `v3 · ${sc}` })).runId);
  const resub = await api('POST', '/api/assess/submissions', { token: s, body: { projectId: project.id, planId: v3.data.id, evidenceRunIds: ev, note: '已补充依据并重新跑了三个情境。' } });
  if (resub.status !== 200) throw new Error(`重交失败: ${JSON.stringify(resub.json)}`);
  const passed = await api('POST', `/api/assess/submissions/${resub.data.id}/review`, { token: t, body: { decision: 'pass', note: '依据充分，三情境都站得住，可以参加答辩。' } });
  if (passed.status !== 200) throw new Error(`复核失败: ${JSON.stringify(passed.json)}`);
  const detail = await api('GET', `/api/learn/projects/${project.id}`, { token: s });
  return { returned: returned.data, resubmitted: resub.data, passed: passed.data, plan: v3.data, project: detail.data, reviseTask };
}

// ---------- 旅程 ⑥：关闭 AI 答辩 → 按量规评估 → 签发凭证 → 档案与下一次挑战 ----------
export const GOOD_ANSWERS = {
  q1: '周三下午全校讲座，午餐客流比平时多三成，而且集中在 12:00 前后。首先要守住的是平均排队时间不高于现状，以及不能让更多学生未就餐。',
  q2: '把高峰机动产能从 0 调到 25%，启动后会增加加急备餐和增开窗口的成本；再把服务窗口投入提高到 20%，预算会多出一块，用减少剩余省下的钱来抵。',
  q3: '1775',
  q4: '1',
  q5: '盯住平均排队时间，超过 6 分钟就要改；还有未就餐人数占比，超过 1.5% 就要改。',
};

export async function journey6(tokens, { project, answers = GOOD_ANSWERS, adjust = {} } = {}) {
  const s = tokens.student, t = tokens.teacher;
  const start = await api('POST', '/api/assess/defenses/start', { token: s, body: { projectId: project.id } });
  if (start.status !== 200) throw new Error(`开始答辩失败: ${JSON.stringify(start.json)}`);
  const defense = start.data;
  const aiAttempt = await api('POST', `/api/learn/projects/${project.id}/agent-tasks`, { token: s, body: { agent: 'researcher', taskType: 'analyze_hypothesis' } });
  const filled = {};
  for (const q of defense.questions) filled[q.id] = answers[q.id] ?? '';
  const submit = await api('POST', `/api/assess/defenses/${defense.id}/submit`, { token: s, body: { answers: filled } });
  if (submit.status !== 200) throw new Error(`答辩提交失败: ${JSON.stringify(submit.json)}`);
  const queue = await api('GET', '/api/assess/defenses?status=evaluated', { token: t });
  const sign = await api('POST', `/api/assess/defenses/${defense.id}/sign`, { token: t, body: { scores: adjust, note: '新情境下能独立拆解前提并做出取舍。' } });
  if (sign.status !== 200) throw new Error(`签发失败: ${JSON.stringify(sign.json)}`);
  const profile = await api('GET', '/api/assess/profile', { token: s });
  const verify = await api('GET', `/api/assess/credentials/verify?code=${sign.data.credential.code}`);
  const detail = await api('GET', `/api/learn/projects/${project.id}`, { token: s });
  return { defense, aiAttempt, evaluated: submit.data, inQueue: !!queue.data.find((d) => d.id === defense.id), signed: sign.data, profile: profile.data, verify, project: detail.data };
}

export { sleep, runSandbox };
