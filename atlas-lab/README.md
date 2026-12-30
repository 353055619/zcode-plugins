# 第二课堂之外 · 未来学习工坊

学生带着校园里的真实难题，和一支**可以质疑的 Agent 团队**共事：自己写假设、决定委托什么、在沙盘里看见浪费与排队的此消彼长、用证据驳回站不住的建议，最后**关掉 AI** 在没见过的情境里证明能力真的留下来了。平台记下学生做过的每个关键判断，教师据此回放、干预、签发能力凭证。

- 业务前端（学生 + 教学管理）：<http://127.0.0.1:18180>
- 工服控制台（管理员）：<http://127.0.0.1:18110/admin/>
- 网关健康与当前路由：<http://127.0.0.1:18100/gateway/health>

Agent 是**本地模拟**的：结论来自真实的数据计算与沙盘实验，每条依据都能点开核对，不需要任何外部密钥。

## 入口与账号

| 入口 | 地址 | 账号 |
| --- | --- | --- |
| 学生 | <http://127.0.0.1:18180> | 李明 `student / student123`、赵雨桐 `student2 / student2`、陈浩 `student3 / student3`、孙倩 `student4 / student4` |
| 教师 | <http://127.0.0.1:18180> | 王慧 `teacher / teacher123`、刘洋 `teacher2 / teacher2` |
| 管理员（工服控制台） | <http://127.0.0.1:18110/admin/> | `admin / admin123` |

登录页可以一键填入账号；右上角头像菜单能在学生和教师之间切换身份，后端按令牌里的角色校验，切换不是前端摆设。

## 十分钟走一遍

当前数据里四名学生停在不同阶段，每条旅程都能直接接着操作。

| 旅程 | 怎么走 |
| --- | --- |
| ① 发布 → 领取 → 学习计划 | 教师：挑战与 AI 边界 → 选「专家难度测试挑战」→ 发布。学生（李明）：挑战大厅 → 领取它 → 答 5 道起点题 → 看个性化学习计划，任务出现在「今日任务」 |
| ② 假设 → 委托 → 质疑 → 裁决 | 学生（陈浩）：项目 → Agent 协作 → 写一条假设 → 依次点「分析我的假设」「质疑这条假设」「方案寻优」→ 策略师卡上点「在突发客流周运行」→ 回到裁决，附上这次运行作为证据，驳回 |
| ③ 沙盘 → 冲突 → 修订 → 对比 | 学生：沙盘实验调参数看浪费、排队、成本怎么联动 → 方案版本存为 v1 → 调好再存 v2 → 页面下方并排对比两版在三个情境下的指标 |
| ④ 误区 → 微任务 → 变化 | 教师：学情与误区 → 某个误区下点「发起针对性微任务」→ 下发。学生（陈浩）：今日任务里完成它。教师回到同一页看「干预前 / 现在」 |
| ⑤ 提交 → 退回 → 重交 → 复核 | 教师：作品评审里已有赵雨桐的待评审作品 → 退回并写意见 → 学生在今日任务看到修改任务 → 修订方案重交 → 教师通过 |
| ⑥ 关 AI 答辩 → 评分 → 签发 | 学生（赵雨桐，在⑤通过之后）：提交与答辩 → 开始答辩（AI 全部关闭，委托按钮变灰，绕过界面直接请求也会被拒绝）→ 作答提交 → 按量规逐维评分。教师：答辩评审里已有孙倩的答辩待签发，可逐维调整后签发 → 学生在能力档案看到凭证 |

李明已经走完全程，他的「能力档案」和教师端的「学生回放」能看到完整的判断记录。

## 日常操作

| 想做什么 | 命令 |
| --- | --- |
| 构建（会先停服务） | `scripts/build.sh` |
| 启动 / 停止 / 看状态 | `scripts/start.sh`、`scripts/stop.sh`、`scripts/status.sh` |
| 清空数据重来 | `scripts/reset.sh` |
| 清空并写入演示数据 | `scripts/reset.sh --seed` |
| 接口级验收（会重置数据） | `scripts/e2e.sh` |
| 浏览器走六条旅程（会重置数据） | `node tests/ui-journeys.mjs` |
| 页面巡检截图 / 工服界面验收 | `node tests/ui-tour.mjs`、`node tests/admin-tour.mjs` |
| 生成业务能力版图数据 | `node scripts/export-atlas.mjs`（服务启动时运行会带上真实请求量；写到 `atlas/`，可用 ZCode 的「业务能力版图」插件打开） |
| 用容器跑（构建镜像 / 启动 / 停止） | `scripts/container.sh build`、`scripts/container.sh up`、`scripts/container.sh down` |
| 从容器方式切回本机 jar | `scripts/container.sh down`，然后 `scripts/start.sh --local` |

只需要本机的 Java 21、Maven、Node；没有 Docker 也能完整运行。

两种运行方式用的是同一组端口，不能同时开。`container.sh up` 之后，`start.sh`、`stop.sh`、`reset.sh`、`status.sh` 和各验收脚本都会自动按容器方式操作（状态输出第一行写明当前是哪种方式）；要回本机 jar，用 `start.sh --local`。

## 端口与服务

| 服务 | 端口 | 职责 |
| --- | --- | --- |
| 业务前端 | 18180 | 一个 Vue 3 微服务承载学生端与教学管理端；浏览器只和它同源通信，请求反向代理到网关 |
| API 网关 | 18100 | 每 5 秒读取工服路由表，按最长前缀真实转发；每个请求分配请求 ID 并写访问日志 |
| 工服 | 18110 | 账号与登录、路由表、数据字典；自带独立的管理界面 |
| 学习任务与智能协作 | 18120 | 挑战、项目、假设、Agent 协作、沙盘实验、今日任务 |
| 实践评估与能力档案 | 18130 | 量规、AI 使用边界、诊断、评审、答辩、误区与干预、凭证 |

