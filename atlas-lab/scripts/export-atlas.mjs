#!/usr/bin/env node
// 生成 atlas-lab 的业务能力版图数据，供「业务能力版图工作台」插件（business-atlas）直接打开。
//
//   接口清单   从各服务的 Java 控制器读取：方法、路径、允许的角色
//   请求量     从网关的访问统计读取：按接口、按天的真实调用次数（服务没启动时不写）
//   其余内容   下面手工维护的业务梳理：领域、功能模块、能力、页面、旅程
//
// 写入走插件自己的存储代码，产出的目录和在面板里新建的完全一样。
//
// 用法：node scripts/export-atlas.mjs [输出目录]
// 默认写到 atlas-lab/atlas/。目标目录里已经有版图时拒绝覆盖，面板里的手工修改优先。

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blankState, createCapability, createEndpoint, createJourney, createModule, createPage, createService, createStep } from '../../ui-plugins/business-atlas/src/shared/model.ts';
import { SystemStore } from '../../ui-plugins/business-atlas/src/server/store.ts';
import { NodeStorage } from '../../ui-plugins/business-atlas/src/server/node-storage.ts';
import { ACCOUNTS, api, login } from '../tests/lib.mjs';

const LAB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(LAB, '..');

const SYSTEM_NAME = '第二课堂之外 · 未来学习工坊';
const SYSTEM_DESC = '学生带着校园里的真实难题，和一支可以质疑的 Agent 团队共事：自己写假设、决定委托什么、在沙盘里做实验、用证据驳回站不住的建议，最后关掉 AI 在没见过的情境里证明能力留下来了；教师据此回放、干预、签发能力凭证。'
  + '实验系统由 API 网关、工服、学习任务与智能协作、实践评估与能力档案四个 Spring Boot 微服务，加业务前端和工服控制台组成。'
  + '接口清单和请求量由 scripts/export-atlas.mjs 从代码和网关访问统计生成，请求量是本机验收时真实发生的调用。';

const REPO_URL = 'https://github.com/353055619/zcode-plugins/tree/main/atlas-lab';
const API_DOC = 'atlas-lab/docs/api.md';
const FRONTEND = 'http://127.0.0.1:18180'; // 业务前端：学生端 + 教学管理端
const CONSOLE = 'http://127.0.0.1:18110/admin/'; // 工服控制台：仅管理员

/* ---------- 微服务 ---------- */

/**
 * prefix 是经网关访问时的路径前缀，网关转发时会去掉它；/internal/** 是服务之间直连的接口，不带前缀。
 * open 表示没有角色限制时的访问范围：业务接口要登录，网关和前端自己的接口不用登录。
 */
const SERVICES = [
  { id: 'svc_frontend', key: 'frontend', name: '业务前端（18180）', code: 'frontend', dir: 'frontend', open: '无需登录' },
  { id: 'svc_gateway', key: 'gateway', name: 'API 网关（18100）', code: 'gateway', dir: 'gateway', prefix: '', open: '无需登录' },
  { id: 'svc_common', key: 'common', name: '工服（18110）', code: 'common-service', dir: 'common-service', prefix: '/api/common', open: '任意登录用户' },
  { id: 'svc_learn', key: 'learn', name: '学习任务与智能协作（18120）', code: 'learn-service', dir: 'learn-service', prefix: '/api/learn', open: '任意登录用户' },
  { id: 'svc_assess', key: 'assess', name: '实践评估与能力档案（18130）', code: 'assess-service', dir: 'assess-service', prefix: '/api/assess', open: '任意登录用户' },
];

/** 不用登录的接口。 */
const NO_LOGIN = ['POST /api/common/auth/login', 'GET /api/assess/credentials/verify']; // 凭证核验在各服务 WebConfig 里放行

