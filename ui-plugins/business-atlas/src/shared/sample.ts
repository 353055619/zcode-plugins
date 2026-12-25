import { localDay, today } from "./dates.ts";
import {
  blankState,
  createCapability,
  createEndpoint,
  createJourney,
  createModule,
  createPage,
  createRole,
  createService,
  createStep,
} from "./model.ts";
import type {
  AtlasState,
  Connection,
  DayCount,
  Endpoint,
  HttpMethod,
  Id,
  Module,
  Step,
} from "./types.ts";

export const SAMPLE_NAME = "高校人才";

/**
 * 内置示例「高校人才」，内容与 atlas-prototype 一致，但全部改用稳定 ID。
 * 请求量按安装当天倒推 7 天生成，并标记为示例值。
 */
/** 示例页面的路由，按官网功能入口的习惯写。 */
const PAGE_ROUTES: Record<string, string> = {
  课程列表: "/courses",
  课程编辑: "/courses/{id}/edit",
  课程预览: "/courses/{id}/preview",
  发布设置: "/courses/publish/settings",
  发布结果: "/courses/publish/result",
  资源列表: "/assets",
  资源详情: "/assets/{id}",
  待办列表: "/reviews",
  审核详情: "/reviews/{id}",
  教学日历: "/schedules/calendar",
  排课表: "/schedules",
  班级列表: "/classes",
  成员管理: "/classes/{id}/members",
  消息列表: "/messages",
  消息详情: "/messages/{id}",
  发送记录: "/messages/sent",
  账号列表: "/users",
  个人资料: "/users/me",
  角色列表: "/roles",
  权限配置: "/permissions",
  课程广场: "/plaza",
  课程详情: "/plaza/{id}",
  选课确认: "/enrollments/confirm",
  我的课程: "/enrollments",
  学习进度: "/progress",
  学习详情: "/progress/{id}",
};

