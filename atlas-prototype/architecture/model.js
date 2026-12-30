import { deploymentConfig } from "./config.js";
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
    ["应用架构", "接口调用", "开发者视图", "服务依赖", "页面挂载"],
  ],
  ["数据", Database, "#008475", ["数据实体", "数据表"]],
  ["技术", Server, "#ba5916", ["部署拓扑", "技术组件", "接口清单"]],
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
export const { serviceNames, zones, units, layers, web, access } =
  deploymentConfig;
export const codes = serviceNames.map((n) => n.toLowerCase().replace(" ", "-"));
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
put("ing", access.ing, "用户入口", Monitor, 3);
put("albF", access.albF, "静态资源", Network, 3);
put("albB", access.albB, "按 APP ID 分发", Network, 3);
export const unitFor = (s) => units.findIndex((u) => u.services.includes(s));
units.forEach((u, i) => put("unit" + i, u.id + " Gateway", u.id, Waypoints, 3));
export const mainHost = "developer.huawei.com";
put("siteRoot", "开发者门户", mainHost, Cloud, 1, 4);
put("siteTalent", "Talent 人才站", mainHost + "/cn/talent", Cloud, 1, 4);
put("sitePartner", "合作方门户", "partner.example", Cloud, 1, 4);
put("owner0", "Talent 前端", "本团队 · talent-web", CodeXml, 1, 4);
put("owner1", "实验平台前端", "实验团队 · lab-web", CodeXml, 1, 4);
put("owner2", "课程中心前端", "课程团队 · course-web", CodeXml, 1, 4);
lanes.forEach(([name, icon], i) =>
  put("domain" + i, name, "业务域", icon, 1, 4),
);
const slugs =
  "publish challenge diagnose plan notes workspace sandbox compare submit review defense credentials login courses classes schedule upload search labs archive analytics alerts notifications credits".split(
    " ",
  );
export const mounts = actions.map((_, i) => {
  const owner = [6, 18].includes(i)
    ? "owner1"
    : [13, 15].includes(i)
      ? "owner2"
      : "owner0";
  const sites =
    i === 11
      ? ["siteRoot", "siteTalent"]
      : i === 1
        ? ["siteRoot"]
        : i === 8
          ? ["sitePartner"]
          : ["siteTalent"];
  return {
    page: "page" + i,
    domain: "domain" + Math.floor(i / 4),
    owner,
    sites,
    paths: sites.map((id) => nodes[id].sub + "/" + slugs[i]),
  };
});
put("vue", "Vue 3", "前端框架", CodeXml, 3, 1);
put("java", "Java", "版本见开发者视图", Box, 3, 1);
put("sql", "PostgreSQL", "持久化存储", HardDrive, 3, 1);
put("ng", "Nginx", "静态资源与代理", Network, 3, 1);
put("k8s", "Kubernetes", "容器编排", Container, 3, 1);
export const { modules, repos } = deploymentConfig;
for (const repo of repos.values())
  put(
    repo.id,
    repo.name,
    repo.branch + " · " + repo.members.length + " 个模块",
    FolderGit2,
    1,
    2,
  );
