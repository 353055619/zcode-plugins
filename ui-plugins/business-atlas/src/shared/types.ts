/**
 * 业务能力版图的数据模型。
 * 所有对象都用稳定 ID 关联；名称、数组顺序和画布坐标都不是标识。
 */

export type Id = string;

export const SYSTEM_KIND = "business-atlas";
export const SCHEMA_VERSION = 1;

export const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export const STEP_KINDS = ["system", "offline", "gap"] as const;
/** system：有模块支撑；offline：线下完成；gap：应当有系统支撑但目前没有。 */
export type StepKind = (typeof STEP_KINDS)[number];

export const CONNECTION_KINDS = ["pass", "return", "optional"] as const;
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];

/** 相关文档或链接。url 可以是 http(s) 地址，也可以是内部文档路径。 */
export interface DocLink {
  id: Id;
  title: string;
  url: string;
}

/** 业务能力：系统能做什么。可被多个模块复用。 */
export interface Capability {
  id: Id;
  name: string;
  description: string;
  roles: string[];
  rules: string[];
  docs: DocLink[];
}

/** 页面或操作路径。可被多个模块引用。 */
export interface Page {
  id: Id;
  name: string;
  /** 路由，或弹窗等操作路径（如「列表 → 编辑 → 提交」）。 */
  route: string;
  note: string;
}

/** 功能模块：在哪里实现。顶层模块即业务领域，逐层向下拆分。 */
export interface Module {
  id: Id;
  name: string;
  parentId: Id | null;
  capabilityIds: Id[];
  description: string;
  pageIds: Id[];
  docs: DocLink[];
  /** 图标键，见 ui/icons。 */
  icon: string;
  collapsed: boolean;
}

export interface Role {
  id: Id;
  name: string;
  /** 图标键：user / student / teacher / admin / system / external。 */
  icon: string;
}

export interface Phase {
  id: Id;
  name: string;
}

export interface Step {
  id: Id;
  moduleId: Id | null;
  roleId: Id | null;
  phaseId: Id | null;
  /** 步骤名，如「收到待办」。 */
  title: string;
  /** 用户动作。 */
  action: string;
  /** 条件、说明。 */
  note: string;
  kind: StepKind;
  /** 可选路径：不占用主线，前后连线用虚线。 */
  optional: boolean;
}

export interface Connection {
  id: Id;
  from: Id;
  to: Id;
  kind: ConnectionKind;
  /** 连线标注，如「退回修改」「通过」。 */
  label: string;
}

export interface Journey {
  id: Id;
  name: string;
  goal: string;
  roles: Role[];
  phases: Phase[];
  steps: Step[];
  connections: Connection[];
}

/** 微服务。moduleIds 是关联到的模块。 */
export interface Service {
  id: Id;
  name: string;
  /** 唯一标识，如 message-service。 */
  code: string;
  /** 可选仓库地址。 */
  repo: string;
  moduleIds: Id[];
}

/** 接口。moduleIds 是勾选了「本模块实际使用」的模块。 */
export interface Endpoint {
  id: Id;
  serviceId: Id;
  method: HttpMethod;
  path: string;
  description: string;
  /** 可选文档地址或路径。 */
  doc: string;
  moduleIds: Id[];
}

export interface DayCount {
  count: number;
  /** true 表示示例值，不是手工记录。 */
  sample?: boolean;
}

/** endpointId → 本地日期(YYYY-MM-DD) → 请求次数。 */
export type Traffic = Record<Id, Record<string, DayCount>>;

export interface SystemInfo {
  kind: typeof SYSTEM_KIND;
  schemaVersion: number;
  id: Id;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  /** 每次写入加一，用于防止并发覆盖。 */
  revision: number;
}

export interface AtlasState {
  system: SystemInfo;
  capabilities: Capability[];
  modules: Module[];
  pages: Page[];
  journeys: Journey[];
  services: Service[];
  endpoints: Endpoint[];
  traffic: Traffic;
}

export type CollectionKey = Exclude<keyof AtlasState, "system" | "traffic">;

/** 每个数据文件的外壳。 */
export interface DocumentFile<T> {
  kind: string;
  schemaVersion: number;
  items: T[];
}

export interface Issue {
  path: string;
  message: string;
}

/** 工具返回的结构：成功带 data，失败带 error。 */
export interface ToolError {
  code: string;
  message: string;
  /** 恢复建议或附带信息。 */
  detail?: Record<string, unknown>;
}
