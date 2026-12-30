# 格式与识别规则

## 脚本怎么读一张图

按下面的顺序判断，前面的优先。拿不准的不丢，照样输出并写进复核清单。

| 图里的东西 | 判定 | 依据 |
| --- | --- | --- |
| 带文字的矩形 / 椭圆 / 菱形 | 节点 | 文字原生绑定在图形上，或文字中心落在图形里；多段文字里字号最大的是名称，其余作说明；一段文字里用多个空格隔开的「·」「/」分开名称和说明 |
| 装着别的图形的大矩形 | 分区 | 里面至少有一个图形（细条、小圆点也算）≥ 80% 在里面；分区可以嵌套 |
| 贴着分区顶边、几乎同宽的带字矩形 | 分区标题 | 并进分区名，不再单独当节点 |
| 分区里的文字 | 标题 + 说明 | 离分区左上角最近的是标题（映射 `zones` 可指定），其余是说明 |
| 箭头的端点 | 原生绑定 > 生命线 > 就近找节点 > 就近找分区 | 就近：端点离图形 ≤ 28px，且最近的要比第二名近 ≥ 12px；否则标 `unresolved` |
| 一端接在节点边上、另一端悬空的线 | 生命线 | 时序图里从参与方垂下的线；落在它上面的箭头端点算接到该节点 |
| 贴着箭头的游离文字 | 线上标签 | 文字框离箭头 ≤ 24px（骑在线中间算 0），且明显只贴近这一条 |
| 透明边框、贴着箭头或被箭头穿过的矮条（≤ 40px 高） | 标签底 | 不是节点，里面的文字当游离文字 |
| 粗细 ≤ 6px 的细条、小圆点 | 装饰 | 忽略 |
| 两端都不接图形的长横线 | 分隔线 | 第一条之上是页眉，最后一条之下是页脚 |
| 页眉里最大的非数字文字 | 标题 | 同一行右边小一号的是副标题；页眉左上角的视图编号忽略 |
| 虚线、双向箭头 | 保留 | `dashed`、`bidirectional` |

端点接在分区上的箭头（比如「代码仓 → 构建产物」）照样输出，复核清单里单列一节提示。

## 映射文件 `<图名>.mapping.json`

放在图稿旁边、同名加 `.mapping.json`，脚本自动读取；也可以用 `--mapping` 指定别的路径。所有字段都可省略。

```json
{
  "title": "部署视图",
  "subtitle": "前端资源与后端 API 分路",
  "scenario": "S1",
  "zones": { "access": "access-tag" },
  "nodes": {
    "front-alb": { "zone": "access", "role": "loadBalancer", "title": "front-alb-name", "detail": "front-alb-detail" },
    "operator": { "zone": null, "role": "operator" },
    "S1-index": { "zone": null, "role": "actor", "title": ["S1-number", "S1-action"], "detail": "S1-who", "size": [196, 104] }
  },
  "reviewedEdges": { "intranet-request": ["operator", "front-alb"] },
  "edgeLabels": { "private-route": "internal-label" },
  "annotations": { "foot-message": null, "docker": "backend" },
  "lanes": { "lane-1": "academy-web" },
  "entities": { "academy-api": { "name": "Academy API", "kind": "service" } },
  "ignored": ["num", "rule-h", "e1"]
}
```

