import {
  Blocks,
  Workflow,
  Database,
  Server,
  ScanLine,
  Compass,
  ClipboardList,
  Map,
  BookOpen,
  MessagesSquare,
  FlaskConical,
  GitCompare,
  FileUp,
  FileCheck,
  Mic,
  Medal,
  FilePenLine,
  Lightbulb,
  Layers,
  Monitor,
  Waypoints,
  Box,
  Table2,
  Cloud,
  Network,
  CodeXml,
  FolderGit2,
  Container,
  HardDrive,
  Route,
  GraduationCap,
  Users,
  BrainCircuit,
  Library,
  Send,
  Link2,
} from "lucide-react";
export const areas = [
  ["业务", Blocks, "#7038e8", ["业务版图", "用户旅程"]],
  [
    "应用",
    Workflow,
    "#2564d6",
    ["应用架构", "接口调用", "代码仓库", "服务依赖"],
  ],
  ["数据", Database, "#008475", ["数据实体", "数据表"]],
  ["技术", Server, "#ba5916", ["部署拓扑", "技术组件", "环境路由"]],
  ["场景", ScanLine, "#8337cc", ["跨层追溯"]],
];
export const nodes = {},
  records = [];
function put(id, name, sub, icon, area, tab = 0) {
  nodes[id] = { id, name, sub, icon, area, tab, rows: [] };
}
export const lanes = [
  ["探索与规划", Compass, "#7842df"],
  ["协作与实践", FlaskConical, "#236bca"],
  ["评价与认证", Medal, "#0a8778"],
];
const actions = [
  [
    "挑战发布",
    "教师发布任务",
    ClipboardList,
    "教师",
    "挑战编辑",
    "POST /challenges",
    0,
    0,
  ],
  [
    "挑战广场",
    "学生选择挑战",
    Library,
    "学生",
    "挑战详情",
    "GET /challenges",
    0,
    0,
  ],
  [
    "能力诊断",
    "识别知识缺口",
    BrainCircuit,
    "学生",
    "诊断问卷",
    "POST /diagnosis",
    0,
    1,
  ],
  ["学习规划", "制定学习路径", Map, "学生", "个人计划", "PUT /plans", 0, 1],
  [
    "假设记录",
    "提出初始判断",
    FilePenLine,
    "学生",
    "研究笔记",
    "POST /hypotheses",
    0,
    2,
  ],
  [
    "Agent 协作",
    "查证与反驳",
    MessagesSquare,
    "学生",
    "协作空间",
    "POST /agents/run",
    0,
    2,
  ],
  [
    "沙盘实验",
    "模拟备餐策略",
    FlaskConical,
    "学生",
    "实验控制台",
    "POST /runs",
    1,
    3,
  ],
  [
    "方案对比",
    "比较实验结果",
    GitCompare,
    "学生",
    "方案对照",
    "GET /runs/diff",
    1,
    3,
  ],
  [
    "成果提交",
    "提交作品与证据",
    FileUp,
    "学生",
    "成果编辑",
    "POST /works",
    1,
    4,
  ],
  [
    "成果审核",
    "复核与退回",
    FileCheck,
    "教师",
    "评审工作台",
    "PATCH /works/review",
    1,
    4,
  ],
  ["独立答辩", "验证能力迁移", Mic, "学生", "答辩室", "POST /defense", 1, 5],
  [
    "能力认证",
    "签发能力凭证",
    Medal,
    "教师",
    "能力档案",
    "POST /credentials",
    1,
    5,
  ],

  [
    "入学认证",
    "绑定校园身份",
    Users,
    "学生",
    "身份验证",
    "POST /identity/bind",
    8,
    8,
  ],
  [
    "选修课程",
    "申请课程名额",
    BookOpen,
    "学生",
    "课程目录",
    "POST /courses/enroll",
    11,
    9,
  ],
  ["班级组建", "分配项目团队", Users, "教师", "分班管理", "PUT /teams", 11, 10],
  [
    "课表同步",
    "同步校历安排",
    Map,
    "学生",
    "个人课表",
    "POST /calendar/sync",
    12,
    11,
  ],
  [
    "资料上传",
    "安全存储课件",
    FileUp,
    "教师",
    "资源上传",
    "POST /assets",
    6,
    12,
  ],
  ["知识检索", "查询课程资料", Library, "学生", "检索台", "GET /search", 3, 13],
  ["实验环境", "申请计算资源", Cloud, "学生", "云实验室", "POST /labs", 10, 14],
  [
    "作品归档",
    "保留实验版本",
    FolderGit2,
    "学生",
    "归档记录",
    "PUT /assets/archive",
    6,
    12,
  ],
  [
    "学情分析",
    "查看班级表现",
    GitCompare,
    "教师",
    "教学看板",
    "GET /reports",
    9,
    15,
  ],
  [
    "预警干预",
    "触发学业预警",
    Lightbulb,
    "教师",
    "风险列表",
    "POST /alerts",
    9,
    15,
  ],
  [
    "消息触达",
    "发送干预通知",
    Send,
    "教师",
    "发送记录",
    "POST /notifications/send",
    7,
    7,
  ],
  [
    "学分回传",
    "写回教务成绩",
    GraduationCap,
    "教师",
    "成绩同步",
    "POST /credits",
    12,
    11,
  ],
];
export const serviceNames = [
    "学习协作服务",
    "实践评估服务",
    "公共服务",
    "智能体服务",
    "沙盘服务",
    "认证签发服务",
    "文件服务",
    "消息服务",
    "身份服务",
    "学情服务",
    "实验调度服务",
    "课程服务",
    "教务集成服务",
  ],
  codes = [
    "learning",
    "assessment",
    "common",
    "agent",
    "simulation",
    "credential",
    "asset",
    "message",
    "identity",
    "analytics",
    "compute",
    "course",
    "campus",
  ];
