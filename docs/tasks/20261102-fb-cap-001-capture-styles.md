# FB-CAP-001：截图保留宿主样式，失败时保护已有草稿

- 项目：`personal-feedback`；状态：已验收；创建日期：2026-11-02（Asia/Taipei）。用户本地实测后回复「ok 发布新版本 0.8.3」，确认本次截图修复。
- 用户目标：修复截图克隆丢失外链 CSS 后仍接受错误图片、选区画面看起来像 Web 页面损坏的问题。
- 修复最初交付位置：主仓库，`main` / `4d80f4ab7ff9abf19699584971137ef31379d0d2` 加本次未提交差异。本地 Web 与管理页构建产物已更新；最初交付时没有创建提交、推送、合并分支、发布或部署；后续授权的 0.8.3 发布见文末。
- 临时工作树目录为 `20261102-fix-fb-cap-001-capture-styles`，分支 `fix/20261102-fb-cap-001-capture-styles`；同一 HEAD 创建。只回填本任务 7 个文件后，已在本任务中正常移除工作树及没有独有提交的本地分支。其他活跃工作树保留。
- 开始前已有的 13 个管理页/E2E/文档修改文件，结束时逐个 SHA256 核对一致；暂存区未纳入本任务内容。
- 验证证据保存在本机的 `web-check` 目录。原 `report.md` 记录修复前的检查结果。

## 已确认决定与最终行为

1. 正式截图、拖球选区和装饰采样共用 `captureViewport()`；保留既有组件和管理页视觉、公共 API、依赖、敏感区遮挡、视口范围、草稿和取消语义。不改 Flutter 或服务端路由。
2. 捕获前冻结源页面已加载、可读的外链 CSSOM。在克隆内按位置恢复样式，保留顺序、媒体条件、禁用状态、nonce、导入的 media/supports/layer 及相对资源地址；不修改宿主 DOM。恢复后先布局、等待实际字体，再定位并遮挡敏感区。
3. 不可读取的顶层跨源样式保留外链。在克隆里创建同属性新 link，先监听再插入，只有实际加载成功才继续。Chromium 在请求失败后仍可能保留 `link.sheet`，因此不把对象存在视为加载成功。
4. 样式失败、取消或超时不接受新位图；保留旧图片和文字，使用现有「截图未完成，可重试或继续文字反馈」提示。取消信号传入 renderer，finally 仅清理本次克隆 iframe。旧 renderer 若在取消后才进入 onclone，可结束回调；外层取消检查在编码前丢弃结果，下一次截图仍串行启动。
5. `data-html2canvas-ignore` 子树与 renderer 一致排除。保留带 title/alternate 样式的选择语义，不能赋 `disabled=false` 来启用原本未选中的备用表。
6. 可读父 CSS 的当前生效导入若不可读取或安全冻结，则保守拒绝截图。真实 Chromium 中，跨源子表成功与 503 时均可存在 CSSStyleSheet 且 cssRules 抛 SecurityError，无法仅凭 CSSOM 证明完整性。
7. 带 title/alternate 的样式仍依赖克隆加载。浏览器无法可靠证明其当前选择状态；即使可能未选中，网络加载失败也会保守拒绝截图。这是已实测并在 Web README 说明的兼容限制，宿主仍可使用现有 captureProvider。
8. 检查时另发现缺失 `/admin/*` 静态资源回退 HTML 的服务路由问题；本轮未扩大修改该独立问题。

## 步骤与归属

- T1 / Sol worker：独占 `capture-styles.ts`、本次新增单测及最初的 `capture.ts` 实现；先补回归红测，再修复样式冻结和加载校验。最终源码冻结后由主 agent 组合验证。
- T2 / 主 agent：独占专用 Python HTTP 夹具、浏览器测试页面和本记录。两个 loopback origin、固定 API、无数据库，所有提交写入拒绝；浏览器使用实际 UMD 与实际 html2canvas，无 captureProvider 替身。
- T3 / 主 agent：核对代码、修复取消时序、运行完整 Web 检查与真实浏览器；Sol reviewer 独立只读审查事件、样式选择、取消及清理。备用样式网络失败的保守限制补充了浏览器证据和说明。
- T4 / 主 agent：仅回填本任务文件到主工作区，验证含原有管理页修改的组合构建和真实拖球路径；归档可恢复源码/补丁后清理临时资源。

## 本次验证

以下结果绑定本次源码指纹与构建，不能作为已发布版本或生产验证。

