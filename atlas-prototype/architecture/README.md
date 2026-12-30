# 4A 架构全景交互原型

使用 Node.js 22.12+ 和 npm，在仓库根目录执行以下命令。

```sh
cd atlas-prototype
npm ci
npm run dev:4a
```

打开 http://127.0.0.1:5194/ 。无需启动后端或 MCP。默认的 npm run dev 仍打开旧版功能版图。

执行 `npm run test:4a` 验证关系，执行 `npm run build:4a` 构建到 architecture/dist。

所有内容都是演示样本，没有读取真实部署或调用插件。model.js 的 records 是一次业务动作关联的页面、API、服务、实体和部署对象。聚焦保留含有选中对象的记录，多选取并集。仅共享同一网关不会让其他业务都变成直接依赖。视图间按记录重合程度匹配动画起止位置。点击节点在图上高亮链路，侧栏按标签、标题和基本信息排列。用左侧箭头收起或展开，点击画布空白处可清除选中状态。

默认环境为 SIT。切换 DEV、SIT、PROD 会保留当前焦点，重新计算依赖路径和关联业务。选择服务后用「对比」查看环境配置，技术视图提供接口清单。服务依赖图按调用方指向依赖项，区分中间件、二方件与外部集成。可从 Kafka 等依赖项反查直接使用方和间接路径。依赖按服务级配置推导，关联范围代表潜在影响，无法证明每次请求都实际经过这些节点。

选中方块，在右侧「＋ 标签」添加或复用标签。标签按对象 ID 存入本浏览器的 localStorage，同一来源的视图和环境共用，未连接团队共享存储。搜索框输入 #标签名 可定位对象。长标题优先换行，悬停或键盘聚焦可看全文，点击可在详情中阅读。

超过 100 张卡片或高度超过 2400 的画布采用纵向分段渲染，滚轮上下浏览，拖动画布平移，使用缩放按钮调整比例。大图关闭逐卡过渡动画，布局和连线计算仍依赖图的总规模。进入 architecture 目录执行 `node scale-check.mjs` 可用 2000 个合成模块检查可视范围覆盖。该检查只针对业务版图，不代表密集服务依赖图的帧率。

## 双路部署与页面挂载

默认打开「技术 → 部署拓扑」。浏览器分别访问前端 ALB → WCM，以及统一网关 → 后端 ALB → APP ID 内的应用网关 → 微服务 → 数据库。点击 APP ID 标题或网关可在全图中高亮该部署单元的关联链路。浏览器独立显示，统一网关和前后端 ALB 共用接入层。前端和后端分别标明 DMZ 或通用区，后端资源按 APP ID 分组。所有数据库单独放在右侧持久层。示例中 SETW 位于 DMZ，LAB 和 BASE 位于通用区，分区由 public/deployment.json 中 units 的 zone 字段指定。每个 APP ID 包含 Gateway、Admin 和业务微服务。数据库卡片展示地址，点开可复制不含密码的 JDBC URL。账号和密码仅用于界面演示，未使用真实凭据或建立连接。APP ID、路由、分区和实例均为示例。

「应用 → 页面挂载」以门户、页面和提供应用展示逻辑关系。每页标注业务域和功能，选中可查看团队和各个入口路径。默认展示跨门户样例，也可通过业务域下拉切换。developer.huawei.com/cn/talent 是用户提供的逻辑路径，其他页面、团队及下级路径为演示数据，未访问实际站点。挂载关系不代表网络转发。

## 让 AI 修改部署视图

使用 [public/deployment.json](public/deployment.json) 作为部署配置。页面启动时重新读取，开发环境修改后刷新即可。静态部署时更新站点根目录的 deployment.json，同时更新源文件，防止下次构建覆盖。此文件可由浏览器读取，请勿写入密码或密钥。