lanes.push(
  ["校园与课程", GraduationCap, "#4361c9"],
  ["资源与实验", Cloud, "#077b91"],
  ["教学运营", Users, "#a76223"],
);
actions[5][6] = 3;
actions[6][6] = actions[7][6] = 4;
actions[11][6] = 5;
["学生工作台", "教学管理端"].forEach((n, i) =>
  put("web" + i, n, "Vue 3 · " + (i ? "教师" : "学生"), Monitor, 1),
);
put("gw", "API 网关", "统一入口 · 路由转发", Waypoints, 1);
put("ing", "入口代理", "Ingress · HTTPS", Cloud, 3);
put("vue", "Vue 3", "前端框架", CodeXml, 3, 1);
put("java", "Java 21", "应用运行时", Box, 3, 1);
put("sql", "PostgreSQL", "持久化存储", HardDrive, 3, 1);
put("ng", "Nginx", "静态资源与代理", Network, 3, 1);
put("k8s", "Kubernetes", "容器编排", Container, 3, 1);
put("uiRepo", "学习门户", "learning-web", FolderGit2, 1, 2);
put("gatewayRepo", "网关工程", "api-gateway", FolderGit2, 1, 2);
put("front", "门户实例", "web · 2 副本", Container, 3);
put("proxy", "网关实例", "gateway · 2 副本", Container, 3);
for (let i = 0; i < codes.length; i++) {
  put("svc" + i, serviceNames[i], codes[i] + "-service", Box, 1);
  put("repo" + i, serviceNames[i], codes[i] + "-service", FolderGit2, 1, 2);
  put(
    "pod" + i,
    serviceNames[i].replace("服务", "") + "实例",
    codes[i] + " · " + (i === 2 ? 1 : 2) + " 副本",
    Container,
    3,
  );
  put(
    "db" + i,
    serviceNames[i].replace("服务", "库"),
    codes[i] + "_db",
    Database,
    2,
    1,
  );
  put(
    "store" + i,
    serviceNames[i].replace("服务", "数据卷"),
    codes[i] + "-pvc",
    HardDrive,
    3,
  );
}
[
  ["教学挑战", "challenge"],
  ["学习计划", "learning_plan"],
  ["研究证据", "evidence"],
  ["实验记录", "experiment_run"],
  ["学习成果", "work_submission"],
  ["能力档案", "credential"],
  ["数据字典", "sys_dict"],
  ["通知记录", "notification"],
  ["用户身份", "identity"],
  ["选课记录", "enrollment"],
  ["教学班级", "class_group"],
  ["教务同步", "sync_log"],
  ["资源索引", "asset"],
  ["知识切片", "knowledge"],
  ["实验实例", "lab_instance"],
  ["学习报告", "report"],
].forEach(([n, c], i) => {
  put("ent" + i, n, c, Layers, 2);
  put("tbl" + i, n + "表", c, Table2, 2, 1);
});
put("proof", "获取研究证据", "GET /evidence", CodeXml, 1, 1);
put("dict", "读取字典", "GET /dicts", CodeXml, 1, 1);
put("notify", "发送通知", "POST /notifications", Send, 1, 1);
function record(i, api, s, e, usage) {
  const ids = [
    "b" + i,
    "page" + i,
    "web" + (actions[i][3] === "教师" ? 1 : 0),
    "gw",
    api,
    "svc" + s,
    "ent" + e,
    "tbl" + e,
    "db" + s,
    "uiRepo",
    "gatewayRepo",
    "repo" + s,
    "ing",
    "front",
    "proxy",
    "pod" + s,
    "store" + s,
    "vue",
    "ng",
    "java",
    "sql",
    "k8s",
  ];
  const index = records.length;
  records.push({ i, api, s, e, usage, ids });
  ids.forEach((id) => nodes[id].rows.push(index));
}
actions.forEach(([name, desc, icon, actor, page, api, s, e], i) => {
  put("b" + i, name, desc, icon, 0);
  put("page" + i, page, actor + "端", Monitor, 4);
  put("api" + i, name, api, CodeXml, 1, 1);
  record(i, "api" + i, s, e, api.startsWith("GET") ? "读取" : "写入");
  if ([0, 1, 6].includes(i)) record(i, "dict", 2, 6, "读取");
  if ([0, 8, 9, 11].includes(i)) record(i, "notify", 7, 7, "写入");
  if (i === 8) {
    record(i, "api7", 4, 3, "读取");
    record(i, "proof", 0, 2, "引用");
  }
  if (i === 10) record(i, "api10", 1, 4, "读取");
});
export const flows = [
  ["领取挑战与制定计划", [0, 1, 2, 3]],
  ["人机协作与沙盘验证", [4, 5, 6, 7]],
  ["提交成果与能力认证", [8, 9, 10, 11]],
  ["入学与选课", [12, 13, 14, 15]],
  ["资源与实验", [16, 17, 18, 19]],
  ["干预与回传", [20, 21, 22, 23]],
];
export const byRows = (id, rows) =>
  nodes[id].rows.some((r) => rows.includes(r));