/** 接口说明，键是「方法 路径」。允许的角色从代码里读，追加在说明后面。代码里新增了接口而这里没有说明时，脚本会报错。 */
const API = {
  // 业务前端
  'GET /healthz': '前端健康检查，顺带探测网关是否正常。',
  // 网关
  'GET /gateway/health': '网关状态、当前加载的路由、各服务健康。',
  'GET /gateway/routes': '网关内存里的路由表快照：版本、加载时间、上次拉取结果。',
  'GET /gateway/routes/lookup': '某个路径会匹配到哪条路由、转发到哪个服务，即路由匹配测试。',
  'POST /gateway/routes/refresh': '让网关立即去工服拉路由表，平时每 5 秒自动拉。',
  'GET /gateway/stats/daily': '某天的调用量、错误数、平均耗时，按服务和按接口汇总。',
  'GET /gateway/stats/trend': '近几天的调用量。',
  'GET /gateway/stats/requests': '请求明细，可按日期、用户、服务、状态、路径片段筛选。',
  'GET /gateway/stats/requests/{requestId}': '单次请求的完整链路。',
  // 工服：经网关时带 /api/common 前缀；控制台页面由工服直接提供，同源直连、不带前缀
  'POST /api/common/auth/login': '登录，返回带签名和角色的令牌。',
  'GET /api/common/auth/me': '当前登录用户。',
  'GET /api/common/users': '账号列表。',
  'POST /api/common/users': '新增账号，新建即可登录。',
  'PUT /api/common/users/{id}': '改姓名、角色、班级；带 password 即重置密码。',
  'GET /api/common/users/students': '班级学生名单。',
  'GET /api/common/users/directory': '全部用户的姓名与角色；评估服务直接向工服读取，用来把用户编号换成姓名。',
  'GET /api/common/dicts': '全部数据字典，业务页面直接读取。',
  'GET /api/common/dicts/{type}': '某一类字典的启用项；学习服务直接向工服读取，缓存 30 秒。',
  'POST /api/common/dicts': '新增字典类型。',
  'PUT /api/common/dicts/{code}': '重命名字典类型。',
  'DELETE /api/common/dicts/{code}': '删除字典类型。',
  'POST /api/common/dicts/{code}/items': '新增字典项。',
  'PUT /api/common/dicts/items/{id}': '修改字典项的名称、颜色、排序，启用或停用。',
  'DELETE /api/common/dicts/items/{id}': '删除字典项。',
  'GET /api/common/routes': '路由表，含版本号。',
  'POST /api/common/routes': '新增路由，版本号递增；目标服务只能是已知服务。',
  'PUT /api/common/routes/{id}': '修改路由。',
  'DELETE /api/common/routes/{id}': '删除路由。',
  'POST /api/common/routes/{id}/toggle': '启用或停用路由，版本号递增。',
  'GET /api/common/admin/overview': '工服控制台总览：服务健康、路由版本与同步状态、数量统计。',
  'GET /internal/routes': '路由表；网关每 5 秒来拉一次。',
  // 学习任务与智能协作
  'GET /api/learn/challenges': '挑战列表；学生只看到已发布的，教师可按状态筛选。',
  'GET /api/learn/challenges/{id}': '挑战详情，含量规、主题参数与情境、合成数据摘要。',
  'POST /api/learn/challenges': '新建挑战，初始为草稿。',
  'PUT /api/learn/challenges/{id}': '修改挑战；已归档的不能修改。',
  'POST /api/learn/challenges/{id}/publish': '发布挑战；关联的量规必须已发布。',
  'POST /api/learn/challenges/{id}/archive': '归档挑战。',
  'POST /api/learn/projects/claim': '领取挑战，同时生成起点诊断与项目。',
  'GET /api/learn/projects/mine': '我的项目。',
  'GET /api/learn/projects': '全部项目，可按状态筛选。',
  'GET /api/learn/projects/{id}': '项目详情：方案、假设、最近运行、当前方案。',
  'GET /api/learn/projects/{id}/timeline': '过程记录：假设、委托、裁决、方案、运行。',
  'GET /api/learn/projects/{id}/hypotheses': '项目的假设列表。',
  'POST /api/learn/projects/{id}/hypotheses': '记录一条假设：内容与度量口径。',
  'GET /api/learn/projects/{id}/agent-tasks': '委托记录。',
  'POST /api/learn/projects/{id}/agent-tasks': '发起委托 { agent, taskType, hypothesisId?, planId? }；先检查 AI 使用边界。',
  'POST /api/learn/agent-tasks/{id}/verdict': '裁决 { verdict: adopt|reject, reasoning, evidenceRunIds }；一条产出只能裁决一次，理由至少 10 个字。',
  'GET /api/learn/projects/{id}/plans': '方案版本列表。',
  'POST /api/learn/projects/{id}/plans': '新建方案版本；服务端在三个情境下检查约束，第二版起必须写修订原因。',
  'GET /api/learn/projects/{id}/plans/compare': '两版方案在三个情境下的指标对比。',
  'GET /api/learn/sandbox/themes': '全部沙盘主题：参数、情境、约束、现状基线。',
  'GET /api/learn/sandbox/themes/{code}': '某个主题的参数、情境、约束、现状基线。',
  'POST /api/learn/sandbox/run': '运行沙盘 { projectId?, params, scenario, save?, planId?, label?, agentTaskId? }。',
  'GET /api/learn/projects/{id}/runs': '项目的运行历史。',
  'GET /api/learn/runs/{id}': '单次运行详情。',
  'GET /api/learn/tasks/mine': '今日任务，可按状态筛选。',
  'POST /api/learn/tasks/{id}/done': '标记任务完成。',
  'GET /internal/projects/{id}': '项目详情；评估服务读取。',
  'GET /internal/projects': '项目列表，可按学生筛选；评估服务读取。',
  'GET /internal/projects/{id}/decisions': '项目的关键判断记录；评估服务用来做评审、画像和误区识别。',
  'GET /internal/decisions': '全部关键判断，可按时间筛选；评估服务用来识别共性误区。',
  'GET /internal/plans/{id}': '方案版本详情；评估服务读取。',
  'GET /internal/projects/{id}/timeline': '项目过程记录；评估服务读取。',
  'GET /internal/challenges': '挑战列表，默认只取已发布的；评估服务读取。',
  'POST /internal/projects/{id}/status': '更新项目状态，如诊断完成、评审退回、评审通过、答辩中；评估服务调用。',
  'POST /internal/tasks': '在学生的今日任务里新建任务，如学习计划任务、教师微任务；评估服务调用。',
  'POST /internal/tasks/{id}/done': '把任务标记完成，如微任务答对之后；评估服务调用。',
  // 实践评估与能力档案
  'GET /api/assess/rubrics': '评价量规列表。',
  'GET /api/assess/rubrics/{id}': '量规详情。',
  'POST /api/assess/rubrics': '新建量规。',
  'PUT /api/assess/rubrics/{id}': '修改量规。',
  'POST /api/assess/rubrics/{id}/publish': '发布量规。',
  'POST /api/assess/rubrics/{id}/archive': '归档量规。',
  'GET /api/assess/ai-policies': '全部 AI 使用边界。',
  'GET /api/assess/ai-policies/{challengeId}': '某个挑战的 AI 使用边界：哪些 Agent 可用、最多委托几次、裁决是否必须附证据。',
  'PUT /api/assess/ai-policies/{challengeId}': '保存某个挑战的 AI 使用边界。',
  'POST /api/assess/diagnostics/{id}/submit': '提交起点诊断 { answers }，生成分维度得分和个性化学习计划。',
  'GET /api/assess/diagnostics/{id}': '诊断结果与学习计划。',
  'GET /api/assess/diagnostics/project/{projectId}': '按项目查诊断结果与学习计划。',
  'GET /api/assess/diagnostics': '全部诊断。',
  'POST /api/assess/submissions': '提交作品 { projectId, planId, evidenceRunIds, note }，至少附一条当前方案的运行。',
  'GET /api/assess/submissions/mine': '我的提交。',
  'GET /api/assess/submissions': '作品列表，可按状态筛选待评审。',
  'GET /api/assess/submissions/{id}': '提交详情，含方案、证据、关键判断。',
  'POST /api/assess/submissions/{id}/review': '退回或通过 { decision: return|pass, note }。',
  'POST /api/assess/defenses/start': '开启新情境答辩，之后 AI 辅助关闭。',
  'POST /api/assess/defenses/{id}/submit': '提交答辩 { answers }，本地评分器按量规逐维评分。',
  'GET /api/assess/defenses/{id}': '答辩详情。',
  'GET /api/assess/defenses/mine': '我的答辩。',
  'GET /api/assess/defenses': '全部答辩，可按状态筛选。',
  'POST /api/assess/defenses/{id}/sign': '签发能力凭证 { scores?: { 维度: 等级 }, note }。',
  'GET /api/assess/credentials': '某个学生的能力凭证。',
  'GET /api/assess/credentials/verify': '凭编号核验能力凭证。',
  'GET /api/assess/profile': '能力档案：四个维度的起点、过程、答辩后表现与依据；带 studentId 看某个学生。',
  'GET /api/assess/students': '学生画像列表。',
  'GET /api/assess/students/{studentId}': '某个学生的画像与回放。',
  'GET /api/assess/overview': '教学总览：参与学生、项目阶段分布、待办与凭证数量；可按班级筛选。',
  'GET /api/assess/insights/misconceptions': '共性误区，以及每个误区下的学生；可按班级筛选。',
  'GET /api/assess/insights/templates': '可下发的微任务模板。',
  'GET /api/assess/insights/students/{studentId}': '某个学生的误区。',
  'GET /api/assess/interventions': '干预列表。',
  'GET /api/assess/interventions/{id}': '干预详情，含干预前后的对比。',
  'POST /api/assess/interventions': '下发微任务，同时进入学生的今日任务。',
  'POST /api/assess/interventions/{id}/close': '结束干预。',
  'GET /api/assess/micro-tasks/mine': '我的微任务。',
  'GET /api/assess/micro-tasks/{id}': '微任务详情。',
  'POST /api/assess/micro-tasks/{id}/complete': '提交答案 { optionIndex, note }，答对才算完成。',
  'GET /internal/ai-policy': '某个挑战的 AI 使用边界和答辩状态；学习服务每次委托前来查。',
  'GET /internal/rubrics/{id}': '量规详情；学习服务在发布挑战、读取挑战详情时来查。',
  'POST /internal/diagnostics': '为新领取的项目生成起点诊断；学习服务在领取时调用。',
};

/* ---------- 页面 ---------- */

const F = (path) => `${FRONTEND}/#${path}`;
const C = (path) => `${CONSOLE}#${path}`;