| 字段 | 作用 |
| --- | --- |
| `title` / `subtitle` | 覆盖标签页标题和副标题（页眉被整个忽略时用） |
| `scenario` | 这张图对应哪个场景（如 `S1`），写进 `index.json`；旅程图靠它和场景视图互相跳转 |
| `zones` | 强制某个图形成为分区，并指定标题文字 id |
| `nodes` | 按图形 id 指定所属分区（`null` = 不在任何分区）、类型 `role`、归到网里的哪个实体 `entity`、名称文字 `title`、说明文字 `detail`（都可以是文字 id 数组，按顺序拼起来）；`size: [宽, 高]` 放大图形、`at: [x, y]` 挪位置，用来把小徽标撑成能放下文字的卡片 |
| `lanes` | 泳道绑定实体：`{"泳道分区 id": "实体 id"}`。泳道里的步骤（类型 `step`）自动生成"执行"关系 |
| `reviewedEdges` | 人工确认的箭头端点：`[起点, 终点]`，可以是节点或分区 id |
| `edgeLabels` | `{"箭头 id": "文字 id"}`，给离箭头较远或同时贴近几条箭头的标签手动配对 |
| `annotations` | 把游离文字归到某个分区（`null` = 全局说明） |
| `entities` | 覆盖某个实体的名称、说明、类型（`{"实体 id": {"name": …, "detail": …, "kind": …}}`），合并多个视图的实体时用它定一个统一的叫法 |
| `ignored` | 完全不需要的元素 id |

`role` 可选值见原型 `diagram.js` 的 `KINDS`：actor、browser、loadBalancer、gateway、cms、service、admin、database、external、middleware、repository、contract、artifact、node。`partner`、`identity`、`training`、`operator`、`ingress` 会归到相近类型。

## 输出：一张网 + 每个视图的布局

所有图共用一张网，每张图只是一个视图的布局。改一处实体，所有视图同时生效；关系属于网，不要求画在某张图上。

**`public/diagrams/graph.json`**（`atlas-graph/1`）

```text
revision                                 网内容的指纹，原型据此提示"文件已更新"
nodes[]   { id, name, kind, detail, props{}, views[], lanes[]?, origin? }
          views = 作为卡片出现在哪些视图；lanes = 作为泳道出现在哪些视图；origin: "edit" = 原型里新增的
edges[]   { id, from, to, label, dashed, bidirectional, arrow, unresolved, note?, props{}, views[], origin? }
          id 形如 "视图:箭头"；views = 画在哪些视图（可以为空，只在侧栏可见）；
          端点是实体 id，或 "zone:<视图>:<分区>"（从分区看出去的连线）
```

**`public/diagrams/<id>.json`**（`atlas-view/1`）

```text
id / title / view / subtitle / group / scenario?
source      { file, revision, mapping }     图稿的仓库相对路径、内容哈希前 12 位、映射文件
size        { width, height }               画布大小
locals      { nodes: {图里的 id: 实体 id}, edges: {箭头 id: 关系 id}}   这张图和网的对应关系，重转时沿用
layout
  zones{}   { x, y, w, h, name, parent, label{x,y,w,h,size}, stroke, fill, entity? }   entity = 泳道绑定的实体
  nodes{}   { x, y, w, h, stroke, fill, dashed?, zone? }     键是实体 id；zone 是这个视图里的分区
  edges{}   { from{side,t}, to{side,t}, straight, via[{x,y,end}], stem, label{x,y,w,h}, stroke, width, points? }
  stems[]   { node, side, t, length, dashed? }
  notes[]   { id, x, y, w, h, text, align, size, color, zone }
```

- 坐标都是图稿坐标系的左上角；`layout.edges` 的 `from` / `to` 是锚点：接在节点的哪条边（`side`）、边的什么位置（`t` 0–1）。
- `straight` 为 true 时两个锚点直接连线；否则经过 `via` 里的中间点，`end` 标明这个点跟着起点节点还是终点节点走。
- `stem` 为 true 的连线（时序图消息）只画 `via` 两点之间的横线，生命线由原型单独画。
- `unresolved` 为 true 的连线带 `note`（原因）和 `points`（原始折线），原型画成红色虚线，用户在侧栏里接上节点。
- 同一个 `index.json` 登记所有视图：`{ id, title, view, file, source, subtitle, group, scenario? }`，`view` 是 `logical / process / development / deployment / scenario / journey` 之一。

### 实体怎么归并

