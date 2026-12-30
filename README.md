# Godw ZCode 插件市场

本仓库维护跨项目复用的自定义插件，以及业务能力版图的交互原型和一个配套的实验系统。官方插件在 ZCode 中按需安装。此处不收录用户数据或凭据。

## 目录结构

- `plugins/<name>/`：可直接安装的插件产物，含清单、构建结果和说明。
- `ui-plugins/<name>/`：插件源码。修改后在仓库根目录运行 `pnpm build`，产物同步到 `plugins/<name>/`。
- `scripts/`：`validate.py` 检查插件能否安装，`build_dist.py` 检查并打包到 `out/`。
- `atlas-prototype/`：业务能力版图的交互原型，作为设计对照，不参与插件构建。其中的 4A 架构看板可以从 Excalidraw 图稿同步「架构图」视图，见 [atlas-prototype/architecture/README.md](atlas-prototype/architecture/README.md)。
- `.agents/skills/diagram-to-atlas/`：把 Excalidraw 架构图转换成上述看板数据的 Skill，ZCode 在本仓库里自动发现。
- `atlas-lab/`：独立运行的实验系统「第二课堂之外 · 未来学习工坊」（Spring Boot 微服务加两个前端），有自己的构建和启动方式，见 [atlas-lab/README.md](atlas-lab/README.md)。

已收录：业务能力版图工作台（business-atlas）——功能版图、用户旅程，以及模块、微服务、接口之间的双向反查，详见 [plugins/business-atlas/README.md](plugins/business-atlas/README.md)。

## 开发与发布

1. 每个插件使用独立目录 `plugins/<name>/`，在 `.zcode-plugin/plugin.json` 声明名称与版本。只添加需要的组件。
2. 在根目录 `marketplace.json` 的 `plugins` 中登记插件，`source` 填写 `./plugins/<name>`。每次发布同步更新两处版本号。
3. 使用本地目录验证插件（仓库根目录 `pnpm install && pnpm build && pnpm verify`），在独立测试任务中检查输入输出和所需权限。使用临时开发市场时，与 Git 发布市场区分名称。
4. 复核 Git 变更并推送到指定远程仓库。首次在 ZCode 插件市场添加该 Git 地址，后续刷新来源，安装新插件或更新已安装版本。
5. 新建任务验证发布版本。现有任务需要立即使用新版本时，可在确认不会干扰在途工作后使用 `/reload`。

[ZCode 官方插件开发与发布指南](https://zcode.z.ai/en/docs/plugin)