export function sampleState(anchor = today()): AtlasState {
  // 请求量从 anchor 这一天往前数 7 天；测试里传入固定日期，结果不随真实时间变化
  const [year, month, day] = anchor.split("-").map(Number);
  const now = new Date(year, month - 1, day);
  const state = blankState(SAMPLE_NAME, "面向高校教师和学生的教学管理平台（示例数据）。");
  const page = (name: string) => createPage({ name, route: PAGE_ROUTES[name] ?? "" });

  type Spec = [name: string, caps: string[], icon: string, desc: string, pages: string[], rules?: string[], roles?: string[]];
  const domain = (id: Id, name: string, icon: string, desc: string, specs: Spec[]): Module[] => {
    const parent = createModule({ id, name, icon, description: desc, parentId: null });
    const children = specs.map(([name, caps, icon, desc, pages, rules, roles], i) => {
      const capabilityIds = caps.map((cap, k) => {
        const capability = createCapability({
          name: cap,
          rules: k === 0 ? rules ?? [] : [],
          roles: k === 0 ? roles ?? [] : [],
        });
        state.capabilities.push(capability);
        return capability.id;
      });
      const pageIds = pages.map((label) => {
        const existing = state.pages.find((p) => p.name === label);
        if (existing) return existing.id;
        const created = page(label);
        state.pages.push(created);
        return created.id;
      });
      return createModule({
        id: `${id}_${i + 1}`,
        name,
        icon,
        parentId: id,
        capabilityIds,
        pageIds,
        description: desc,
      });
    });
    return [parent, ...children];
  };

  state.modules = [
    ...domain("dom_teaching", "教学管理", "book", "课程从编辑到发布的教学管理。", [
      ["课程编辑器", ["维护教学内容"], "book-plus", "编辑课程名称、简介、大纲及授课信息。", ["课程列表", "课程编辑", "课程预览"]],
      ["发布中心", ["提交开课申请"], "send", "选择授课范围，校验必填项并发起审核。", ["发布设置", "发布结果"]],
      ["资源库", ["管理教学资料"], "folder", "上传课件，为课程关联已有资料。", ["资源列表", "资源详情"]],
    ]),
    ...domain("dom_academic", "教务管理", "calendar", "审核、排课与班级等教务管理。", [
      ["审核工作台", ["审核开课资格"], "clipboard-check", "核对开课条件，通过申请或退回教师补充材料。", ["待办列表", "审核详情"], ["资料齐全时通过，否则退回教师补充材料"], ["教务管理员"]],
      ["排课管理", ["安排课时"], "calendar-range", "为班级分配授课时间和教室，检查冲突。", ["教学日历", "排课表"]],
      ["班级管理", ["维护班级"], "users", "维护班级名单，确定通知和授课范围。", ["班级列表", "成员管理"]],
    ]),
    ...domain("dom_common", "公共服务", "bell", "消息、账号与权限等公共服务。", [
      ["消息中心", ["发送业务通知", "查询送达状态"], "bell", "接收业务事件，向指定人员发送通知，记录送达状态。", ["消息列表", "消息详情", "发送记录"]],
      ["账号管理", ["管理账号"], "user", "确认申请人身份，创建和维护平台账号。", ["账号列表", "个人资料"]],
      ["权限管理", ["分配权限"], "shield-check", "分配角色并控制课程资源的访问范围。", ["角色列表", "权限配置"]],
    ]),
    ...domain("dom_learning", "学习服务", "graduation", "学生选课与学习服务。", [
      ["课程广场", ["发现课程"], "library", "按专业和学期筛选课程，查看开课详情。", ["课程广场", "课程详情"]],
      ["选课中心", ["确认选课"], "square-check", "校验选课条件，提交并确认选课结果。", ["选课确认", "我的课程"], ["需满足课程选课条件才能提交"], ["学生"]],
      ["学习记录", ["跟踪进度"], "history", "记录课程进度和学习结果。", ["学习进度", "学习详情"]],
    ]),
  ];

  const M = {
    editor: "dom_teaching_1",
    publish: "dom_teaching_2",
    assets: "dom_teaching_3",
    review: "dom_academic_1",
    schedule: "dom_academic_2",
    classes: "dom_academic_3",
    messages: "dom_common_1",
    accounts: "dom_common_2",
    permissions: "dom_common_3",
    plaza: "dom_learning_1",
    enroll: "dom_learning_2",
    learning: "dom_learning_3",
  };

  type JourneySpec = {
    id: Id;
    name: string;
    goal: string;
    roles: [string, string][];
    phases: string[];
    steps: [moduleId: Id | null, role: number, phase: number, title: string, action: string][];
    connections?: [from: number, to: number, kind: Connection["kind"], label: string][];
  };
  const journey = (spec: JourneySpec) => {
    const roles = spec.roles.map(([name, icon], i) => createRole({ id: `${spec.id}_role${i + 1}`, name, icon }));
    const phases = spec.phases.map((name, i) => ({ id: `${spec.id}_phase${i + 1}`, name }));
    const steps: Step[] = spec.steps.map(([moduleId, role, phase, title, action], i) =>
      createStep({
        id: `${spec.id}_step${i + 1}`,
        moduleId,
        roleId: roles[role].id,
        phaseId: phases[phase].id,
        title,
        action,
        kind: moduleId ? "system" : "offline",
        optional: !moduleId,
      }),
    );
    const connections: Connection[] = (spec.connections ?? []).map(([from, to, kind, label], i) => ({
      id: `${spec.id}_conn${i + 1}`,
      from: steps[from].id,
      to: steps[to].id,
      kind,
      label,
    }));
    state.journeys.push(createJourney({ id: spec.id, name: spec.name, goal: spec.goal, roles, phases, steps, connections }));
  };

  journey({
    id: "j_course_to_enroll",
    name: "从教师开课到学生选课",
    goal: "教师完成一门课程的创建、送审和发布，学生看到课程并完成选课。",
    roles: [["教师", "teacher"], ["教务管理员", "admin"], ["学生", "student"]],
    phases: ["准备课程", "提交申请", "教务审核", "发布课程", "学生选课"],
    steps: [
      [M.editor, 0, 0, "创建课程", "教师填写课程资料，保存草稿。"],
      [M.publish, 0, 1, "提交审核", "确认可见范围，提交开课申请。"],
      [null, 0, 2, "线下催办", "等待时间过长时，教师需线下联系教务。此步骤可选，缺少线上催办入口。"],
      [M.messages, 1, 1, "收到待办", "管理员收到新的开课审核任务。"],
      [M.review, 1, 2, "审核课程", "审核通过后发布课程，若资料不全则退回教师修改。"],
      [M.messages, 0, 3, "收到审核结果", "教师收到审核通过通知，确认课程已发布。"],
      [M.plaza, 2, 3, "浏览课程", "学生在课程广场查找已开放的课程。"],
      [M.enroll, 2, 4, "确认选课", "确认选课成功，课程出现在学生的课表中。"],
    ],
    connections: [
      [1, 2, "optional", ""],
      [2, 3, "optional", ""],
      [4, 0, "return", "退回修改"],
      [4, 5, "pass", "通过"],
    ],
  });

  journey({
    id: "j_enroll_to_learn",
    name: "从学生选课到开始学习",
    goal: "学生选课后获得课程访问权限，开始学习并留下记录。",
    roles: [["学生", "student"], ["授课教师", "teacher"], ["平台", "system"]],
    phases: ["选择课程", "确认报名", "开通权限", "开始学习", "查看进度"],
    steps: [
      [M.plaza, 0, 0, "查找课程", "学生查看课程介绍和选课条件。"],
      [M.enroll, 0, 1, "提交选课", "确认加入课程。"],
      [M.permissions, 2, 1, "开通访问权限", "系统授予学生访问课程的权限。"],
      [M.messages, 2, 2, "发送入课通知", "通知学生可以开始学习。"],
      [M.assets, 0, 3, "查看课件", "学生打开教师发布的学习资料。"],
      [M.learning, 0, 4, "记录学习进度", "学生查看已完成的学习内容。"],
      [M.learning, 1, 4, "查看班级进度", "教师查看班级学习情况。"],
    ],
  });

  journey({
    id: "j_schedule_to_notify",
    name: "从班级排课到通知学生",
    goal: "教务完成排课，经教师确认后通知到学生。",
    roles: [["教务管理员", "admin"], ["教师", "teacher"], ["学生", "student"]],
    phases: ["确认班级", "安排课时", "通知教师", "确认安排", "通知学生"],
    steps: [
      [M.classes, 0, 0, "核对名单", "教务确认授课班级与学生名单。"],
      [M.schedule, 0, 1, "安排课时", "教务指定上课时间和地点。"],
      [M.messages, 1, 2, "收到排课通知", "教师收到课表确认请求。"],
      [M.schedule, 1, 3, "确认课表", "教师确认时间和教室。"],
      [M.messages, 2, 4, "收到上课提醒", "学生收到上课时间和地点。"],
    ],
  });

  type Api = [method: HttpMethod, path: string, base: number, modules: Id[]];
  type ServiceSpec = [id: Id, name: string, code: string, apis: Api[]];
  const services: ServiceSpec[] = [
    ["svc_course", "课程服务", "course-service", [
      ["GET", "/courses/{id}", 14382, [M.editor, M.publish, M.plaza]],
      ["PUT", "/courses/{id}", 982, [M.editor]],
      ["POST", "/courses/publish", 318, [M.publish]],
      ["GET", "/courses", 29508, [M.plaza]],
    ]],
    ["svc_asset", "教学资源服务", "asset-service", [
      ["POST", "/assets", 807, [M.editor, M.assets]],
      ["GET", "/assets/{id}", 12560, [M.assets]],
    ]],
    ["svc_approval", "审批服务", "approval-service", [
      ["POST", "/reviews", 318, [M.publish]],
      ["GET", "/reviews", 870, [M.review]],
      ["PATCH", "/reviews/{id}", 309, [M.review]],
    ]],
    ["svc_academic", "教务服务", "academic-service", [
      ["GET", "/classes", 6250, [M.schedule, M.classes]],
      ["POST", "/schedules", 578, [M.schedule]],
      ["GET", "/classes/{id}/members", 391, [M.classes]],
    ]],
    ["svc_message", "消息服务", "message-service", [
      ["POST", "/messages/send", 12560, [M.review, M.messages, M.enroll]],
      ["GET", "/messages", 26849, [M.messages]],
      ["GET", "/messages/{id}/status", 4230, [M.messages, M.review]],
    ]],
    ["svc_identity", "用户服务", "identity-service", [
      ["GET", "/users/{id}", 9462, [M.messages, M.accounts, M.permissions]],
      ["POST", "/users", 526, [M.accounts]],
      ["PATCH", "/users/{id}/roles", 378, [M.permissions]],
    ]],
    ["svc_learning", "学习服务", "learning-service", [
      ["POST", "/enrollments", 6740, [M.enroll]],
      ["GET", "/progress", 18945, [M.learning]],
      ["PUT", "/progress", 8924, [M.learning]],
    ]],
  ];
  services.forEach(([id, name, code, apis], i) => {
    const moduleIds = [...new Set(apis.flatMap((api) => api[3]))];
    state.services.push(createService({ id, name, code, moduleIds }));
    apis.forEach(([method, path, base, refs], k) => {
      const endpoint: Endpoint = createEndpoint({
        id: `ep_${id.slice(4)}_${k + 1}`,
        serviceId: id,
        method,
        path,
        moduleIds: refs,
      });
      state.endpoints.push(endpoint);
      const days: Record<string, DayCount> = {};
      for (let d = 0; d < 7; d++) {
        days[localDay(-d, now)] = {
          count: Math.round(base * (d ? 0.81 + ((i + k + d * 5) % 9) * 0.04 : 1)),
          sample: true,
        };
      }
      state.traffic[endpoint.id] = days;
    });
  });

  return state;
}