节点归属网里的哪个实体，按顺序判断：映射 `nodes.<id>.entity` > 这张图上次记录的对应关系（`locals`）> 同名同类的已有实体 > 新建（用图里的 id，撞了就加视图前缀）。连线一律新建，id 为 `视图:箭头`。实体的名称、说明、类型以它排在前面的那个视图（`index.json` 顺序）为准，映射 `entities` 可以覆盖。

重新转换一张图时：名称、说明以图稿为准；`props`、原型里新增的实体和关系、用户从别的视图拿进这张图的实体和画过来的关系，都保留。图稿里删掉的节点，没有别的视图用它时才从网里删。

### 原型导出怎么交回

原型「导出」下载的是整包（`atlas-graph-bundle/1`：`graph` + `views: {视图 id: 布局}`）。交回时在仓库根目录运行：

```sh
node .agents/skills/diagram-to-atlas/scripts/convert.mjs --apply-bundle <导出的.json>
```

整包是用户维护过的最新状态：网整体替换，有布局的视图整体替换布局；数据不合格就一个都不写。

## 用户旅程图（泳道图）

旅程图和 4+1 视图一样是 `.excalidraw`，走同一条流程。ICT 学院的五张（S1–S5）由 `ict-academy-4plus1/journeys/build.mjs` 生成：泳道是分区、步骤是卡片、标签骑在连线上并带白底，同时产出同名 `.mapping.json`（标题、副标题、`scenario`、每个步骤的类型、标签归属、要忽略的页眉页脚），所以转换不需要人工复核：

```sh
node ict-academy-4plus1/journeys/build.mjs            # 写出五张图和映射文件
node .agents/skills/diagram-to-atlas/scripts/convert.mjs "ict-academy-4plus1/journeys/S1 旧链接访问 用户旅程.excalidraw" --id journey-s1 --view journey
```

改旅程内容只改 `build.mjs` 里的步骤和连线表再跑一遍；脚本会检查连线穿卡片、连线重合、卡片文字超宽和副标题撞页眉，有问题直接列出来。

## 复核清单 `<id>.review.md`

- 需要确认的箭头：原因 + 附近候选（带距离）。目标是为空。
- 接在分区上的箭头：提示，不用处理。
- 贴近多条箭头的文字：没敢配对，按说明文字保留，需要时用 `edgeLabels` 指定。
- 没有文字的图形 / 没有标题的分区 / 并进分区标题的标题条 / 不支持的元素。
- 并到同一实体的节点 / 绑定了实体的泳道：提示，不用处理。

## 常见情况

- 箭头没接上（「附近没有图形」）：端点离任何图形都超过 28px。看图意写 `reviewedEdges`，或让用户把箭头拉到图形边上再导出。
- 「端点落在几个图形之间」：两个图形离端点差不多近。写 `reviewedEdges`。
- 「两端落在同一个图形上」：箭头起止都落在一个节点里，多半是画错了，问用户。
- 标签没挂到箭头上：标签离箭头超过 24px，用 `edgeLabels` 指定；同时贴近几条箭头（比如两条线共用一段）时清单会列出候选，也得用 `edgeLabels` 指定。
- 标签的白底变成了一个节点：白底要是透明边框、高度 ≤ 40px，并且贴着箭头（≤ 6px）或被箭头穿过。
- 分区名不对：用 `zones` 指定标题文字；不该成分区的图形没有出现在 `zones` / `nodes` 里时，它会被当成节点。
- 同一个东西在两张图里成了两个实体：在其中一张图的映射里写 `nodes.<图形 id>.entity`，指到另一张图里那个实体的 id；泳道对应实体用 `lanes`。想改合并后实体的叫法用 `entities`。
- 不想让它自动按名称合并：同名同类会自动并成一个实体；确实不同的东西，在映射里给其中一个指定别的 `entity`。
- 时序图的消息全变成待确认：检查生命线是否一端贴着参与方方块的边（≤ 8px）。
