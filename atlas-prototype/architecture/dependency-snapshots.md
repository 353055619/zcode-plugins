# 服务依赖快照（独立命令行）

在 atlas-prototype 根目录运行：

```sh
node architecture/dependency-snapshots.mjs capture DEV > dev-before.json
# 在后续架构配置发生变化时，再保存一次同一环境：
node architecture/dependency-snapshots.mjs capture DEV > dev-after.json
node architecture/dependency-snapshots.mjs compare dev-before.json dev-after.json
node --test architecture/dependency-snapshots.test.mjs
```

捕获复用原型的 graphFor 与部署配置中的稳定服务键，不修改 UI，也不调用真实系统。边的标识由调用方、带类型的依赖项和关系类型组成；例如 service:assess → mw:mq / 发布。关系类型变化视作旧边删除、新边添加。报告包含源文件路径及 SHA-256，用于追溯具体配置内容；并不代表已提交的 Git 版本。比较不同环境会被明确标为 cross-environment，不能视为版本发布。同一环境的差异也只表示所提供快照之间的配置变化；不是经过运行时验证的调用路径或实际故障影响。

这与 compare-snapshots.mjs（部署与接口清单文件差异）互补。当前未接入 UI、持久化版本历史或真实监控。