export function stackFields({ language, runtime, framework, build }) {
  return [language, runtime, framework, build];
}
for (const m of modules.values()) {
  const [language, runtime, framework, build] = stackFields(m.profile);
  m.components = stackFields(m.profile).map((value, i) => {
    const id = "component:" + i + ":" + value;
    if (!nodes[id]) {
      put(
        id,
        value,
        ["开发语言", "运行时", "框架", "构建工具"][i],
        CodeXml,
        1,
        2,
      );
      nodes[id].targets = [];
    }
    nodes[id].targets.push(m.id);
    return id;
  });
  put(
    "stack:" + m.id,
    language + " · " + runtime,
    framework + " · " + build,
    CodeXml,
    1,
    2,
  );
}
for (const n of web) put(n.id, n.name, zones[n.zone], FolderGit2, 3);
put("proxy", access.proxy, "gateway · 2 副本", Container, 3);
for (let i = 0; i < codes.length; i++) {
  put("svc" + i, serviceNames[i], codes[i] + "-service", Box, 1);
  put(
    "pod" + i,
    serviceNames[i],
    codes[i] + " · " + (i === 2 ? 1 : 2) + " 副本",
    Container,
    3,
  );
  put(
    "db" + i,
    codes[i].replace("-", "_") + "_db",
    codes[i] + "_db",
    Database,
    2,
    1,
  );
  put("store" + i, codes[i] + "-pvc", codes[i] + "-pvc", HardDrive, 3);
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
put(
  "setDict",
  units[unitFor(13)].id + " Settings",
  "GET /" + units[unitFor(13)].id.toLowerCase() + "/config",
  CodeXml,
  1,
  1,
);
put(
  "labDict",
  units[unitFor(14)].id + " Settings",
  "GET /" + units[unitFor(14)].id.toLowerCase() + "/config",
  CodeXml,
  1,
  1,
);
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
  put("page" + i, page, actor + "端", Monitor, 1, 4);
  put("api" + i, name, api, CodeXml, 1, 1);
  record(i, "api" + i, s, e, api.startsWith("GET") ? "读取" : "写入");
  if ([0, 1, 3].includes(i)) record(i, "setDict", 13, 6, "读取");
  if ([5, 6, 18].includes(i)) record(i, "labDict", 14, 6, "读取");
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
  ...new Set(
    ids.flatMap((id) => {
      if (!id.startsWith("stack:")) return nodes[id].rows;
      const { stack } = modules.get(id.slice(6));
      return [...modules.values()]
        .filter((m) => m.stack === stack)
        .flatMap((m) => nodes["stack:" + m.id].rows);
    }),
  ),
];
export const byPrefix = (prefix, rows) => {
  const selected = new Set(rows);
  return Object.keys(nodes).filter(
    (id) =>
      id.startsWith(prefix) && nodes[id].rows.some((r) => selected.has(r)),
  );
};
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
export function workload(id, env) {
  const v = deploymentConfig.workloads[id.replace(/^pod/, "svc")][env];
  const { ns, cluster } = profile(env);
  return {
    ...v,
    ns,
    cluster,
    host: v.code + "-service." + ns + ".svc.cluster.local",
  };
}
export const versions = (s, env) => workload("svc" + s, env);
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
export const common = [2, 6, 7, 8, 12, 13, 14];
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
    ["svc0", "svc13", "gRPC"],
    ["svc13", "redis", "缓存"],
    ["svc14", "audit", "SDK"],
    ["svc3", "svc14", "HTTP"],
    ["svc0", "redis", "缓存"],
    ["svc1", "svc6", "HTTP"],
    ["svc1", "svc7", "事件"],
    ["svc1", "audit", "SDK"],
    ["svc3", "svc6", "HTTP"],
    ["svc3", "vector", "检索"],
    ["svc3", "ai", "HTTPS"],
    ["svc4", "svc14", "gRPC"],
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
// Documentation-only addresses. No credential is retrieved from a real system.
export function database(s, env) {
  const k = envs.indexOf(env),
    name = nodes["db" + s].name;
  const host = ["192.0.2.", "198.51.100.", "203.0.113."][k] + (20 + s);
  const address = host + ":5432",
    user = codes[s].replace("-", "_") + "_" + env.toLowerCase();
  return {
    name,
    address,
    host,
    port: 5432,
    user,
    engine: "PostgreSQL 16",
    url: "jdbc:postgresql://" + address + "/" + name,
    password: "DEMO_ONLY_" + env + "_" + (s + 1),
  };
}
export function applyEnv(env) {
  currentEnv = env;
  const { k, cluster, ns, admin, portal, gateway } = profile(env);
  for (const n of Object.values(nodes)) n.rows = [];
  nodes.web0.sub = portal;
  nodes.web1.sub = admin;
  nodes.ing.sub = "HTTPS";
  nodes.gw.sub = gateway;
  nodes.k8s.sub = cluster;
  for (const n of web) nodes[n.id].sub = zones[n.zone] + " · " + env;
  units.forEach((u, i) => (nodes["unit" + i].sub = u.id + " · " + env));
  nodes.proxy.sub = gateway;
  for (const [s, id] of serviceIds.entries()) {
    const { image, replicas, route } = versions(s, env);
    nodes["db" + s].sub = database(s, env).address;
    nodes["pod" + s].sub = image + " · " + replicas + " 副本";
    nodes["store" + s].sub = ns + "/" + codes[s];
    nodes["dns" + s].sub = route;
  }
  for (const [id, [type, name, desc, ...configs]] of Object.entries(deps)) {
    nodes[id].sub = types[type][0] + " · " + configs[k];
  }
  edges = graphFor(env).map(([a, b, mode]) => ({ a, b, mode, rows: [] }));
  records.forEach((r, i) => {
    const m = mounts[r.i];
    const ids = new Set([
      ...base[i],
      "dns" + r.s,
      "frontIn",
      "albF",
      "albB",
      "unit" + unitFor(r.s),
      m.domain,
      m.owner,
      ...m.sites,
    ]);
    function visit(id) {
      for (const edge of edges.filter((e) => e.a === id)) {
        if (!edge.rows.includes(i)) edge.rows.push(i);
        if (ids.has(edge.b)) continue;
        ids.add(edge.b);
        if (edge.b.startsWith("svc")) {
          for (const pre of ["pod", "db", "store"])
            ids.add(pre + edge.b.slice(3));
          visit(edge.b);
        }
      }
    }
    visit("svc" + r.s);
    for (const target of [r.ids[2], "svc" + r.s, "unit" + unitFor(r.s)]) {
      ids.add(modules.get(target).repo);
      ids.add("stack:" + target);
      for (const component of modules.get(target).components)
        ids.add(component);
    }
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
      for (const r of traceRows([id]))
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
