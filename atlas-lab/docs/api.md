# 接口一览

所有业务请求经网关访问：`http://127.0.0.1:18100` + 下表路径。网关按工服路由表把 `/api/common`、`/api/learn`、`/api/assess` 三个前缀去掉后转发给对应服务。

## 约定

| 项目 | 说明 |
| --- | --- |
| 登录 | `POST /api/common/auth/login`， body `{ "username", "password" }`，返回 `data.token` |
| 鉴权 | 请求头 `Authorization: Bearer <token>`。令牌带签名和角色，各服务独立验签，绕过网关直连服务端口同样会被拦下 |
| 角色 | `student` / `teacher` / `admin`。下表「角色」列为空表示任意登录用户 |
| 返回 | `{ ok, code, message, data, requestId }`；出错时 `ok=false`，`message` 是可直接展示的中文 |
| 请求 ID | 每个响应都带 `requestId`（响应头 `X-Request-Id`），网关访问日志、页面右下角「请求链路」都按它追踪 |
| 服务间调用 | 带 `X-Internal-Token` 的 `/internal/**` 接口只给服务之间用，外部请求会被拒绝 |

## 工服 common-service（18110）

| 方法 | 路径 | 角色 | 用途 |
| --- | --- | --- | --- |
| POST | `/api/common/auth/login` | — | 登录 |
| GET | `/api/common/auth/me` | — | 当前用户 |
| GET | `/api/common/users/directory` | — | 全部用户的姓名与角色 |
| GET | `/api/common/users/students` | 教师 | 班级学生名单 |
| GET / POST | `/api/common/users` | 管理员 | 账号列表 / 新增 |
| PUT | `/api/common/users/{id}` | 管理员 | 改姓名、角色、班级；带 `password` 即重置密码 |
| GET | `/api/common/dicts` | — | 全部数据字典（业务页面直接读取） |
| GET | `/api/common/dicts/{type}` | — | 某一类字典的启用项 |
| POST / PUT / DELETE | `/api/common/dicts…` | 管理员 | 字典类型与字典项的增改删 |
| GET / POST | `/api/common/routes` | 管理员 | 路由表（含版本号）/ 新增 |
| PUT / DELETE | `/api/common/routes/{id}` | 管理员 | 修改 / 删除 |
| POST | `/api/common/routes/{id}/toggle` | 管理员 | 启用或停用，版本号递增 |
| GET | `/api/common/admin/overview` | 管理员 | 服务健康、路由版本、数量统计 |

## 网关 gateway（18100）

| 方法 | 路径 | 角色 | 用途 |
| --- | --- | --- | --- |
| GET | `/gateway/health` | — | 网关状态与当前加载的路由 |
| GET | `/gateway/routes` | — | 网关内存里的路由表快照（版本、加载时间、上次拉取结果） |
| GET | `/gateway/routes/lookup?path=` | — | 某个路径会匹配到哪条路由、转发到哪个服务 |
| POST | `/gateway/routes/refresh` | 管理员 | 让网关立即去工服拉路由表（平时每 5 秒自动拉） |
| GET | `/gateway/stats/daily?date=` | 教师 | 某天的调用量、错误数、平均耗时、按服务与按接口 |
| GET | `/gateway/stats/trend?days=` | 教师 | 近几天的调用量 |
| GET | `/gateway/stats/requests` | 教师 | 请求明细，可按日期、用户、服务、状态、路径片段筛选 |
| GET | `/gateway/stats/requests/{requestId}` | 教师 | 单次请求的完整链路 |

## 学习任务与智能协作 learn-service（18120）