/** [编号, 名称, 网址或操作路径, 说明, 视图源码（相对 atlas-lab）] */
const PAGES = [
  // 业务前端：学生端与教学管理端
  ['pg_login', '登录', F('/login'), '可一键填入演示账号。', 'frontend/src/views/Login.vue'],
  ['pg_home', '首页', F('/'), '登录后按身份分流：学生进今日任务，教师进教学总览。', 'frontend/src/views/Home.vue'],
  ['pg_switch', '切换身份', '右上角头像 → 切换身份', '在学生和教师演示账号之间切换；后端按令牌里的角色校验，不是前端摆设。', 'frontend/src/App.vue'],
  ['pg_trail', '请求链路', '右上角「请求链路」', '当前页面发出过的接口调用和请求编号，用来追踪与排错。', 'frontend/src/components/base.js'],
  ['pg_today', '今日任务', F('/today'), '学生的待办清单：学习计划任务、修改任务、教师微任务。', 'frontend/src/views/student/Today.vue'],
  ['pg_challenges', '挑战大厅', F('/challenges'), '按主题浏览已发布的挑战。', 'frontend/src/views/Challenges.vue'],
  ['pg_challenge_detail', '挑战详情', F('/challenges/:id'), '挑战背景、目标、量规、主题参数与情境；在这里领取。', 'frontend/src/views/ChallengeDetail.vue'],
  ['pg_diagnostic', '起点诊断', F('/diagnostic/:id'), '5 道起点题，对应量规的四个维度。', 'frontend/src/views/student/Diagnostic.vue'],
  ['pg_project', '项目概览', F('/projects/:id'), '项目工作台的「概览」页签：当前方案、假设、最近运行、过程记录。', 'frontend/src/views/student/project/Overview.vue'],
  ['pg_collaborate', 'Agent 协作', F('/projects/:id/collaborate'), '项目工作台页签：写假设，委托研究员、质疑者、策略师，做裁决。', 'frontend/src/views/student/project/Collaborate.vue'],
  ['pg_sandbox', '沙盘实验', F('/projects/:id/sandbox'), '项目工作台页签：调参数运行，看浪费、排队、成本怎么联动。', 'frontend/src/views/student/project/Sandbox.vue'],
  ['pg_plans', '方案版本', F('/projects/:id/plan'), '项目工作台页签：保存方案版本，两版并排对比。', 'frontend/src/views/student/project/Plans.vue'],
  ['pg_submit', '提交与答辩', F('/projects/:id/submit'), '项目工作台页签：提交作品、看评审结果、开始答辩。', 'frontend/src/views/student/project/Submit.vue'],
  ['pg_defense', '新情境答辩', F('/defense/:id'), 'AI 全部关闭，在没见过的情境里作答。', 'frontend/src/views/student/Defense.vue'],
  ['pg_micro', '教师微任务', F('/micro/:id'), '针对误区的选择题，答对才算完成。', 'frontend/src/views/student/MicroTask.vue'],
  ['pg_profile', '能力档案', F('/profile'), '四个维度的起点、过程、答辩后表现与依据；能力凭证。', 'frontend/src/views/student/Profile.vue'],
  ['pg_teaching', '教学总览', F('/teaching'), '参与学生、项目阶段分布、进行中的干预、已签发凭证。', 'frontend/src/views/teacher/Overview.vue'],
  ['pg_t_challenges', '挑战与 AI 边界', F('/teaching/challenges'), '新建、修改、发布、归档挑战，为每个挑战设置 AI 使用边界。', 'frontend/src/views/teacher/ChallengeAdmin.vue'],
  ['pg_t_rubrics', '评价量规', F('/teaching/rubrics'), '维度与四级水平；新建、修改、发布、归档。', 'frontend/src/views/teacher/Rubrics.vue'],
  ['pg_t_insights', '学情与误区', F('/teaching/insights'), '共性误区及学生名单、发起微任务、干预前后对比。', 'frontend/src/views/teacher/Insights.vue'],
  ['pg_t_reviews', '作品评审', F('/teaching/reviews'), '待评审作品的方案、证据与关键判断；退回或通过。', 'frontend/src/views/teacher/Reviews.vue'],
  ['pg_t_defenses', '答辩评审', F('/teaching/defenses'), '逐维调整评分后签发凭证。', 'frontend/src/views/teacher/Defenses.vue'],
  ['pg_t_students', '学生画像', F('/teaching/students'), '班级学生列表。', 'frontend/src/views/teacher/Students.vue'],
  ['pg_t_student', '学生回放', F('/teaching/students/:id'), '某个学生的完整判断记录与凭证。', 'frontend/src/views/teacher/StudentDetail.vue'],
  ['pg_t_trace', '调用追踪', F('/teaching/trace'), '按天统计、趋势、请求明细、单次请求链路。', 'frontend/src/views/teacher/Trace.vue'],
  // 工服控制台：页面由工服直接提供，接口同源直连工服、不经网关
  ['pg_admin_login', '控制台登录', C('/login'), '工服控制台，仅管理员可进。', 'admin-ui/src/views/Login.vue'],
  ['pg_admin_overview', '控制台总览', C('/'), '各服务健康、路由版本与同步状态、账号和字典数量。', 'admin-ui/src/views/Overview.vue'],
  ['pg_admin_routes', '路由表', C('/routes'), '网关路由的新增、修改、启停、删除，以及路由匹配测试。', 'admin-ui/src/views/Routes.vue'],
  ['pg_admin_dicts', '数据字典', C('/dicts'), '字典类型与字典项的维护、启停。', 'admin-ui/src/views/Dicts.vue'],
  ['pg_admin_users', '账号', C('/users'), '账号新增、改名、改角色、重置密码。', 'admin-ui/src/views/Users.vue'],
];

/* ---------- 功能版图：领域 → 功能模块 ---------- */

const LEARN = 'learn-service/src/main/java/com/godw/atlas/learn';
const ASSESS = 'assess-service/src/main/java/com/godw/atlas/assess';
const COMMON = 'common-service/src/main/java/com/godw/atlas/commonsvc';
const CORE = 'atlas-core/src/main/java/com/godw/atlas/core';
const GATEWAY = 'gateway/src/main/java/com/godw/atlas/gateway';

/**
 * 领域及其下级模块。
 * caps：[能力名, 使用角色, 说明, 业务规则]
 * api：这个模块真正用到的接口（「方法 路径」），模块 ↔ 服务 ↔ 接口的关联由此得出
 * src：后端实现，写进模块文档
 */
