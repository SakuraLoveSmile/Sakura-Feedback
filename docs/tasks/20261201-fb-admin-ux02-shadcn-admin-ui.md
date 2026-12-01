# FB-ADMIN-UX02：管理端 shadcn/ui + Tailwind CSS v4 视觉与体验重构

- 项目 / 任务编号：`personal-feedback` / `fb-admin-ux02`
- 状态：已验收
- 创建日期（Asia/Taipei）：2026-12-01
- 权威记录：本文件（随工作树维护）
- 主仓库：`/Users/sakurasep/Documents/Code/Project/Personal Project/Feedback`
- 工作树：`/Users/sakurasep/Documents/Code/Project/Project Worktree/personal-feedback/20261201-feat-fb-admin-ux02-shadcn-admin-ui`
- 基线 / 分支 / 合入目标：`main`（`4fadd802cb7224412a9c378f79051375f58d5ac5`，本地 `main` 较 `origin/main` `20967e7d` 领先 2 笔既有提交） / `feat/20261201-fb-admin-ux02-shadcn-admin-ui` / `main`
- 当前状态说明：用户已界面体验并确认验收（2026-12-01），授权提交并创建 GitHub PR（未合并与发布）
- 运行资源：已在独立临时目录与模拟端口（Kaneo mock `18898`、AI mock `18899`、临时服务随机端口）完成验证，测试结束即清理；不复用真实运行库

## 目标与范围

将管理后台（`apps/admin`）从当前“Mantine 9.8.2 + 3,500+ 行手写 CSS/DOM”的半迁移态，全面重构为统一的 **shadcn/ui + Tailwind CSS v4** 架构，落地 Linear / Vercel 极简工具风与高频工作台交互升级；保留既有服务端 HTTP 契约、URL 同步状态、草稿防丢确认、无障碍焦点约束及嵌入组件 `<feedback-widget>`（`packages/web`）独立性。

- **包含范围**：
  - `apps/admin/` 全部页面（`LoginView` + 8 个管理页面）、共享 UI 原语、样式体系与构建配置；
  - 受布局/DOM 调整影响的 `e2e/` 管理端浏览器回归脚本更新与验证。
- **明确排除**：
  - `packages/web/`（`<feedback-widget>` Shadow DOM 组件）、`apps/server/` API 与数据库 schema、服务端直出页面（`changelog.ts` / `login.ts`）、Flutter 端。

## 已确认决定（来自 2026-12-01 `/grill-me` 逐分支确认）

1. **视觉风格与主强调色**：Linear / Vercel 极简工具风——中性冷灰画布 + 纯白/深碳浮层 + 1px 细边框 + 偏紧凑高密度，主强调色采用 **Linear 靛蓝（Indigo，如 `#5E6AD2` 浅深自适应）**；沿用本地字体栈（不引入外部字体 CDN），保持 `index.html` 首屏防闪烁 `data-theme="light" | "dark"` 机制与 `<feedback-widget theme={themePref}>` 同步。
2. **全局壳层与导航**：采用 shadcn **可折叠侧边栏（`Sidebar`，桌面可收起为图标栏）+ 顶部面包屑与快捷操作栏 + 移动端侧滑 `Sheet`**，新增 `⌘K` / `Ctrl+K` 全局命令面板（`CommandDialog`，支持快速跳转 8 页与切换主题）。
3. **核心反馈工作台（`FeedbacksView` + `FeedbackDrawer`）**：
   - 收件箱顶部收紧为双行工具栏（队列分段切换 + 搜索框 + `Popover` 弹出式条件筛选与日期范围），宽屏支持可拖拽 `Resizable` 分栏，新增 `J/K` 键盘上下切换反馈（输入框与弹层内让路），`<768px` 保留移动端卡片列表。
   - 详情区采用**顶部紧凑状态与属性条 + 双 Tab 分区**（「正文与对话」vs「分类同步 / AI 整理 / 日志与技术」，有未保存分类改动或异常时带角标提示），配合 shadcn `Accordion` 与统一图片灯箱。
4. **其余 7 个页面与登录页**：全量迁入 shadcn/ui 组件体系，并在 3 处高摩擦页做精准升级：
   - `AppsView` / `AccountsView`：配置与新建账号表单收进侧滑 `Sheet` 或分段卡片；
   - `ChangelogView`：宽屏（`>=1280px`）支持“左编辑 + 右实时预览”同屏分栏；
   - `LoginView`：重做为极简居中认证卡（保留服务地址展示、密码显隐与主题切换）。
