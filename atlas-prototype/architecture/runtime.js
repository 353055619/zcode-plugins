// Resolve the effective Docker configuration once per service and environment.
export function resolveRuntime(runtime, key, code, env) {
  const spec = runtime?.workloads?.[key];
  const fail = (msg) => {
    throw new Error(
      "deployment.json · runtime.workloads." + key + "." + env + " · " + msg,
    );
  };
  if (!spec) fail("缺少部署配置");
  const v = {
    ...runtime.defaults,
    ...runtime.environments?.[env],
    ...spec,
    ...spec.environments?.[env],
  };
  const {
    port,
    contextRoot,
    replicas,
    canarySupported,
    canary,
    cpu,
    memoryMiB,
    repository,
    tag,
    healthPath,
  } = v;
  const ready = v.ready ?? replicas;
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail("容器端口无效");
  for (const path of [contextRoot, healthPath, v.route ?? "/"])
    if (typeof path !== "string" || !/^\/[^\s?#]*$/.test(path))
      fail("路径应以 / 开头且不含空格或查询参数");
  if (
    !Number.isInteger(replicas) ||
    replicas < 0 ||
    !Number.isInteger(ready) ||
    ready < 0 ||
    ready > replicas
  )
    fail("就绪数应在 0 和部署实例数之间");
  if (typeof canarySupported !== "boolean") fail("canarySupported 应为布尔值");
  if (
    canary != null &&
    (!canarySupported ||
      typeof canary.tag !== "string" ||
      !canary.tag.trim() ||
      canary.tag === tag ||
      !Number.isInteger(canary.replicas) ||
      canary.replicas < 1 ||
      canary.replicas >= replicas ||
      !Number.isFinite(canary.percent) ||
      canary.percent <= 0 ||
      canary.percent >= 100)
  )
    fail("灰度需启用支持、使用不同版本并为稳定版保留实例和流量");
  if (
    !Number.isFinite(cpu) ||
    cpu <= 0 ||
    !Number.isInteger(memoryMiB) ||
    memoryMiB <= 0
  )
    fail("CPU 或内存上限无效");
  if (![repository, tag].every((s) => typeof s === "string" && s.trim()))
    fail("缺少镜像仓库或标签");
  return {
    code,
    port,
    contextRoot,
    replicas,
    ready,
    canarySupported,
    canary,
    cpu,
    memoryMiB,
    image: tag,
    repository: repository.replace("{service}", code),
    route: v.route ?? "/api/" + code + "/**",
    health: contextRoot.replace(/\/$/, "") + healthPath,
    rollout: canary
      ? "灰度中 · " + canary.percent + "%"
      : canarySupported
        ? "支持 · 未启用"
        : "不支持",
  };
}