const MODULES = [
  {
    id: 'dom_challenge', name: '挑战与学习引导', icon: 'flag',
    description: '教师发布挑战并划定 AI 使用边界；学生领取挑战、完成起点诊断，学习计划落到今日任务。',
    children: [
      {
        id: 'm_challenge_admin', name: '挑战管理', icon: 'pen',
        description: '教师新建、修改、发布、归档挑战，为它选定主题和评价量规。',
        pages: ['pg_t_challenges'],
        src: [`${LEARN}/api/ChallengeController.java`],
        caps: [
          ['维护挑战', ['教师'], '填写标题、背景、目标和难度，选主题与评价量规。', ['挑战标题 4–60 个字，背景至少 10 个字', '状态：草稿 → 开放领取 → 已归档；已归档的挑战不能修改']],
          ['发布挑战', ['教师'], '把草稿发布到挑战大厅，学生可以领取。', ['关联的评价量规必须已发布，否则不能发布']],
        ],
        api: ['GET /api/learn/challenges', 'POST /api/learn/challenges', 'PUT /api/learn/challenges/{id}', 'POST /api/learn/challenges/{id}/publish', 'POST /api/learn/challenges/{id}/archive',
          'GET /api/assess/rubrics', 'GET /api/learn/sandbox/themes', 'GET /internal/rubrics/{id}'],
      },
      {
        id: 'm_ai_policy', name: 'AI 使用边界', icon: 'lock',
        description: '教师为每个挑战设定：哪些 Agent 可用、最多委托几次、裁决是否必须附证据。学习服务在每次委托前检查。',
        pages: ['pg_t_challenges'],
        src: [`${ASSESS}/PolicyController.java`],
        caps: [
          ['设定 AI 使用边界', ['教师'], '决定学生在这个挑战里能把多少判断交给 Agent。', ['答辩期间 AI 辅助全部关闭，委托请求（包括绕过界面的直接请求）被拒绝', '被关闭的 Agent 不能委托', '委托次数有上限（默认 20 次），用完必须自己完成判断，或请教师调整边界', '可以要求裁决前至少附一条沙盘证据']],
        ],
        api: ['GET /api/assess/ai-policies', 'GET /api/assess/ai-policies/{challengeId}', 'PUT /api/assess/ai-policies/{challengeId}', 'GET /internal/ai-policy'],
      },
      {
        id: 'm_challenge_hall', name: '挑战大厅', icon: 'library',
        description: '学生按主题浏览已发布的挑战，看背景、目标、量规和沙盘情境。',
        pages: ['pg_challenges', 'pg_challenge_detail'],
        src: [`${LEARN}/api/ChallengeController.java`],
        caps: [['浏览挑战', ['学生'], '找到感兴趣的校园真实难题。', ['学生只看到已发布的挑战；教师可按状态筛选']]],
        api: ['GET /api/learn/challenges', 'GET /api/learn/challenges/{id}'],
      },
      {
        id: 'm_claim', name: '领取挑战', icon: 'square-check',
        description: '领取后生成项目和起点诊断，项目进入「诊断中」。',
        pages: ['pg_challenge_detail'],
        src: [`${LEARN}/api/ProjectController.java`],
        caps: [['领取挑战', ['学生'], '把挑战变成自己的项目，出现在侧栏「我的项目」和今日任务里。', ['领取的同时生成起点诊断与项目']]],
        api: ['POST /api/learn/projects/claim', 'POST /internal/diagnostics'],
      },
      {
        id: 'm_diagnostic', name: '起点诊断', icon: 'list-checks',
        description: '5 道起点题对应量规的四个维度；提交后得到分维度得分、小结和个性化学习计划。',
        pages: ['pg_diagnostic'],
        src: [`${ASSESS}/DiagnosticController.java`, `${ASSESS}/DiagnosticService.java`],
        caps: [
          ['起点诊断与学习计划', ['学生'], '摸清四个维度的起点，系统据此安排后续任务。', ['所有题答完才能提交，每份诊断只能提交一次', '学习计划按薄弱维度生成任务，任务进入今日任务']],
        ],
        api: ['GET /api/assess/diagnostics/{id}', 'POST /api/assess/diagnostics/{id}/submit', 'GET /api/assess/diagnostics/project/{projectId}', 'GET /api/assess/diagnostics',
          'POST /internal/tasks', 'POST /internal/projects/{id}/status'],
      },
      {
        id: 'm_today', name: '今日任务', icon: 'calendar',
        description: '学生的待办清单，汇总学习计划任务、评审退回后的修改任务和教师下发的微任务。',
        pages: ['pg_today'],
        src: [`${LEARN}/api/TaskController.java`, `${LEARN}/api/TaskService.java`],
        caps: [['今日任务', ['学生'], '按顺序推进项目：领取、诊断、假设、委托、沙盘、方案、提交、修改重交、答辩、微任务。', []]],
        api: ['GET /api/learn/tasks/mine', 'POST /api/learn/tasks/{id}/done', 'GET /api/learn/projects/mine', 'GET /api/learn/projects/{id}/timeline'],
      },
    ],
  },
  {
    id: 'dom_project', name: '项目实践', icon: 'wrench',
    description: '学生在项目里和 Agent 团队共事：写假设、委托与裁决，在沙盘里做实验，存出站得住的方案。',
    children: [
      {
        id: 'm_project_overview', name: '项目概览', icon: 'map',
        description: '项目工作台入口：当前方案、假设、最近运行，以及按时间留痕的过程记录。',
        pages: ['pg_project'],
        src: [`${LEARN}/api/ProjectController.java`, `${LEARN}/api/DecisionLog.java`],
        caps: [
          ['查看项目全貌', ['学生'], '一屏看到项目处在哪个阶段、当前方案是什么。', []],
          ['过程记录', ['学生', '教师'], '每个关键判断（假设、委托、裁决、方案、运行）按时间留痕，教师据此回放。', []],
        ],
        api: ['GET /api/learn/projects/{id}', 'GET /api/learn/projects/{id}/timeline', 'GET /api/learn/projects/mine', 'GET /api/learn/projects', 'GET /api/assess/diagnostics/project/{projectId}'],
      },
      {
        id: 'm_agent', name: 'Agent 协作', icon: 'message-square',
        description: '写下可度量的假设，委托研究员分析、质疑者质疑、策略师寻优，再自己裁决：采纳，或附证据驳回。',
        pages: ['pg_collaborate'],
        src: [`${LEARN}/api/HypothesisController.java`, `${LEARN}/api/AgentController.java`, `${LEARN}/agent/AgentService.java`],
        caps: [
          ['提出假设', ['学生'], '把要验证的判断写成带指标和目标值的句子。', ['没有数字目标的假设会被识别为「假设不可度量」误区']],
          ['委托 Agent', ['学生'], '把分析、质疑、寻优交给 Agent 团队。', ['Agent 只有研究员、质疑者、策略师三种', '每次委托前检查 AI 使用边界', 'Agent 的结论由本地规则和真实沙盘计算生成，每条依据可点开核对，不调用外部大模型']],
          ['裁决', ['学生'], '对每条 Agent 产出自己拿主意。', ['一条产出只能裁决一次，裁决理由至少 10 个字', '证据必须是本项目的沙盘运行', '不附证据直接采纳，会被识别为「未验证即采纳」误区']],
        ],
        api: ['GET /api/learn/projects/{id}/hypotheses', 'POST /api/learn/projects/{id}/hypotheses', 'GET /api/learn/projects/{id}/agent-tasks', 'POST /api/learn/projects/{id}/agent-tasks',
          'POST /api/learn/agent-tasks/{id}/verdict', 'GET /api/assess/ai-policies/{challengeId}', 'GET /internal/ai-policy'],
      },
      {
        id: 'm_sandbox', name: '沙盘实验', icon: 'bar-chart',
        description: '用合成数据模拟校园食堂、图书馆座位、宿舍热水三个场景，调参数看浪费、排队、成本怎么联动。',
        pages: ['pg_sandbox'],
        src: [`${LEARN}/api/SandboxController.java`, `${LEARN}/sim/Simulator.java`, `${LEARN}/theme/Themes.java`],
        caps: [
          ['运行沙盘', ['学生'], '改一组参数，立刻看到结果和哪条约束被突破。', ['试运行可以不保存；保存的运行归到所选方案版本下，作为提交作品的证据']],
          ['主题参数与情境', ['学生'], '每个主题有参数说明、约束、现状基线，以及一个常规情境和两个突发情境。', ['所有数据均为合成数据']],
        ],
        api: ['GET /api/learn/sandbox/themes', 'GET /api/learn/sandbox/themes/{code}', 'POST /api/learn/sandbox/run', 'GET /api/learn/projects/{id}/runs', 'GET /api/learn/runs/{id}'],
      },
      {
        id: 'm_plans', name: '方案版本', icon: 'layers',
        description: '把一组参数存为方案版本，服务端在三个情境下检查约束；可以并排对比两版。',
        pages: ['pg_plans'],
        src: [`${LEARN}/api/PlanController.java`],
        caps: [
          ['保存方案版本', ['学生'], '写清调了什么、为什么这样调。', ['方案名称 2–40 个字，说明至少 15 个字', '第二版起必须写修订原因（至少 8 个字）：上一版哪里不行、改了什么', '保存时服务端在三个情境下检查约束，并指出还没跑过的情境', '新版本成为当前方案，旧版本被取代']],
          ['对比方案', ['学生'], '两版在三个情境下的指标并排对比。', []],
        ],
        api: ['GET /api/learn/projects/{id}/plans', 'POST /api/learn/projects/{id}/plans', 'GET /api/learn/projects/{id}/plans/compare'],
      },
    ],
  },
  {
    id: 'dom_review', name: '作品与答辩', icon: 'shield-check',
    description: '学生用证据交付作品，教师评审把关；再关掉 AI，在没见过的情境里证明能力真的留下来，由教师签发凭证。',
    children: [
      {
        id: 'm_submit', name: '提交作品', icon: 'send',
        description: '提交当前方案版本和该版本的沙盘运行作为证据；被退回后修订重交。',
        pages: ['pg_submit'],
        src: [`${ASSESS}/SubmissionController.java`],
        caps: [['提交作品', ['学生'], '用运行证据说明方案在三个情境下都站得住。', ['只能提交自己的项目', '提交的必须是当前方案版本，至少附一条该版本的沙盘运行', '评审中、已通过、答辩中、已签发的项目不能再次提交；起点诊断没完成也不能提交']]],
        api: ['POST /api/assess/submissions', 'GET /api/assess/submissions/mine', 'GET /api/assess/submissions/{id}', 'GET /internal/projects/{id}', 'GET /internal/plans/{id}'],
      },
      {
        id: 'm_review', name: '作品评审', icon: 'file',
        description: '教师查看方案、证据和关键判断，退回并写意见，或通过。',
        pages: ['pg_t_reviews'],
        src: [`${ASSESS}/SubmissionController.java`],
        caps: [['评审作品', ['教师'], '决定作品是打回重做还是进入答辩。', ['退回后项目进入「已退回」，学生今日任务出现修改任务', '通过后项目进入「评审通过」，可以开始答辩']]],
        api: ['GET /api/assess/submissions', 'GET /api/assess/submissions/{id}', 'POST /api/assess/submissions/{id}/review',
          'GET /internal/projects/{id}', 'GET /internal/projects/{id}/decisions', 'GET /internal/projects/{id}/timeline', 'GET /internal/plans/{id}', 'POST /internal/projects/{id}/status'],
      },
      {
        id: 'm_rubric', name: '评价量规', icon: 'book-marked',
        description: '问题界定、证据推理、约束权衡、迁移应用四个维度，各有四级水平；是起点诊断、答辩评分和能力凭证共用的评分口径。',
        pages: ['pg_t_rubrics'],
        src: [`${ASSESS}/RubricController.java`],
        caps: [['维护评价量规', ['教师'], '定义每个维度、每一级水平要看什么。', ['量规发布后才能被挑战引用', '四个维度的得分共同构成能力凭证的评分口径']]],
        api: ['GET /api/assess/rubrics', 'GET /api/assess/rubrics/{id}', 'POST /api/assess/rubrics', 'PUT /api/assess/rubrics/{id}', 'POST /api/assess/rubrics/{id}/publish', 'POST /api/assess/rubrics/{id}/archive'],
      },
      {
        id: 'm_defense', name: '新情境答辩', icon: 'lock',
        description: '作品通过后开启答辩：AI 辅助全部关闭，学生在没见过的情境里作答，本地评分器按量规逐维评分。',
        pages: ['pg_defense', 'pg_submit'],
        src: [`${ASSESS}/DefenseController.java`, `${ASSESS}/DefenseService.java`, `${ASSESS}/DefenseBank.java`, `${ASSESS}/Grader.java`],
        caps: [['新情境答辩', ['学生'], '离开 Agent，独立证明能力迁移到了新情境。', ['作品评审通过后才能开始', '答辩期间 AI 辅助关闭：委托按钮变灰，绕过界面直接请求也会被拒绝', '题目来自题库里学生没见过的情境，一场答辩只能提交一次']]],
        api: ['POST /api/assess/defenses/start', 'POST /api/assess/defenses/{id}/submit', 'GET /api/assess/defenses/{id}', 'GET /api/assess/defenses/mine',
          'GET /internal/projects/{id}', 'POST /internal/projects/{id}/status'],
      },
      {
        id: 'm_defense_review', name: '答辩评审', icon: 'badge',
        description: '教师核对自动评分，可逐维调整后签发能力凭证；凭证凭编号即可核验。',
        pages: ['pg_t_defenses'],
        src: [`${ASSESS}/DefenseController.java`, `${ASSESS}/CredentialController.java`],
        caps: [
          ['签发凭证', ['教师'], '确认四个维度的等级后签发，项目进入「已签发」。', []],
          ['凭证核验', ['任何人'], '凭凭证编号核验真伪，无需登录。', []],
        ],
        api: ['GET /api/assess/defenses', 'POST /api/assess/defenses/{id}/sign', 'GET /api/assess/credentials', 'GET /api/assess/credentials/verify'],
      },
    ],
  },
  {
    id: 'dom_insight', name: '学情与能力档案', icon: 'graduation',
    description: '平台记下学生的每个关键判断，教师据此掌握学情、识别误区、发起干预；学生看到自己的能力变化。',
    children: [
      {
        id: 'm_teaching_overview', name: '教学总览', icon: 'grid',
        description: '参与学生数、项目处在各阶段的人数、进行中的干预、已签发的凭证。',
        pages: ['pg_teaching'],
        src: [`${ASSESS}/InsightController.java`],
        caps: [['教学总览', ['教师'], '一眼看到班级整体进度和需要处理的待办。', ['可按班级筛选']]],
        api: ['GET /api/assess/overview'],
      },
      {
        id: 'm_misconceptions', name: '学情与误区', icon: 'pie-chart',
        description: '系统从学生的关键判断里识别五类误区，按班级汇总并列出学生。',
        pages: ['pg_t_insights'],
        src: [`${ASSESS}/InsightController.java`, `${ASSESS}/MisconceptionService.java`],
        caps: [['识别误区', ['教师'], '发现「未验证即采纳」「只看表面数据」「假设不可度量」「忽视约束冲突」「无据驳回反例」。', ['误区从学生做过的关键判断里识别，不是考试成绩']]],
        api: ['GET /api/assess/insights/misconceptions', 'GET /api/assess/insights/students/{studentId}', 'GET /internal/decisions'],
      },
      {
        id: 'm_intervention', name: '微任务干预', icon: 'megaphone',
        description: '教师从误区模板发起针对性微任务并下发；学生在今日任务里作答，答对才算完成；教师对比干预前后的变化。',
        pages: ['pg_t_insights', 'pg_micro'],
        src: [`${ASSESS}/InterventionController.java`, `${ASSESS}/MicroTaskController.java`, `${ASSESS}/MisconceptionService.java`],
        caps: [
          ['发起干预', ['教师'], '针对某个误区给选中的学生下发一道微任务。', ['干预标题至少 4 个字，题目至少 8 个字，至少两个选项并标出正确项', '至少选择一名学生']],
          ['完成微任务', ['学生'], '在今日任务里打开微任务作答。', ['只能完成自己的微任务；答对才算完成，答错可以重试']],
        ],
        api: ['GET /api/assess/insights/templates', 'GET /api/assess/interventions', 'GET /api/assess/interventions/{id}', 'POST /api/assess/interventions', 'POST /api/assess/interventions/{id}/close',
          'GET /api/assess/micro-tasks/mine', 'GET /api/assess/micro-tasks/{id}', 'POST /api/assess/micro-tasks/{id}/complete', 'POST /internal/tasks', 'POST /internal/tasks/{id}/done'],
      },
      {
        id: 'm_students', name: '学生画像', icon: 'users',
        description: '班级学生列表，以及每个学生的项目、误区、凭证和完整的判断记录。',
        pages: ['pg_t_students', 'pg_t_student'],
        src: [`${ASSESS}/ProfileController.java`],
        caps: [['学生画像', ['教师'], '按学生查看全部项目与关键判断，回放当时的取舍。', ['所有内容来自学生的真实操作记录']]],
        api: ['GET /api/assess/students', 'GET /api/assess/students/{studentId}', 'GET /api/assess/profile',
          'GET /internal/projects', 'GET /internal/projects/{id}', 'GET /internal/projects/{id}/decisions', 'GET /internal/projects/{id}/timeline'],
      },
      {
        id: 'm_profile', name: '能力档案', icon: 'trophy',
        description: '四个维度在起点、过程中、答辩后的表现与依据，以及已签发的能力凭证。',
        pages: ['pg_profile'],
        src: [`${ASSESS}/ProfileController.java`, `${ASSESS}/ProfileService.java`],
        caps: [['能力档案', ['学生', '教师'], '看到能力从哪里出发、怎么变化、凭什么判定。', []]],
        api: ['GET /api/assess/profile', 'GET /api/assess/credentials'],
      },
    ],
  },
  {
    id: 'dom_platform', name: '平台与运维', icon: 'server',
    description: '登录与身份、网关路由、调用追踪、数据字典和账号管理；业务前端承载全部页面。',
    children: [
      {
        id: 'm_login', name: '登录与身份', icon: 'user',
        description: '登录签发带签名和角色的令牌，各服务独立验签；可在演示账号之间切换身份。',
        pages: ['pg_login', 'pg_home', 'pg_switch', 'pg_admin_login'],
        src: [`${COMMON}/AuthController.java`, `${CORE}/AuthInterceptor.java`],
        caps: [['登录与切换身份', ['学生', '教师', '管理员'], '一个入口进入学生端、教学管理端或工服控制台。', ['令牌带签名和角色，各服务独立验签，绕过网关直连服务同样被拦', '教师进不了工服控制台，后端同样拒绝']]],
        api: ['POST /api/common/auth/login', 'GET /api/common/auth/me'],
      },
      {
        id: 'm_gateway', name: '网关与路由', icon: 'route',
        description: '工服维护路由表，网关每 5 秒读取并按最长前缀转发；每个请求分配请求编号并写访问日志。',
        pages: ['pg_admin_routes', 'pg_admin_overview'],
        src: [`${COMMON}/RouteController.java`, `${COMMON}/AdminController.java`, `${GATEWAY}/ProxyFilter.java`, `${GATEWAY}/RouteRefresher.java`],
        caps: [
          ['路由管理', ['管理员'], '在工服控制台增删改路由、启用或停用，并实时测试某个路径会落到哪里。', ['路由改动 5 秒内经网关生效，停用后不再转发', '目标服务只能是已知服务；教师不能改路由']],
          ['请求转发', ['系统'], '按最长前缀匹配路由，去掉 /api/xx 前缀后转发到对应服务。', ['网关自己的接口（/gateway/**、/actuator/**）不参与转发，也不写访问日志']],
        ],
        api: ['GET /api/common/routes', 'POST /api/common/routes', 'PUT /api/common/routes/{id}', 'DELETE /api/common/routes/{id}', 'POST /api/common/routes/{id}/toggle', 'GET /api/common/admin/overview',
          'GET /gateway/health', 'GET /gateway/routes', 'GET /gateway/routes/lookup', 'POST /gateway/routes/refresh', 'GET /internal/routes'],
      },
      {
        id: 'm_trace', name: '调用追踪', icon: 'history',
        description: '按天看调用量、错误数和耗时，按服务与接口汇总；用请求编号追踪单次请求的完整链路。',
        pages: ['pg_t_trace', 'pg_trail'],
        src: [`${GATEWAY}/StatsController.java`, `${GATEWAY}/AccessLogService.java`],
        caps: [['调用追踪', ['教师'], '出现问题时，从页面上的请求编号查到它落在哪个服务、哪个接口。', ['每个响应都带请求编号（响应头 X-Request-Id）', '访问日志只记录经网关转发的业务请求']]],
        api: ['GET /gateway/stats/daily', 'GET /gateway/stats/trend', 'GET /gateway/stats/requests', 'GET /gateway/stats/requests/{requestId}'],
      },
      {
        id: 'm_dicts', name: '数据字典', icon: 'database',
        description: '挑战状态、主题、难度、项目状态、任务类型、Agent 角色、裁决、误区、提交状态、答辩情境等字典。',
        pages: ['pg_admin_dicts'],
        src: [`${COMMON}/DictController.java`, `${LEARN}/client/DictClient.java`],
        caps: [['数据字典', ['管理员'], '统一维护各页面共用的标签和选项。', ['学习服务对字典有缓存，改动最多 30 秒后生效', '停用的字典项，学习服务会拒绝']]],
        api: ['GET /api/common/dicts', 'GET /api/common/dicts/{type}', 'POST /api/common/dicts', 'PUT /api/common/dicts/{code}', 'DELETE /api/common/dicts/{code}',
          'POST /api/common/dicts/{code}/items', 'PUT /api/common/dicts/items/{id}', 'DELETE /api/common/dicts/items/{id}'],
      },
      {
        id: 'm_accounts', name: '账号管理', icon: 'briefcase',
        description: '维护演示账号：新增、改名、改角色和班级、重置密码。',
        pages: ['pg_admin_users'],
        src: [`${COMMON}/UserController.java`],
        caps: [['管理账号', ['管理员'], '为师生开通账号。', ['账号新建即可登录', '账号没有删除，清理靠 scripts/reset.sh']]],
        api: ['GET /api/common/users', 'POST /api/common/users', 'PUT /api/common/users/{id}', 'GET /api/common/users/students', 'GET /api/common/users/directory'],
      },
    ],
  },
];