五个端口都只监听本机回环地址。端口可用环境变量覆盖（`ATLAS_COMMON_PORT`、`ATLAS_GATEWAY_PORT`、`ATLAS_LEARN_PORT`、`ATLAS_ASSESS_PORT`、`ATLAS_FRONTEND_PORT`）。

## 数据、日志与配置

- **数据**：每个服务一个独立数据库文件。本机方式在 `data/` 下（`common.db`、`gateway.db`、`learn.db`、`assess.db`）；容器方式在每个后端各自的数据卷里（`atlas-lab-common-data` 等；container 的数据卷不能被多个容器同时挂载，所以不共用）。重启不丢；重置后启动时自动写回初始账号、路由、字典、量规与挑战。
- **日志**：本机方式在 `logs/<服务名>.log`，前端 `logs/frontend.log`；容器方式用 `scripts/container.sh logs <服务名>`。运行中的进程号在 `run/`。
- **配置**：密钥 `ATLAS_AUTH_SECRET`、服务间令牌 `ATLAS_INTERNAL_TOKEN`、数据目录 `ATLAS_DATA_DIR`；Agent 后端 `ATLAS_AGENT_BACKEND=local|remote`，`remote` 时再给 `ATLAS_AGENT_REMOTE_URL`、`ATLAS_AGENT_MODEL`、`ATLAS_AGENT_API_KEY`。
- **接口清单**：[docs/api.md](docs/api.md)。
- **容器**：`deploy/docker/` 下三个 Dockerfile；Docker 用 `docker-compose.yml`，本机的 Apple container 用 `scripts/container.sh`（它没有 compose 子命令），两边是同一套服务名、端口和数据卷。

## 实测结果（2026-12-26，本机 jar 与 Apple container 两种方式）

| 验收 | 做了什么 | 结果 |
| --- | --- | --- |
| 接口级验收 `scripts/e2e.sh` | 六条旅程 + 21 项权限（含绕过网关直连、服务间令牌）+ 5 项 AI 边界 + 评估服务宕机时的失败分支 + 网关统计与请求追踪 + 动态路由与字典生效 + 重启后数据仍在 | 两种方式各跑一遍，均 105 / 105 |
| 浏览器六条旅程 `tests/ui-journeys.mjs` | 真实 Chrome 里点按钮、填表单走完六条旅程，每步用接口读数核对 | 两种方式均 33 / 33，页面零报错 |
| 页面巡检 `tests/ui-tour.mjs` | 20 个关键页面截图、收集控制台错误与失败请求 | 两种方式均 0 问题 |
| 工服界面 `tests/admin-tour.mjs` | 新增路由 5 秒内经网关可用、停用后不再转发；字典新增后教师可用、停用后学习服务拒绝；账号新建即可登录；教师进不了控制台 | 两种方式均 13 / 13 |
| 容器构建与启动 `scripts/container.sh` | 在 Apple container 1.5.0 上从源码构建五个镜像；五个容器启动到全部就绪；容器删除重建后数据仍在（接口验收的「重启后数据仍在」在容器方式下验的就是数据卷） | 镜像 5 / 5；首次构建前端 37 秒、工服 106 秒，依赖有缓存后重建 2–9 秒；启动 18–34 秒 |

两种方式各跑一遍时都核对过「到底是谁在提供服务」：容器方式下 5 个容器在运行、本机 jar 进程为 0，本机方式下相反。报告与截图来自最后一次运行（本机 jar）：[docs/e2e-report.json](docs/e2e-report.json)、[docs/ui-journeys-report.json](docs/ui-journeys-report.json)、[docs/admin-tour-report.json](docs/admin-tour-report.json)、[docs/screenshots](docs/screenshots/)。

## 没验证的部分与已知限制

- **`docker-compose.yml` 没有在 Docker 上实际运行过**：本机用的是 Apple 的 container（没有 compose 子命令），这份文件只按官方结构定义校验过；同一套编排已经用 `scripts/container.sh` 实际构建、运行并验收。
- **单独重启一个容器后，别的容器要 8–12 秒才能重新连上它**：容器重建后地址会变，名字解析的更新有延迟，之后自行恢复。用 `scripts/container.sh up`（或容器方式下的 `start.sh`）重启会自动等到容器之间能互通再返回；手动停、起单个容器会有这段空档。
- **容器方式没有自动拉起**：container 不支持重启策略，服务挂了用 `start.sh` 重新启动。
- **远程大模型 Agent 没验证**：`remote` 后端按 OpenAI 兼容接口写的，没有真实调用过；默认且验收用的是本地模拟。
- **只在本机的 Chrome 上验证**（含无头模式），Safari、Firefox 没测。窄屏布局：学生端主要页面在 390 像素宽度下检查过没有横向溢出，教师端窄屏没有逐页检查，也没有在真实手机上试过。
- **字典改动最多 30 秒后生效**：学习服务对字典有缓存；路由改动是 5 秒内。
- **构建会先停服务**：数据库文件被运行中的进程占着时替换程序会造成数据丢失，所以 `build.sh` 先停再构建。
- **账号没有删除**：演示账号只能新增和修改，清理靠 `reset.sh`。
- 全部是本机、合成数据；登录密钥与演示密码是公开的默认值，不能直接对外。