| 字段 | 编辑方式 |
| --- | --- |
| layers、zones、access | 修改显示名，保留字段键。persistence 对应持久层。 |
| web | 两份 WCM 各自指定 name 与 zone，保留 front 和 frontIn。 |
| units | 每个 APP ID 的 zone 可选 dmz 或 trusted。保留 APP ID 和排列顺序可维持现有标签对应关系。 |
| units[].services | 按显示顺序列出服务键。移动服务时同时移除原归属，每个服务只出现一次，每个应用保留一个 Admin。 |
| services | 修改服务英文短名。APP ID 前缀、示例服务地址、库名和账号会随之变化。保留键以维持业务关联。 |

可以直接给 AI 这样的指令：

> 只编辑 atlas-prototype/architecture/public/deployment.json。把 LAB 放到 DMZ，保留所有 APP ID、服务键和现有依赖。进入 atlas-prototype 运行 npm run test:4a，报告变更及校验结果。

当前支持既有双路布局和样例服务目录。增加节点类型、变更网关转发逻辑或新增业务服务仍需扩展模型。

## 微服务部署属性

点击微服务或应用网关可查看 Docker 属性。部署图、依赖图和环境对比共用 public/deployment.json 中的 runtime。按以下顺序合并配置，后项覆盖前项。

1. runtime.defaults 设置容器端口、仓库模板、健康检查、资源限制和灰度支持。
2. runtime.environments.SIT 等设置各环境的缺省实例数和镜像标签。
3. runtime.workloads.ubms 等使用稳定服务键，每个 APP ID 的网关使用 gateway:SETW 形式的键。contextRoot 是容器内的应用上下文根，route 是网关匹配路径，两者可以不同。
4. runtime.workloads.ubms.environments.SIT 等覆盖单个环境。replicas 包含稳定版和灰度版，ready 缺省等于 replicas。canarySupported 表示能力，canary 为 null 或未配置时没有灰度流量。启用时提供完整的 tag、replicas、percent，percent 是流量百分比，独立于实例比例。

示例实例名与就绪分布由计数生成，未接入运行时监控。健康检查路径由上下文根拼接 healthPath 得到。调整示例配置后执行 npm run test:4a。

## 接口清单