5. **技术迁移与测试策略**：彻底卸载 `@mantine/core` 与 `@mantine/hooks`，清理 `styles.css` / `admin.css` / `login.css` / `ChangelogView.css` 历史样式；保留核心语义测试钩子与全部业务/无障碍契约（URL 同步、未保存离开确认、嵌套弹层 Esc 分层、320px/390px 无横向溢出），同步更新受影响的 `e2e/` 浏览器验证脚本。

## 视觉规范摘要

| 维度 | 浅色模式（`light`） | 深色模式（`[data-theme="dark"]`） | 说明 |
| --- | --- | --- | --- |
| 画布底色 `--background` | `#F8F9FB` | `#0E1015` | 冷静中性灰/黑曜石底 |
| 卡片/浮层 `--card` / `--popover` | `#FFFFFF` | `#161922` | 靠 1px 细边框与低对比背景分层 |
| 次级表面 `--muted` / `--secondary` | `#F1F3F6` | `#1E222D` | 表格表头、分段胶囊底、气泡底 |
| 发丝边框 `--border` / `--input` | `#E2E5EC` | `rgba(255, 255, 255, 0.09)` | 全局统一 1px 边界 |
| 主强调色 `--primary` | `#5E6AD2`（hover `#4E5AC2`） | `#6E7BF2` | 主按钮、激活指示条、焦点环 |
| 正文 / 次要文本 | `#111318` / `#646A78` | `#F3F4F6` / `#9CA3AF` | 数字统一 `tabular-nums` |
| 语义状态色 | 绿（已解决/成功）、琥珀（待处理/警告）、靛蓝（待补充）、红（未读/危险） | 深色低饱和适配背景 + 高可读前景文字 | 状态胶囊不单靠颜色，保留文字 |
| 控件密度与触达 | 桌面 `32px–36px`（`h-8`/`h-9`）；`<768px` 关键按钮 `min-h-11`（44px） | 同左 | 兼顾桌面密度与手机触达 |

## 实现与验收