/* ---------- 用户旅程 ---------- */

/**
 * steps：[模块, 角色, 阶段, 步骤名, 用户动作, 可选]
 * links：[起点, 终点, 类型（pass 通过 / return 退回 / optional 可选）, 标注]，序号是 steps 的下标
 */
const JOURNEYS = [
  {
    id: 'j_publish_to_plan', name: '从教师发布挑战到学生拿到学习计划',
    goal: '教师发布一个挑战，学生领取并完成起点诊断，学习计划落到今日任务。',
    roles: [['教师', 'teacher'], ['学生', 'student'], ['平台', 'system']],
    phases: ['发布挑战', '浏览领取', '起点诊断', '学习计划'],
    steps: [
      ['m_challenge_admin', 0, 0, '新建并发布挑战', '填写背景、目标和难度，选好评价量规，发布到挑战大厅。'],
      ['m_ai_policy', 0, 0, '设定 AI 使用边界', '决定这个挑战里哪些 Agent 可用、最多委托几次。'],
      ['m_rubric', 0, 0, '发布评价量规', '挑战关联的量规必须已发布，否则挑战不能发布。系统已预置一份可直接使用。', true],
      ['m_challenge_hall', 1, 1, '在挑战大厅找到它', '按主题浏览已发布的挑战，看背景、目标和情境。'],
      ['m_claim', 1, 1, '领取挑战', '在挑战详情页领取。'],
      ['m_claim', 2, 1, '生成项目与起点诊断', '领取的同时生成起点诊断和项目，项目进入「诊断中」。'],
      ['m_diagnostic', 1, 2, '答 5 道起点题', '全部答完后提交。'],
      ['m_diagnostic', 2, 2, '按薄弱维度生成学习计划', '给出四个维度的起点得分和小结，计划项变成任务。'],
      ['m_today', 1, 3, '任务出现在今日任务', '学习计划的任务进入今日任务，按顺序推进。'],
    ],
    links: [],
  },
  {
    id: 'j_hypothesis_verdict', name: '从提出假设到裁决 Agent 建议',
    goal: '学生写下假设，委托三个 Agent，用沙盘证据驳回站不住的建议。',
    roles: [['学生', 'student'], ['Agent 团队', 'external'], ['平台', 'system']],
    phases: ['提出假设', '委托分析', '寻优与验证', '裁决'],
    steps: [
      ['m_agent', 0, 0, '写一条假设', '写下可度量的假设：带指标和目标值。'],
      ['m_agent', 0, 1, '委托研究员分析假设', '点「分析我的假设」。'],
      ['m_agent', 0, 1, '委托质疑者质疑假设', '点「质疑这条假设」。'],
      ['m_ai_policy', 2, 1, '检查 AI 使用边界', '每次委托前核对：答辩中、该 Agent 被关闭、委托次数用完，都会被拒绝。'],
      ['m_agent', 0, 2, '委托策略师方案寻优', '点「方案寻优」，得到一组建议参数。'],
      ['m_agent', 1, 2, '给出分析、质疑与建议', '结论由本地规则和真实沙盘计算生成，每条依据可点开核对。'],
      ['m_sandbox', 0, 2, '在突发情境运行策略师方案', '把策略师的参数放到突发情境里跑一次，拿到证据。', true],
      ['m_agent', 0, 3, '附证据驳回', '回到裁决，写明理由并附上这次运行作为证据，驳回策略师。'],
      ['m_agent', 0, 3, '直接采纳', '另一条路：不看证据直接采纳，会被识别为「未验证即采纳」误区，见旅程「从发现误区到微任务干预」。', true],
    ],
    links: [[5, 6, 'optional', '先验证'], [6, 7, 'optional', '作为证据'], [5, 8, 'optional', '直接采纳']],
  },
  {
    id: 'j_sandbox_plans', name: '从沙盘实验到方案对比',
    goal: '在沙盘里看清浪费、排队、成本的此消彼长，存出两版方案并对比。',
    roles: [['学生', 'student'], ['平台', 'system']],
    phases: ['沙盘实验', '存出第一版', '调整重存', '对比方案'],
    steps: [
      ['m_sandbox', 0, 0, '调参数运行沙盘', '调参数，看浪费、排队、成本怎么联动。'],
      ['m_plans', 0, 1, '存为方案 v1', '写清方案说明和依据。'],
      ['m_plans', 1, 1, '三个情境检查约束', '保存时服务端在三个情境下跑一遍，指出哪些约束没过、哪些情境还没跑过。'],
      ['m_sandbox', 0, 2, '调好参数再跑', '针对没过的情境调整参数，重新运行。'],
      ['m_plans', 0, 2, '存为方案 v2', '必须写修订原因：上一版哪里不行、改了什么。v2 成为当前方案。'],
      ['m_plans', 0, 3, '并排对比两版', '两版在三个情境下的指标并排对比。'],
    ],
    links: [],
  },
  {
    id: 'j_submit_review', name: '从提交作品到评审通过',
    goal: '学生附证据提交作品；教师退回后学生修订重交，教师复核通过。',
    roles: [['学生', 'student'], ['教师', 'teacher']],
    phases: ['提交作品', '教师评审', '修改重交', '复核通过'],
    steps: [
      ['m_submit', 0, 0, '附运行证据提交作品', '选当前方案版本，附上至少一条该版本的沙盘运行。'],
      ['m_review', 1, 1, '查看待评审作品', '看方案、证据和关键判断。'],
      ['m_today', 0, 2, '收到修改任务', '作品被退回，今日任务出现修改任务，能看到教师的意见。'],
      ['m_plans', 0, 2, '修订方案', '在方案版本里修订，存出新版本。'],
      ['m_submit', 0, 2, '重新提交', '用新版本重新提交作品。'],
      ['m_review', 1, 3, '复核通过', '教师通过，项目进入「评审通过」，可以开始答辩。'],
      ['m_review', 1, 1, '直接通过', '作品没有问题时一次通过，无需修改。', true],
    ],
    links: [[1, 2, 'return', '退回修改'], [1, 6, 'pass', '通过'], [4, 1, 'return', '重交再审']],
  },
  {
    id: 'j_misconception_micro', name: '从发现误区到微任务干预',
    goal: '教师从共性误区里发现问题，下发微任务，学生完成后看到变化。',
    roles: [['教师', 'teacher'], ['学生', 'student'], ['平台', 'system']],
    phases: ['发现误区', '发起干预', '完成微任务', '查看变化'],
    steps: [
      ['m_misconceptions', 2, 0, '识别共性误区', '从学生的关键判断里识别五类误区，按班级汇总。'],
      ['m_misconceptions', 0, 0, '在误区下看到学生', '学情与误区页，某个误区下列出学生名单。'],
      ['m_intervention', 0, 1, '发起针对性微任务', '从模板生成微任务，选择学生，下发。'],
      ['m_intervention', 2, 2, '微任务进入今日任务', '微任务出现在学生的今日任务里。'],
      ['m_intervention', 1, 2, '完成微任务', '在今日任务里打开作答，答对才算完成。'],
      ['m_intervention', 0, 3, '看干预前 / 现在', '回到同一页，对比干预前后的判断表现。'],
      ['m_intervention', 0, 3, '结束干预', '确认改善后结束这次干预。', true],
    ],
    links: [],
  },
  {
    id: 'j_defense_credential', name: '关闭 AI 的新情境答辩与凭证签发',
    goal: '学生关掉 AI，在没见过的情境里证明能力留下来了；教师复核并签发能力凭证。',
    roles: [['学生', 'student'], ['平台', 'system'], ['教师', 'teacher']],
    phases: ['开启答辩', '独立作答', '自动评分', '复核签发', '查看凭证'],
    steps: [
      ['m_defense', 0, 0, '开始答辩', '作品评审通过后，在「提交与答辩」里开始答辩。'],
      ['m_defense', 1, 0, '关闭 AI 辅助', '之后委托按钮变灰，绕过界面直接请求也会被拒绝。'],
      ['m_defense', 0, 1, '在新情境里作答并提交', '题目来自没见过的情境。'],
      ['m_rubric', 1, 2, '按量规逐维评分', '本地评分器按量规给出四个维度的得分和等级。'],
      ['m_defense_review', 2, 3, '逐维调整后签发', '在答辩评审里核对评分，可逐维调整后签发。'],
      ['m_defense_review', 1, 3, '生成能力凭证', '凭证带编号，任何人可凭编号核验。'],
      ['m_profile', 0, 4, '在能力档案看到凭证', '能力档案里出现凭证，项目进入「已签发」。'],
    ],
    links: [],
  },
  {
    id: 'j_ops_route_dict', name: '从工服改配置到网关生效',
    goal: '管理员在工服控制台新增并停用一条路由、新增并停用一个字典项，看网关和学习服务如何生效。',
    roles: [['管理员', 'admin'], ['网关', 'system'], ['教师', 'teacher']],
    phases: ['新增路由', '网关生效', '停用路由', '维护字典'],
    steps: [
      ['m_gateway', 0, 0, '新增一条路由', '在路由表里新增前缀和目标服务，路由版本号递增。'],
      ['m_gateway', 1, 1, '拉取最新路由表', '网关每 5 秒去工服拉路由表；也可以在路由表页手动刷新。'],
      ['m_gateway', 1, 1, '按最长前缀转发', '新前缀的请求经网关去掉前缀后转发到目标服务；路由匹配测试能看命中哪条。'],
      ['m_gateway', 0, 2, '停用路由', '停用后版本号再次递增。'],
      ['m_gateway', 1, 2, '不再转发该前缀', '5 秒内，该前缀的请求不再被转发。'],
      ['m_dicts', 0, 3, '新增字典项', '例如给挑战难度加一档。'],
      ['m_challenge_admin', 2, 3, '教师可以选它', '最多 30 秒后，教师在挑战里可以选这个新选项。'],
      ['m_dicts', 0, 3, '停用字典项', '不再允许使用的选项停用掉。'],
      ['m_dicts', 1, 3, '学习服务拒绝已停用项', '学习服务的字典缓存最多 30 秒，之后拒绝使用已停用的字典项。'],
    ],
    links: [],
  },
];