从「技术 → 接口清单」或 [清单预览](http://127.0.0.1:5194/?view=apis) 进入。发布平台（API Gateway、API Mall）与调用类型（人机接口、机器接口）分别维护。提供方使用 API ID，不要求填写微服务。示例用应用标识代填提供方，实际可录入其他值。

- 以 [JSON 模板](public/api-template.json) 批量导入当前环境，或导入清单的导出文件。导出包含当前筛选条件下的所有页。预览时会跳过同一环境下发布平台、提供方、调用类型、方法、路径均相同的记录，发现无效字段则取消整批导入。
- AI 可以直接修改 [public/api-registry.json](public/api-registry.json)，把模板记录放入 DEV、SIT 或 PROD 数组。includeExamples 控制是否加载样例。文件随站点分发，不应包含凭据。
- 浏览器中的变更写入当前站点的 IndexedDB，优先于配置，按环境隔离。不会写回文件、发布接口或连接平台。YAML 可粘贴或从文件读取，作为原文保存，不校验公司内部规格。

## 旧版路由演示

打开 [SIT 示例链路](http://127.0.0.1:5194/?view=trace)，输入 HTTP(S) URL、绝对路径或带方法的请求，例如 `GET /api/setw-ubms/evidence`。只做浏览器内配置匹配，不调用目标地址。查询参数与片段不参与匹配。相同路径有多个方法时可以切换请求方法。清空 URL 后，末列每个服务显示一个代表接口和其余数量，选择服务展开接口。

此演示只使用原型内置路由，不读取新清单。示例将服务配置的 route 作为统一网关入口前缀，按路径段选择最长前缀，通过后端 ALB 发送到所属 APP ID 的 Gateway。应用网关路径由 Gateway 的 route 前缀和服务短名组成，转入服务后替换为 contextRoot。示例中 `/api/setw-ubms/evidence` 经 `/api/setw/ubms/evidence` 转为 `/ubms/evidence`。路由规则支持固定前缀与末尾 /**，接口按方法与固定路径匹配。鉴权说明来自 deployment.json 的 routing，灰度比例来自 runtime。以上信息仅展示配置，不验证凭据或预测一次请求会命中哪个实例。

### 应用 → 开发者视图

用 `?view=developer` 直接打开。左侧是源码仓库，中间为前端应用、APP 网关和微服务，右侧为各模块的语言、运行时、框架及构建工具。箭头表示源码归属和技术选型。服务间的调用方向见「服务依赖」。

在 `public/deployment.json` 的 `development` 中维护示例数据。每个仓库配置 name、url、branch 和 modules。模块的 key 对应 services 中的键、`gateway:APP_ID`、web0 或 web1，每个模块归属一个主仓。path 是相对仓库根目录的路径，stack 引用 stacks 中的配置名。点击语言、运行时、框架或构建工具，按所选字段的完整值跨仓匹配，其他字段不参与筛选。侧栏统计直接使用该组件的模块和去重仓库数。服务详情中的「查看相同技术栈」仍按配置名匹配。修改后刷新页面即可生效。源码配置跨环境共用，未连接 Git 或解析真实构建文件。

## 架构图（一张网 + 多个视图）

打开 [架构图](http://127.0.0.1:5194/?view=diagram&id=ict-deployment)，左侧「架构图」里是 [public/diagrams/index.json](public/diagrams/index.json) 登记的 10 张图：华为 ICT 学院的 4+1 五张视图和 S1–S5 五张用户旅程图（泳道图），底部标签页按「4+1 视图 / 用户旅程」分组。图稿由 Excalidraw 文件转换而来，节点位置、分区、连线方向、虚线和线上标签沿用原图。

底层是一张网（[graph.json](public/diagrams/graph.json)）：节点是实体及其属性，边是关系；每张图只是这张网的一种摆放方式。同一个实体（比如 Academy API）在进程、开发、部署三张图和三条旅程泳道里是同一个节点。旅程图的步骤也是网里的节点，通过「执行」关系挂到泳道对应的实体上。

- 点节点：直接相连的节点保留，其余变淡。侧栏可以改名、说明、类型、分区和自定义属性，改一处所有视图同时生效；「出现在」列出它在哪些视图里（旅程图里作为泳道的也列出来，跳过去会点亮它执行的步骤），上下游分本视图里的和「其他关系」，后者按在哪儿分组（可画到本图 / 各视图 / 未画出），点一下跳过去。切到没有这个实体的视图时自动取消选中。
- 跨视图连关系：工具栏「添加已有」把别的视图里的实体放到这张图上（Esc 收起）；侧栏「连接到…」直接和任意实体建立关系，对方在本视图里时同时画出连线，否则只在侧栏可见，之后对方放进本视图就能在「可画到本图」里点一下画出来。
- 拖动节点改位置，连线跟着走。「新建」或双击空白处加节点；「连线」模式下先点起点再点终点；点线上标签可改标签、设虚线或双向、「移出本图」或删除关系。Ctrl / Cmd+Z 撤销，加 Shift 重做（工具栏的撤销、重做只留图标）。
- 删除分两种：「移出本图」只是不画在这张图上，实体还在网里；「删除实体」从所有视图里删掉它和它的关系（旅程图里绑定它的泳道同时解绑）。
- 改动存在本浏览器的 IndexedDB，优先于文件，刷新不丢。「导出」下载整包（网 + 所有改过的视图布局），交回时在仓库根目录运行 `node .agents/skills/diagram-to-atlas/scripts/convert.mjs --apply-bundle <导出的.json>`；「恢复原图」先确认，再丢掉本机对网和所有视图的修改。文件重新转换过时，顶部会提示当前显示的是本地修改。
- DEV / SIT / PROD 切换、「对比」和接口清单对架构图不生效。

同步图稿用仓库里的 Skill `.agents/skills/diagram-to-atlas/`，也可以直接运行它的脚本：在仓库根目录执行 `node .agents/skills/diagram-to-atlas/scripts/convert.mjs <图.excalidraw> --id <id> --title <名称> --view <view>`。哪些图形算同一个实体、识别规则和映射文件写法见该目录下的 references/format.md。`npm run test:4a` 会一并检查网和每个视图的数据、绘制、编辑和跨视图一致性。