| 步骤 | 用户效果 / 实现范围 | 验收情形与预期 | 当前结果及证据 | 状态 |
| --- | --- | --- | --- | --- |
| T1 | 卸载 Mantine 与历史 CSS，搭建 Tailwind v4 + shadcn/ui 底座，重构 `App.tsx` 可折叠侧栏壳层、`⌘K` 命令面板、公共 Dialog/Sheet/Toast 原语与 `LoginView` | `typecheck` / `lint` / `build` 通过；登录页居中认证卡、桌面侧栏折叠、移动端 `Sheet` 菜单、`⌘K` 跳页与明暗切换无闪烁正常 | 已完成：`apps/admin/package.json` 卸载 `@mantine/core` 与 `@mantine/hooks`，删除 `styles.css` / `admin.css` / `login.css` / `ChangelogView.css`；新增 `src/index.css`、`src/lib/utils.ts`、`src/components/ui/*`（25 个原语）与 `CommandPalette.tsx`；`Modal` / `ConfirmDialog` / `MoreMenu` 补充卸载焦点恢复；`biome check src` 0 错误 0 警告，`vite build` 产出 `admin-ui` + 主包 | 已验收 |
| T2 | 重构 `FeedbacksView`（双行筛选工具栏 + `Popover` 条件 + `Resizable` 分栏 + `J/K` 快捷键 + 移动卡片）与 `FeedbackDrawer`（属性条 + 双 Tab + 灯箱 + 解决弹窗） | 收件箱检索筛选、批量操作、宽屏拖拽分栏、双 Tab 切换、草稿/回复离开确认、图片灯箱、嵌套 Esc 分层全部闭环 | 已完成：`FeedbacksView`、`FeedbackDrawer` 全量迁入 shadcn/ui；`forceMount` 保留双 Tab 草稿；`Resizable` `v4` 字符串百分比分栏；`detailTriggerIdRef` + 延迟归焦保障分栏销毁重建与 Portal 关闭后正确回到入口；`320px` 队列标签紧凑适配。E2E `dialogue-draft`、`triage-navigation`、`workspace-shortcuts` 全部通过 | 已验收 |
| T3 | 迁移并升级其余 7 个管理页面（`AppsView`、`AccountsView`、`ChangelogView`、`ConnectionsView`、`SessionsView`、`SettingsView`、`SystemUpdateView`） | 软件配置与新建账号 `Sheet` 流畅操作、更新日志宽屏左编辑右预览、其余页面表单与乐观锁冲突/重试提示全部可用 | 已完成：7 页面全部重构；`AppsView`、`AccountsView`、`SessionsView` 通过 `useMinWidth(768)` 单一挂载桌面表格或移动卡片避免重复控件；`ChangelogView` 右栏实时渲染预览 + 粘性底栏；E2E 全部对应场景通过 | 已验收 |
| T4 | 梳理并同步更新受 DOM/交互变化影响的 `e2e/` 浏览器脚本，不放松任何功能、安全与无障碍断言 | 浏览器用例清晰覆盖新壳层、筛选弹窗、双 Tab 详情、草稿保护、手机卡片及各页表单 | 已更新：`e2e/run_admin_experience_browser.py`（补充本机 `channel="chrome"` 回退、`Popover` 筛选与 `Sheet`/`AlertDialog` 交互及 `workspace-shortcuts` 用例）与 `e2e/run_ui_matrix_browser.py`（新增 `changelog` 页与 `320x640` / `1024x768` / `1280x800` 视口） | 已验收 |
| T5 | 独立临时数据目录 + 模拟外部服务执行全矩阵构建、静态检查与 Chrome 多视口实测（320/390/768/1024/1280/1440px，浅/深主题） | 所有检查通过，全断点无整页横向溢出，人工核对核心画面截图 | 已完成：`pnpm typecheck`、`pnpm lint`、`pnpm test`、`run_admin_experience_browser.py`（55/55）、`run_ui_matrix_browser.py`（227/227）全过 | 已验收 |
| T6 | 纯前端效率升级：连续分诊上下切换与自动下一条、常用回复/处理说明模板、内置与自定义快捷视图、`⌘K` 直达反馈与软件、日志检索/异常高亮弹窗、图片灯箱缩放与侧栏实时待办角标 | 不改后端接口与既有 E2E 契约；分诊切换、模板插入、本地视图持久化、`⌘K` 搜索直达与多视口无溢出全部验证 | 已完成：新增 `admin-preferences.ts`、`LogPreviewModal.tsx`、`ImageLightboxModal.tsx`、`ReplyTemplatePopover.tsx` 并接入 `FeedbackDrawer` / `FeedbacksView` / `CommandPalette` / `App.tsx` / `AppsView` / `SystemUpdateView`；`biome check` 51 文件 0 错、`run_admin_experience_browser.py`（55/55）与 `run_ui_matrix_browser.py`（227/227）全过 | 已验收 |
| T7 | 视觉与信息架构小幅增强：收件箱可折叠轻量化「工作台摘要」条、反馈表格/卡片 Shift 区间连选、软件配置「复用已有规则」与全局表格行高密度切换（标准/紧凑） | 摘要条可折叠且筛选准确、Shift 连选跨表格与移动卡片可用、复用规则仅填草稿不绕过保存确认、全局默认标准行高且深浅双主题与 `320px` 无溢出 | 已完成：`admin-preferences.ts` / `main.tsx` / `index.css` / `CommandPalette.tsx` 接入密度与折叠持久化，`FeedbacksView.tsx` 新增摘要条与 Shift 连选，`AppsView.tsx` 新增规则复用弹出层，`App.tsx` 传入受离开保护的 `onOpenApps`；E2E `workspace-shortcuts` 新增摘要条、Shift 连选、密度切换、Ctrl+K 与规则复用校验并通过 | 已验收 |

## 执行与验证记录