/* ---------- 从控制器读取接口 ---------- */

const MAPPING = /@(Get|Post|Put|Delete|Patch)Mapping(?:\(\s*(?:value\s*=\s*)?"([^"]*)"[^)]*\))?/g;
const ROLE_NAMES = { STUDENT: '学生', TEACHER: '教师', ADMIN: '管理员' };

const rolesOf = (text) => text.replaceAll('Roles.', '').split(',').map((s) => s.trim().replaceAll(/[{}]/g, '')).filter(Boolean);
const slug = (path) => path.replace(/^\//, '').replace(/\{(\w+)\}/g, '$1').replace(/[^A-Za-z0-9]+/g, '_').toLowerCase();

/** 读出某个服务里全部接口。只认 @RestController；返回页面的控制器不算接口。 */
function readEndpoints(service) {
  const root = join(LAB, service.dir, 'src', 'main', 'java');
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('Controller.java')) files.push(path);
    }
  };
  walk(root);
  const out = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('@RestController')) continue;
    const src = relative(REPO, file);
    // 标在类上的角色对整个控制器生效
    const classStart = text.search(/\n(?:public\s+)?(?:final\s+)?class\s+\w+/);
    const classRole = /@RequireRole\(([^)]*)\)/.exec(text.slice(0, classStart));
    for (const match of text.matchAll(MAPPING)) {
      const method = match[1].toUpperCase();
      // 没匹配到路径却带着括号：是多路径等写法，需要人工处理，不能当成根路径
      if (match[2] === undefined && /^@\w+Mapping\s*\(/.test(text.slice(match.index, match.index + 40))) {
        throw new Error(`${src}：无法识别的映射 ${text.slice(match.index, match.index + 60).split('\n')[0]}`);
      }
      const local = match[2] ?? '';
      // 方法上的角色标注只到方法签名为止，不能读到下一个方法上去
      const rest = text.slice(match.index, match.index + 600);
      const signature = /public\s+[\w<>, ?[\]>]+\s+(\w+)\s*\(/.exec(rest);
      const methodRole = /@RequireRole\(([^)]*)\)/.exec(signature ? rest.slice(0, signature.index) : rest);
      const internal = local.startsWith('/internal/');
      out.push({
        service, method, internal,
        path: internal ? local : `${service.prefix}${local}`,
        roles: rolesOf((methodRole ?? classRole)?.[1] ?? ''),
      });
    }
  }
  return out;
}