export const traceRows = (ids) => [
  ...new Set(ids.flatMap((id) => nodes[id].rows)),
];
export const byPrefix = (prefix, rows) =>
  Object.keys(nodes).filter((id) => id.startsWith(prefix) && byRows(id, rows));
export const lookup = (i) => actions[i][3];

export const envs = ["DEV", "SIT", "PROD"];
export const profile = (env) => {
  const k = envs.indexOf(env),
    zone = ["dev.academy.test", "sit.academy.test", "academy.example"][k];
  return {
    zone,
    cluster: ["lab-local", "east-integration", "east-prod-ha"][k],
    ns: "learning-" + env.toLowerCase(),
    gateway: "api." + zone,
    portal: "learn." + zone,
    admin: "faculty." + zone,
    k,
  };
};
export const versions = (s, env) => {
  const { k, ns } = profile(env);
  return {
    image:
      "v" +
      (2 + (s % 3)) +
      "." +
      (8 - k) +
      "." +
      ((s % 5) + 1) +
      (k === 0 ? "-dev" : k === 1 ? "-rc" : ""),
    replicas:
      k === 0 ? 1 : k === 1 ? 2 : [6, 8, 4, 10, 8, 3, 4, 6, 5, 4, 3, 6, 3][s],
    host: codes[s] + "-service." + ns + ".svc.cluster.local",
    route: "/api/" + codes[s] + "/**",
  };
};
export const types = {
  svc: ["微服务", "#3064d7", Box],
  mw: ["中间件", "#087f72", Database],
  sdk: ["二方件", "#8a40cf", Layers],
  ext: ["第三方", "#bc6019", Cloud],
};
export const deps = {
  redis: ["mw", "Redis", "缓存", "7.2", "7.2", "7.0"],
  mq: ["mw", "Kafka", "异步事件", "单节点", "3 brokers", "9 brokers"],
  oss: ["mw", "对象存储", "对象持久化", "MinIO", "S3 沙箱", "S3 多区"],
  es: ["mw", "OpenSearch", "全文检索", "单节点", "双节点", "六节点"],
  vector: ["mw", "Milvus", "向量召回", "Lite", "双节点", "集群版"],
  auth: ["sdk", "统一身份 SDK", "corp.auth", "3.4.0-dev", "3.3.2", "3.2.8"],
  audit: ["sdk", "审计 SDK", "corp.audit", "2.8.0", "2.7.1", "2.7.1"],
  sign: ["sdk", "电子签章 SDK", "corp.seal", "1.9.0", "1.8.5", "1.7.2"],
  trace: ["sdk", "链路追踪 SDK", "corp.trace", "5.3", "5.2", "5.0"],
  ai: ["ext", "大模型平台", "模型推理", "本地模拟", "沙箱", "生产专线"],
  sms: ["ext", "短信平台", "消息下发", "本地拦截", "白名单", "生产通道"],
  edu: ["ext", "高校教务系统", "教务交换", "模拟桩", "联调区", "正式接口"],
  sso: ["ext", "校园 SSO", "联合认证", "本地模拟", "联调区", "正式接口"],
  pdf: ["ext", "文档转换平台", "格式转换", "本地模拟", "沙箱", "生产通道"],
};
for (const [id, [type, name, desc]] of Object.entries(deps)) {
  put(id, name, desc, types[type][2], 1, 3);
  nodes[id].kind = type;
}
export const common = [2, 6, 7, 8, 12];
export const serviceIds = codes.map((_, i) => "svc" + i);
for (const [s, id] of serviceIds.entries()) {
  nodes[id].kind = "svc";
  put("dns" + s, serviceNames[s], "/api/" + codes[s], Route, 3, 2);
}
const base = records.map((r) => [...r.ids]);
export let edges = [];
export let currentEnv = "";
export function graphFor(env) {
  const k = profile(env).k;
  const graph = [
    ["svc0", "svc8", "HTTP"],
    ["svc0", "svc2", "gRPC"],
    ["svc0", "redis", "缓存"],
    ["svc1", "svc6", "HTTP"],
    ["svc1", "svc7", "事件"],
    ["svc1", "audit", "SDK"],
    ["svc3", "svc6", "HTTP"],
    ["svc3", "vector", "检索"],
    ["svc3", "ai", "HTTPS"],
    ["svc4", "svc2", "gRPC"],
    ["svc4", "mq", "发布"],
    ["svc5", "svc8", "HTTP"],
    ["svc5", "sign", "SDK"],
    ["svc5", "svc12", "HTTP"],
    ["svc9", "mq", "订阅"],
    ["svc9", "es", "检索"],
    ["svc9", "svc7", "事件"],
    ["svc10", "svc8", "HTTP"],
    ["svc10", "trace", "SDK"],
    ["svc10", "oss", "S3"],
    ["svc11", "svc12", "HTTP"],
    ["svc11", "svc2", "gRPC"],
    ["svc2", "redis", "缓存"],
    ["svc2", "trace", "SDK"],
    ["svc6", "oss", "S3"],
    ["svc6", "pdf", "HTTPS"],
    ["svc7", "mq", "订阅"],
    ["svc7", "sms", "HTTPS"],
    ["svc8", "auth", "SDK"],
    ["svc8", "sso", "OIDC"],
    ["svc12", "edu", "HTTPS"],
    ["svc12", "audit", "SDK"],
  ];
  if (k > 0)
    graph.push(
      ["svc3", "audit", "SDK"],
      ["svc7", "redis", "缓存"],
      ["svc1", "mq", "发布"],
    );
  if (k === 2)
    graph.push(
      ["svc1", "trace", "SDK"],
      ["svc12", "mq", "发布"],
      ["svc6", "audit", "SDK"],
      ["svc11", "redis", "缓存"],
    );
  if (!k) graph.push(["svc4", "redis", "缓存"]);
  return graph;
}
export function applyEnv(env) {
  currentEnv = env;
  const { k, cluster, ns, admin, portal, gateway } = profile(env);
  for (const n of Object.values(nodes)) n.rows = [];
  nodes.web0.sub = portal;
  nodes.web1.sub = admin;
  nodes.ing.sub = gateway;
  nodes.gw.sub = gateway;
  nodes.k8s.sub = cluster;
  nodes.front.sub = "web · " + [1, 2, 6][k] + " 副本";
  nodes.proxy.sub = "gateway · " + [1, 2, 8][k] + " 副本";
  for (const [s, id] of serviceIds.entries()) {
    const { image, replicas, route } = versions(s, env);
    nodes["pod" + s].sub = image + " · " + replicas + " 副本";
    nodes["store" + s].sub = ns + "/" + codes[s];
    nodes["dns" + s].sub = route;
  }
  for (const [id, [type, name, desc, ...configs]] of Object.entries(deps)) {
    nodes[id].sub = types[type][0] + " · " + configs[k];
  }
  edges = graphFor(env).map(([a, b, mode]) => ({ a, b, mode, rows: [] }));
  records.forEach((r, i) => {
    const ids = new Set([...base[i], "dns" + r.s]);
    function visit(id) {
      for (const edge of edges.filter((e) => e.a === id)) {
        if (!edge.rows.includes(i)) edge.rows.push(i);
        if (ids.has(edge.b)) continue;
        ids.add(edge.b);
        if (edge.b.startsWith("svc")) {
          for (const pre of ["repo", "pod", "db", "store"])
            ids.add(pre + edge.b.slice(3));
          visit(edge.b);
        }
      }
    }
    visit("svc" + r.s);
    r.ids = [...ids];
    for (const id of ids) nodes[id].rows.push(i);
  });
}
applyEnv("SIT");

// 依赖影响沿正、反方向分别追踪，禁止从使用方跳到它的其他依赖。
export function relatedServices(focus, scope) {
  const result = new Set();
  for (const id of focus) {
    if (nodes[id].kind) {
      for (const dir of ["a", "b"]) {
        const path = new Set([id]);
        for (const n of path) {
          if (serviceIds.includes(n)) result.add(n);
          for (const e of edges)
            if (e[dir] === n) path.add(dir === "a" ? e.b : e.a);
        }
      }
    } else
      for (const r of nodes[id].rows)
        for (const key of records[r].ids)
          if (serviceIds.includes(key)) result.add(key);
  }
  return focus.length ? result : new Set(serviceIds);
}
export function explain(root, end) {
  const queue = [[root]],
    seen = new Set();
  const paths = [];
  while (queue.length) {
    const path = queue.shift(),
      last = path.at(-1);
    if (last === end) {
      paths.push(path);
      continue;
    }
    for (const e of edges)
      if (e.a === last && !path.includes(e.b)) queue.push([...path, e.b]);
  }
  return paths;
}