| 日期 | 代码版本 / 候选差异 | 环境与运行对象 | 命令或实际操作 | 结果 / 证据位置 |
| --- | --- | --- | --- | --- |
| 2026-12-01 | `4fadd802`（基线） | worktree 初始化 | `git worktree add` | 已建树 `feat/20261201-fb-admin-ux02-shadcn-admin-ui` |
| 2026-12-01 | 含 T7 工作区最终改动 | `@feedback/admin` 静态检查与构建 | `pnpm --filter @feedback/admin lint && pnpm --filter @feedback/admin typecheck && pnpm --filter @feedback/admin build` | 通过：`biome check src` 检查 51 文件 0 错误 0 警告；`tsc --noEmit` 0 错误；`vite build` 3.21s，产物 `apps/admin/dist/index.html` SHA-256 `aec32ed419868c11594e3e7e675097523b8a8539559240b0ad8dd1ccbc827b15` |
| 2026-12-01 | 含 T7 工作区最终改动 | 根仓库全工作区检查 | `pnpm typecheck && pnpm lint && pnpm test` | 全部退出码 0：`@feedback/server test` 33 文件 469 用例通过；`@feedback/web test` 45 文件 750 用例通过；`@feedback/admin test` 为占位脚本 |
| 2026-12-01 | 含 T7 工作区最终改动 | 隔离后端（随机端口 `53788` + 临时 `FEEDBACK_DATA_DIR`）+ mock Kaneo/AI（`18898/18899`）+ headless Chrome | `FB_E2E_SHOTS=/tmp/fb-admin-ux02-e2e/exp E2E_KANEO_PORT=18898 E2E_AI_PORT=18899 python3 e2e/run_admin_experience_browser.py` | **55/55 通过（0 失败，0 JS 异常）**；含 T6+T7 分诊翻页、摘要条、Shift 连选、表格密度、模板插入、保存视图、`Ctrl+K` 直达与软件规则复用；报告 `/private/tmp/fb-admin-ux02-e2e/exp/report.json` |
| 2026-12-01 | 含 T7 工作区最终改动 | 隔离后端（端口 `18797` + 临时 `FEEDBACK_DATA_DIR`）+ mock `18898/18899` + headless Chrome（10 视口 × 2 主题 × 8 页面） | `FB_E2E_SHOTS=/tmp/fb-admin-ux02-e2e/matrix FB_E2E_MATRIX_PORT=18797 E2E_KANEO_PORT=18898 E2E_AI_PORT=18899 python3 e2e/run_ui_matrix_browser.py` | **227/227 通过（0 失败，0 JS 异常）**；报告 `/tmp/fb-admin-ux02-e2e/matrix/report.json` |
| 2026-12-01 | 含 T7 工作区最终改动 | 人工截图视觉核验 | 核对 `/tmp/fb-admin-ux02-e2e/matrix/feedbacks-light-1440x900.png`、`feedbacks-dark-1440x900.png`、`feedback-detail-light-1440x900.png` 与 `feedbacks-light-320x640.png` | 工作台摘要条、密度切换按钮、分栏高度自适应及 `320px` 2×2 摘要网格均清晰对齐、无遮挡、无横向溢出 |
| 2026-12-01 | 含 T7 工作区最终改动 | CI 同构检查（`pnpm v11.23.0`） | `pnpm install --frozen-lockfile && pnpm -r build && pnpm -r typecheck && pnpm -r lint && python3 e2e/check-release-notes.py && python3 e2e/check-update-sh.py` | 全部通过：lockfile 校验通过，7/8 包构建、类型检查与 lint 0 错误，`check-release-notes.py`（2 passed）与 `check-update-sh.py`（8 passed）通过 |
| 2026-12-01 | 含 T7 工作区最终改动 | 人工预览验收 | 用户体验本地 `8787` 预览界面（含 `scripts/seed-preview-mock.mjs` 注入数据） | 用户明确确认验收通过，授权提交并创建 PR |

## 交付与恢复

- 本地体验入口（需独立临时数据目录，不触碰真实库）：
  - 方式一（单端口访问 `/admin/`）：`FEEDBACK_DATA_DIR=$(mktemp -d /tmp/fb-ux02-preview.XXXXXX) FEEDBACK_ADMIN_DIST="$(pwd)/apps/admin/dist" FEEDBACK_ADMIN_USER=admin FEEDBACK_ADMIN_PASSWORD=admin-preview-pass FEEDBACK_MASTER_KEY=$(openssl rand -hex 32) pnpm --filter @feedback/server dev` 后访问 `http://localhost:8787/admin/`；
  - 方式二（前后端分离热更新）：保持后端运行在 `8787` 后另开终端运行 `pnpm --filter @feedback/admin dev` 并访问 `http://localhost:5173/admin/`；
  - 注入示例数据（幂等，可选）：`node scripts/seed-preview-mock.mjs --base http://127.0.0.1:8787 --user admin --pass admin-preview-pass`。
- 尚未验证 / 超出本轮范围：
  - 其余历史 E2E 脚本（如 `e2e/run_admin_ui_browser.py`（仍引用旧 `select[aria-label="主题"]` 与 `.inline-error`）、`e2e/run_admin_widget_smoke.py`、`e2e/run_lifecycle_browser.py`、`e2e/run_v12_integration.py`、`e2e/run_admin_delete_browser.py`、`e2e/run_classify_archive_browser.py`、`e2e/run_u1_admin_browser.py`）本轮未执行；
  - 真实外网 AI、真实 Kaneo 实例、Flutter 端及生产部署流程未执行。
- 确认状态：**已验收**（用户于 2026-12-01 明确确认验收并授权提交与创建 PR；PR 合并并验证后再按数据保全规则清理本任务 worktree）。
- 恢复核对：首先核对 `/Users/sakurasep/Documents/Code/Project/Project Worktree/personal-feedback/20261201-feat-fb-admin-ux02-shadcn-admin-ui` 的 `git status` 与当前分支 `feat/20261201-fb-admin-ux02-shadcn-admin-ui`。