function readAllEndpoints() {
  return SERVICES.flatMap((service) => (
    service.code !== 'frontend' ? readEndpoints(service)
      // 业务前端是 Node 服务，只有 frontend/server.mjs 里一个健康检查接口
      : [{ service, method: 'GET', path: '/healthz', internal: false, roles: [] }]
  ));
}

const endpointId = (e) => {
  const body = e.path.startsWith(e.service.prefix ?? '') ? e.path.slice((e.service.prefix ?? '').length) : e.path;
  return `ep_${e.service.key}_${e.method.toLowerCase()}_${slug(body)}`;
};

const endpointNote = (e) => {
  const key = `${e.method} ${e.path}`;
  if (e.internal) return '服务之间调用，外部请求会被拒绝。';
  if (NO_LOGIN.includes(key)) return '无需登录。';
  return e.roles.length ? `角色：${e.roles.map((r) => ROLE_NAMES[r] ?? r).join('、')}。` : `${e.service.open}。`;
};

/* ---------- 读取网关的访问统计 ---------- */

/** 网关记录的路径里，参数段统一写成 {id}；版图里的参数名各不相同，按「一段任意非空内容」来匹配。 */
const matches = (pattern, path) => {
  const a = pattern.split('/');
  const b = path.split('/');
  return a.length === b.length && a.every((seg, i) => (seg.startsWith('{') ? b[i] !== '' : seg === b[i]));
};

