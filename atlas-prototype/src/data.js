import {
  GraduationCap,
  BookOpen,
  ClipboardPenLine,
  ShieldCheck,
  Trophy,
  Landmark,
  Users,
  SquarePlus,
  Send,
  SquarePlay,
  Star,
  CircleCheck,
  Box,
} from "lucide-react";
export const icons = [
  GraduationCap,
  BookOpen,
  ClipboardPenLine,
  ShieldCheck,
  Trophy,
  Landmark,
  SquarePlus,
  Send,
  SquarePlay,
  Star,
  Users,
  CircleCheck,
  Box,
];
export const initial = {};
export function item(
  id,
  parent,
  name,
  icon = 12,
  desc = "",
  pages = [],
  docs = [],
) {
  return { id, parent, name, icon, desc, pages, docs };
}
function add(...args) {
  const n = item(...args);
  initial[n.id] = n;
}
add("root", null, "高校人才", 0, "面向高校教师和学生的教学、考试与认证平台。");
const groups = [
  ["课程管理", "课程创建", "课程发布", "课程学习", "课程评价"],
  ["考试管理", "试卷管理", "考试安排", "在线考试", "成绩管理"],
  ["认证管理", "认证申请", "资质审核", "证书管理"],
  ["大赛管理", "赛事创建", "报名管理", "作品评审"],
  ["院校管理", "院校信息", "专业管理", "班级管理", "学生管理"],
];
groups.forEach(([name, ...list], i) => {
  const key = ["course", "exam", "cert", "contest", "school"][i];
  add(key, "root", name, i + 1, "管理" + list.join("、") + "等业务。");
  list.forEach((label, j) => {
    const slug = [
      ["create", "publish", "study", "review"],
      ["papers", "schedule", "online", "scores"],
      ["apply", "review", "records"],
      ["create", "signup", "review"],
      ["profile", "majors", "classes", "students"],
    ][i][j];
    add(
      key + "/" + slug,
      key,
      label,
      i === 0 ? 6 + j : 12,
      "从「" + name + "」进入" + label + "，查看和维护相关信息。",
      [[label, "/" + key + "/" + slug]],
    );
  });
});
const pub = "course/publish";
Object.assign(initial[pub], {
  desc: "将创建好的课程对外发布，完成可见范围设置与审核提交。",
  pages: [
    ["课程列表", "/course/list"],
    ["课程编辑", "/course/edit"],
    ["发布结果", "/course/publish/result"],
  ],
  docs: [
    [
      "课程发布接口文档",
      "POST /course/publish\n\n提交课程编号、授课教师和可见范围。服务校验教师权限及课程状态，返回审核单号。",
    ],
    [
      "课程发布功能说明",
      "教师从课程列表进入编辑页，设置可见范围后提交审核。审核通过后，授权范围内的学生可以选课。",
    ],
  ],
});
add("visibility", pub, "设置可见范围", 10, "选择允许访问课程的院校与班级。", [
  ["课程编辑", "/course/edit"],
]);
add(
  "submit",
  pub,
  "提交审核",
  11,
  "教师确认课程信息后，提交给课程管理员审核。",
  [
    ["课程编辑", "/course/edit"],
    ["发布结果", "/course/publish/result"],
  ],
);
export function chain(n) {
  if (!n.id.includes("/") && !["submit", "visibility"].includes(n.id))
    return [];
  const [group, action] = n.id.includes("/")
    ? n.id.split("/")
    : ["course", n.id];
  const title = (s) => s[0].toUpperCase() + s.slice(1);
  return [
    [
      "前端组件",
      title(group) + (action === "publish" ? "Edit" : title(action)) + ".vue",
    ],
    ["接口", "POST /" + group + "/" + action],
    ["微服务", group + "-service"],
    ["数据表", group + "_" + action + "_record"],
  ];
}