| 检查 | 结果与证据 |
| --- | --- |
| 修复前真实浏览器 | 旧 UMD：41 项中 29 通过、12 失败；样式丢失、隐藏内容暴露及失败覆盖旧图均复现。`fix-baseline-browser.json`。 |
| 新增单测先红后绿 | 最初 6 项回归红测；后补 opaque sheet 非 null、load error 的真实边界红测；不修改既有测试预期。Happy DOM 不完整的 CSS 加载行为由新增夹具手动模拟 load/error，未降低断言。 |
| 完整 Web 单测 | `pnpm --filter @feedback/web exec vitest run`：36 文件、625 项全部通过（原 610 + 新增 15），`fix-tests.log`，20:09:35 开始。 |
| 类型与 lint | 最终主工作区 `pnpm --filter @feedback/web typecheck`、`pnpm --filter @feedback/web lint` 均通过；`fix-typecheck.log`、`fix-lint.log`。 |
| 构建 | 隔离树 Web 构建及回填后主工作区 Web、管理页构建均通过；`fix-worktree-build.log`、`fix-main-web-build.log`、`fix-main-admin-build.log`。管理页有 Vite 大 chunk 提示，未调整门禁。 |
| 桌面真实 Chromium | 1280×720，41/41；普通 CSS、二次请求 503、背景 URL、导入条件、响应式、禁用/备用表、敏感遮挡、跨源失败保全、重拍恢复、取消及 iframe 清理。`fix-browser-desktop.json`。 |
| 窄屏真实 Chromium | 390×844，41/41；最终从主工作区 UMD 再验。`fix-browser-mobile.json`、`fix-browser-mobile-preview.png`。临时视口覆盖已恢复。 |
| 不可冻结导入 | 7/7，明确失败、父 200/子 503 不误接受、保留旧图与草稿、无 iframe。`fix-browser-imported-cross.json`。 |
| 备用表网络失败 | 7/7，确认备用表未选中；加载失败按已说明的保守限制拒绝，保留旧图/文字、无 iframe。`fix-browser-alternate-boundary.json`。 |
| 主工作区管理页组合态 | 固定 mock 管理员与系统更新数据。CSS 正常加载后仅令后续请求 503；真实指针按下/移动/释放进入 144×144 选区，确认后得到 231×230 附件，再重拍为 2048×1152。最终预览仍为正常系统更新页，文字保留、0 克隆 iframe。`fix-main-admin-browser.json`、`fix-main-admin-css-failure-selection.png`、`fix-main-admin-region-attachment.png`、`fix-main-admin-css-failure-preview.png`；503 证据见 `fix-main-admin-browser-server.log`。 |
| 差异与保全 | `git diff --check`、Python 夹具语法检查通过；原 13 个文件 SHA256 与 `main-preservation-before-fix.json` 一致。 |

## 代码与产物指纹

- `packages/web/src/capture.ts`：`d59e5fc1818822da1460732f00baab05dec753a4d387595c63a948f529e9e22e`
- `packages/web/src/capture-styles.ts`：`6a712bd30f1045a2834d58eaa60e854967bccf0ab59c2c3db7e03455a15c03d3`
- 主工作区 UMD：`189c6bdb050c319007c3789050483d40576bd926204e61637e8b89eac01c4786`，与完整浏览器回归使用的隔离树构建一致。
- 主工作区 ESM：`1f1c0b4de2747afee01f79545fcdecd45226f1cd722c551dace3225bdaf88629`
- 管理 JS `index-CCnz3LSR.js`：`cfca8ad5ddf5e0469fea9afcf82130b60a01c57ca844e2c2b70110d404ce3743`
- 管理 CSS `index-DEZrHbuk.css`：`0fbeff6378665c5625ba42d47d104e56cce9a83347b70ee5579abf4bd7994bd7`

## 收尾与剩余事项

- 本次两套隔离 HTTP 夹具及旧基线服务均已停止，临时浏览器页已关闭，CSS 故障标记已移除。未停止或修改原有服务、用户 Chrome 页面及其他工作树。
- 源码已回填主工作区并保留未提交状态。证据目录保存 `fix-source-snapshot.tar.gz`、`fix-scoped.patch`、`fix-source-manifest.json`；清理前核对目标一致、无独有提交、无活动工作树进程，正常 `git worktree remove` 后移除本任务本地分支。
- 未验证生产部署、发布包、真实登录/反馈提交、AI、Kaneo 或 Flutter。原截图发生时网络失败的具体原因没有历史日志，仍不作追溯断言。
- 用户已完成本地截图与拖球选区体验并明确确认；随后授权的正式发布另由 FB-REL-083 记录，生产升级仍在该授权之外。

## 用户本地实测启动（2026-11-02）

- 用户要求「本地启动一下 我实测」，已启动真实服务（非上一轮固定 API 夹具），只监听 `127.0.0.1:8787`，使用主工作区修复后的管理页构建。
- 体验入口：`http://127.0.0.1:8787/admin/?page=system-update`；已打开浏览器并用本地测试管理员登录，保留页面供用户体验。
- 独立数据目录：证据目录下 `local-preview/data`；未读取项目默认或生产数据库。
- 本地运行器和日志：证据目录下 `local-preview/start.mts`、`local-preview/server.log`。
- `/healthz` 返回 `{ok:true}`；HTTP 提供的 JS/CSS 与本轮验证后的主工作区构建字节一致；真实浏览器测试账号登录成功、系统更新页可见。已关闭本地实例的更新轮询，未配置外部 AI/Kaneo/Assist。
- 运行资源为用户本轮实测保留，不按上一轮临时夹具停止。用户已确认本次截图修复，状态已验收。

## 用户确认与后续发布（2026-11-02）

- 用户回复「ok 发布新版本 0.8.3」。本记录仅更新验收状态和发布关联，原有修复源码与其他工作区文件保留。
- 修复以已公开 v0.8.2 为基线迁入发布分支，保留 0.8.2 业务行为，并在最终组合态重新构建、检查和真实浏览器验证。发布提交为 `a1f1949a6378e62d8991a66755a100c2aa54548e`。
- [v0.8.3 Release](https://github.com/SakuraLoveSmile/Sakura-Feedback/releases/tag/v0.8.3) 已公开；[正式流水线 41447643038](https://github.com/SakuraLoveSmile/Sakura-Feedback/actions/runs/41447643038) 的 11 个 job 成功。七份下载资产、SHA256、SOURCE、manifest 和匿名镜像元数据已独立核验；详见 [v0.8.3 发布记录](20261102-fb-rel-083.md)。
- 原 main、用户本地 8787 体验进程与数据库保持；未升级生产。用户对本地截图修复的验收不代替新版下载包与生产环境的后续体验。