/** 返回 { traffic, days, unmatched }；服务没启动时返回 null。 */
async function readTraffic(endpoints) {
  let token;
  try {
    token = await login(ACCOUNTS.teacher); // 调用统计只对教师开放，用演示教师账号读取
  } catch {
    return null;
  }
  const trend = await api('GET', '/gateway/stats/trend?days=30', { token });
  const days = (trend.data ?? []).map((row) => row.log_day);
  const traffic = {};
  const unmatched = new Set();
  for (const day of days) {
    const daily = await api('GET', `/gateway/stats/daily?date=${day}`, { token });
    for (const row of daily.data.interfaces) {
      const hit = endpoints.find((e) => e.method === row.method && matches(e.path, row.path_tpl));
      if (!hit) {
        unmatched.add(`${row.method} ${row.path_tpl}`);
        continue;
      }
      traffic[endpointId(hit)] = { ...(traffic[endpointId(hit)] ?? {}), [day]: { count: row.count } };
    }
  }
  return { traffic, days, unmatched: [...unmatched] };
}

/* ---------- 组装 ---------- */

const fail = (problems) => {
  console.error('版图内容与代码不一致，未写入：');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
};

const doc = (id, title, url) => ({ id, title, url });

function buildState(found, traffic) {
  const state = blankState(SYSTEM_NAME, SYSTEM_DESC);

  /* 接口：说明来自 API 表，角色来自代码 */
  const keyOf = (e) => `${e.method} ${e.path}`;
  const missing = found.filter((e) => !API[keyOf(e)]);
  const stale = Object.keys(API).filter((key) => !found.some((e) => keyOf(e) === key));
  if (missing.length || stale.length) {
    fail([
      ...missing.map((e) => `代码里的接口「${keyOf(e)}」在 API 表里没有说明`),
      ...stale.map((key) => `API 表里的「${key}」在代码里找不到`),
    ]);
  }
  const endpointByKey = new Map();
  for (const e of found) {
    const endpoint = createEndpoint({
      id: endpointId(e), serviceId: e.service.id, method: e.method, path: e.path,
      description: `${API[keyOf(e)]}${endpointNote(e)}`,
      doc: API_DOC,
    });
    state.endpoints.push(endpoint);
    endpointByKey.set(keyOf(e), endpoint);
  }
  if (new Set(state.endpoints.map((e) => e.id)).size !== state.endpoints.length) fail(['接口编号有重复']);

  /* 页面 */
  const pageSource = new Map();
  const pageLink = new Map();
  for (const [id, name, target, note, src] of PAGES) {
    const web = target.startsWith('http') ? new URL(target) : null;
    state.pages.push(createPage({ id, name, route: web ? `${web.pathname}${web.hash}` : target, note }));
    pageSource.set(id, src);
    // 带 :id 这类参数的页面没有固定网址，不给可点击的入口
    if (web && !web.hash.includes('/:')) pageLink.set(id, target);
  }
  const pageById = new Map(state.pages.map((p) => [p.id, p]));

  /* 领域与功能模块 */
  const problems = [];
  for (const domain of MODULES) {
    state.modules.push(createModule({ id: domain.id, name: domain.name, icon: domain.icon, description: domain.description, parentId: null }));
    for (const spec of domain.children) {
      const capabilityIds = spec.caps.map(([name, roles, description, rules], i) => {
        const capability = createCapability({ id: `cap_${spec.id.replace(/^m_/, '')}_${i + 1}`, name, roles, description, rules });
        state.capabilities.push(capability);
        return capability.id;
      });
      const pageIds = [];
      for (const id of spec.pages) {
        if (pageById.has(id)) pageIds.push(id);
        else problems.push(`模块「${spec.name}」引用了不存在的页面 ${id}`);
      }
      let n = 0;
      const docs = [];
      for (const id of pageIds) {
        n += 1;
        const name = pageById.get(id).name;
        if (pageLink.has(id)) docs.push(doc(`${spec.id}_open${n}`, `打开页面（本机运行时）：${name}`, pageLink.get(id)));
        docs.push(doc(`${spec.id}_view${n}`, `页面源码：${name}`, `atlas-lab/${pageSource.get(id)}`));
      }
      spec.src.forEach((path, i) => docs.push(doc(`${spec.id}_src${i + 1}`, `后端实现：${path.split('/').pop()}`, `atlas-lab/${path}`)));
      state.modules.push(createModule({
        id: spec.id, name: spec.name, icon: spec.icon, description: spec.description, parentId: domain.id, capabilityIds, pageIds, docs,
      }));
      // 这个模块真正用到的接口，反向记到接口上
      for (const key of spec.api) {
        const endpoint = endpointByKey.get(key);
        if (!endpoint) problems.push(`模块「${spec.name}」引用了不存在的接口「${key}」`);
        else endpoint.moduleIds.push(spec.id);
      }
    }
  }
  if (problems.length) fail(problems);

  /* 微服务：关联到用了它接口的模块；业务前端另关联到所有有页面的模块 */
  for (const service of SERVICES) {
    const byEndpoints = state.endpoints.filter((e) => e.serviceId === service.id).flatMap((e) => e.moduleIds);
    const byPages = service.code === 'frontend' ? state.modules.filter((m) => m.pageIds.length).map((m) => m.id) : [];
    state.services.push(createService({
      id: service.id, name: service.name, code: service.code, repo: `${REPO_URL}/${service.dir ?? ''}`.replace(/\/$/, ''),
      moduleIds: [...new Set([...byEndpoints, ...byPages])],
    }));
  }

  /* 旅程 */
  for (const spec of JOURNEYS) {
    const roles = spec.roles.map(([name, icon], i) => ({ id: `${spec.id}_role${i + 1}`, name, icon }));
    const phases = spec.phases.map((name, i) => ({ id: `${spec.id}_phase${i + 1}`, name }));
    const steps = spec.steps.map(([moduleId, role, phase, title, action, optional], i) =>
      createStep({ id: `${spec.id}_step${i + 1}`, moduleId, roleId: roles[role].id, phaseId: phases[phase].id, title, action, optional: Boolean(optional) }));
    const connections = spec.links.map(([from, to, kind, label], i) => ({ id: `${spec.id}_conn${i + 1}`, from: steps[from].id, to: steps[to].id, kind, label }));
    state.journeys.push(createJourney({ id: spec.id, name: spec.name, goal: spec.goal, roles, phases, steps, connections }));
  }

  /* 请求量 */
  for (const [id, days] of Object.entries(traffic)) state.traffic[id] = days;

  return state;
}

/* ---------- 主流程 ---------- */

const found = readAllEndpoints();
const log = await readTraffic(found);
const state = buildState(found, log?.traffic ?? {});

const target = resolve(process.argv[2] ?? join(LAB, 'atlas'));
const store = new SystemStore(new NodeStorage(), target);
await store.create(state); // 目录里已经有版图、或数据校验不过，都会在这里拒绝
const { state: saved } = await store.load();

const leaves = MODULES.reduce((n, d) => n + d.children.length, 0);
const count = (key) => state.endpoints.filter((e, i) => found[i].service.key === key).length;
console.log(`已生成「${saved.system.name}」→ ${target}`);
console.log(`  领域 ${MODULES.length} 个，功能模块 ${leaves} 个，能力 ${state.capabilities.length} 项，页面 ${state.pages.length} 个`);
console.log(`  旅程 ${state.journeys.length} 条，共 ${state.journeys.reduce((n, j) => n + j.steps.length, 0)} 个步骤`);
console.log(`  接口 ${state.endpoints.length} 个：前端 ${count('frontend')}、网关 ${count('gateway')}、工服 ${count('common')}、学习 ${count('learn')}、评估 ${count('assess')}`);
if (log) {
  const total = Object.values(state.traffic).reduce((n, days) => n + Object.values(days).reduce((m, d) => m + d.count, 0), 0);
  console.log(`  请求量：网关访问统计 ${log.days.join('、')}，${Object.keys(state.traffic).length} 个接口共 ${total} 次调用`);
  for (const row of log.unmatched) console.log(`  注意：网关记录「${row}」对不上任何接口，已跳过`);
} else {
  console.log('  请求量：服务未启动，未写入');
}