| 方法 | 路径 | 角色 | 用途 |
| --- | --- | --- | --- |
| GET | `/api/learn/challenges` | — | 挑战大厅 |
| GET | `/api/learn/challenges/{id}` | — | 挑战详情（含量规、主题参数与情境、合成数据摘要） |
| POST / PUT | `/api/learn/challenges…` | 教师 | 新建 / 修改挑战 |
| POST | `/api/learn/challenges/{id}/publish`、`/archive` | 教师 | 发布 / 归档 |
| POST | `/api/learn/projects/claim` | 学生 | 领取挑战（同时生成起点诊断与项目） |
| GET | `/api/learn/projects/mine` | 学生 | 我的项目 |
| GET | `/api/learn/projects` | 教师 | 全部项目 |
| GET | `/api/learn/projects/{id}` | — | 项目详情（方案、假设、最近运行、当前方案） |
| GET | `/api/learn/projects/{id}/timeline` | — | 过程记录：假设、委托、裁决、方案、运行 |
| GET / POST | `/api/learn/projects/{id}/hypotheses` | — | 假设 |
| GET / POST | `/api/learn/projects/{id}/agent-tasks` | — | 委托记录 / 发起委托 `{ agent, taskType, hypothesisId?, planId? }` |
| POST | `/api/learn/agent-tasks/{id}/verdict` | — | 裁决 `{ verdict: adopt\|reject, reasoning, evidenceRunIds }` |
| GET / POST | `/api/learn/projects/{id}/plans` | — | 方案版本 / 新建（服务端会跑三情境检查） |
| GET | `/api/learn/projects/{id}/plans/compare?planA=&planB=` | — | 两版对比 |
| GET | `/api/learn/sandbox/themes`、`/themes/{code}` | — | 主题参数、情境、约束、现状基线 |
| POST | `/api/learn/sandbox/run` | — | 运行沙盘 `{ projectId?, params, scenario, save?, planId?, label?, agentTaskId? }` |
| GET | `/api/learn/projects/{id}/runs`、`/api/learn/runs/{id}` | — | 运行历史 / 单次运行详情 |
| GET | `/api/learn/tasks/mine` | 学生 | 今日任务 |
| POST | `/api/learn/tasks/{id}/done` | 学生 | 标记完成 |

## 实践评估与能力档案 assess-service（18130）

| 方法 | 路径 | 角色 | 用途 |
| --- | --- | --- | --- |
| GET | `/api/assess/rubrics`、`/rubrics/{id}` | — | 评价量规 |
| POST / PUT | `/api/assess/rubrics…` | 教师 | 新建 / 修改 / 发布 |
| GET / PUT | `/api/assess/ai-policies/{challengeId}` | — / 教师 | AI 使用边界：哪些 Agent 可用、最多委托几次、裁决是否必须附证据 |
| GET | `/api/assess/ai-policies` | 教师 | 全部边界 |
| POST | `/api/assess/diagnostics/{id}/submit` | 学生 | 提交起点诊断 `{ answers }`，生成个性化学习计划 |
| GET | `/api/assess/diagnostics/{id}`、`/diagnostics/project/{projectId}` | — | 诊断结果与计划 |
| GET | `/api/assess/diagnostics` | 教师 | 全部诊断 |
| POST | `/api/assess/submissions` | 学生 | 提交作品 `{ projectId, planId, evidenceRunIds, note }`，至少附一条当前方案的运行 |
| GET | `/api/assess/submissions/mine` | 学生 | 我的提交 |
| GET | `/api/assess/submissions`、`/submissions/{id}` | 教师 | 待评审列表 / 详情（含方案、证据、关键判断） |
| POST | `/api/assess/submissions/{id}/review` | 教师 | 退回或通过 `{ decision: return\|pass, note }` |
| POST | `/api/assess/defenses/start` | 学生 | 开启新情境答辩（之后 AI 辅助关闭） |
| POST | `/api/assess/defenses/{id}/submit` | 学生 | 提交答辩 `{ answers }`，本地评分器按量规逐维评分 |
| GET | `/api/assess/defenses/{id}`、`/defenses/mine`、`/defenses` | — / 学生 / 教师 | 答辩详情 / 我的 / 全部 |
| POST | `/api/assess/defenses/{id}/sign` | 教师 | 签发凭证 `{ scores?: { 维度: 等级 }, note }` |
| GET | `/api/assess/credentials?studentId=` | — | 某学生的凭证 |
| GET | `/api/assess/credentials/verify?code=` | — | 凭证核验（无需登录） |
| GET | `/api/assess/profile`、`/profile?studentId=` | — / 教师 | 能力档案：四个维度的起点、过程、答辩后与依据 |
| GET | `/api/assess/students`、`/students/{id}` | 教师 | 学生画像列表 / 回放 |
| GET | `/api/assess/overview` | 教师 | 教学总览 |
| GET | `/api/assess/insights/misconceptions`、`/insights/templates` | 教师 | 共性误区与可下发的微任务模板 |
| GET / POST | `/api/assess/interventions` | 教师 | 干预列表 / 下发微任务 |
| GET | `/api/assess/interventions/{id}` | 教师 | 干预详情（干预前后对比） |
| POST | `/api/assess/interventions/{id}/close` | 教师 | 结束干预 |
| GET | `/api/assess/micro-tasks/mine`、`/micro-tasks/{id}` | 学生 / — | 微任务 |
| POST | `/api/assess/micro-tasks/{id}/complete` | 学生 | 提交答案 `{ optionIndex, note }`，答对才算完成 |

## 健康检查

每个服务：`GET /actuator/health`。业务前端：`GET http://127.0.0.1:18180/healthz`。
