# ops-console SPA（src/console）

dsh-boot 运维管理台 MVP-1 前端骨架。**平台自身的管理面**——零业务语义（防腐约定见仓库 [AGENTS.md](../../AGENTS.md)，本次改动防腐自查：未引入业务语义/业务依赖，`node tools/anti-corruption-check.mjs` exit 0）。

## 技术栈

Vite 7 + React 19 + TypeScript strict + Tailwind CSS 4（utility-first，断点沿用默认 sm 640 / md 768 / lg 1024 / xl 1280）。

## 运行

```bash
cd src/console
pnpm install        # 注意：本目录 .npmrc 设 lockfile=false
pnpm dev            # http://localhost:7312（/api 代理到 dsh-boot 控制面 127.0.0.1:7301）
pnpm build          # tsc --noEmit && vite build，产物输出到仓库根 dist/
pnpm typecheck      # 仅 tsc --noEmit
```

## 结构

```
src/console/
├── index.html                 # 主题三态引导脚本（localStorage ui.theme 优先，默认跟随系统）
├── vite.config.ts             # 端口 7312（strictPort）；/api 代理 → 控制面 7301
└── src/
    ├── nav.tsx                # 一级导航 9+1（平台九项 + 业务扩展分组位）；单色描边图标
    ├── router.tsx             # 轻量路由（/ext/:id/* 通配匹配）
    ├── theme.tsx              # 亮/暗/跟随系统 三态（data-theme 属性 + 媒体查询监听）
    ├── styles/global.css      # 语义 token 亮暗双套映射（@theme inline）+ 打印固定亮色
    ├── api/                   # ops-bff 客户端：GET /api/approvals、POST /api/approvals/{id}/decision
    ├── hooks/useApi.ts        # live/mock 数据态（未连接 ops-bff 时回退占位数据并如实标注）
    ├── layout/                # AppShell（顶栏 48px + 三级折叠导航 + off-canvas）、主题切换器
    ├── ui/                    # Badge（点+文字色盲友好）、Drawer（Esc/焦点回归）、PageHeader
    └── pages/                 # 总览 Dashboard、审批收件箱（实页）；其余 7 页只读占位
```

## 关键实现说明（如实标注）

- **导航三级折叠（02 §6.1）**：xl 完整 240px / lg 图标栏 64px（悬停飞出） / md 以下 off-canvas（汉堡 + 遮罩）；
- **主题三态（02 §6.3）**：根节点 `data-theme` 属性 + 语义 token 亮暗双套 CSS variables；跟随系统时监听 `prefers-color-scheme` 实时切换；localStorage（`ui.theme`）持久化，默认跟随系统；打印固定亮色；
- **认证闭环（MVP-3）**：登录页 `/login`（POST /api/auth/login → 写 localStorage `ops.token` → 跳总览）；路由守卫（无 token 访问受保护路由 → 重定向 /login，已登录访问 /login → 回总览）；TopBar 登出按钮（清 token → 回登录页）。错误如实呈现：401 CREDENTIALS_INVALID / 503 JWT_CHANNEL_UNCONFIGURED（含 BFF detail）/ BFF_UNREACHABLE（ops-bff 未运行时不伪造成功）。client.ts 错误体解析：BFF `{ error, detail }` 原样透出到 ApiError.code/message；
- **扩展座舱（MVP-3）**：ExtAppPage 统一容器壳（面包屑「业务扩展 / <displayName> / <页面>」、页头 + 来源 chip + 环境 chip、内容槽、声明权限页脚——RBAC 实际校验在 ops-bff 逐请求执行）。内容槽按 `embed.entry ?? mount.assetUrl` 动态加载扩展模块（@vite-ignore），加载失败/无可嵌入模块/渲染异常均 fail-closed 如实呈现（MODULE_LOAD_FAILED / 无可嵌入模块 / MODULE_RENDER_ERROR，不伪造内容）；未注册/已拒绝扩展路由 → 404 语义页（EXTENSION_NOT_REGISTERED / EXTENSION_REJECTED + 拒绝原因）。ExtensionsPage 与侧栏业务扩展分组从注册中心（`GET /api/extensions`，防御式归一 manifest 直出/包装两形态）动态列出已注册/已拒绝扩展；ops-bff 不可达时回退占位并如实标注（mock 注册表与 src/extensions/fixtures/ 同源）；
- **内核插件管理（MVP-3）**：`/plugins` 清单（插件名/版本/来源/可选 profile + 刷新）+ 添加表单（包名 + 可选 profile → `POST /api/kernel-plugins/add`）+ 移除键入确认流（键入插件名确认 → `POST /api/kernel-plugins/remove`，沿用审批页确认模式）。操作结果如实呈现：CLI 退出码 + stdout/stderr 原样透出（ok 以显式 ok 或 exitCode === 0 判定，不伪造成功）；错误红色告警块：503 CLI_UNAVAILABLE / 4xx 白名单拒绝 / BFF_UNREACHABLE（错误码 + 处置文案，沿用登录页模式）。接口契约 `GET /api/kernel-plugins`、`POST /api/kernel-plugins/{add,remove}`，t26 CLI 封装 API 就绪后零改动接真；导航一级"内核插件"（10 + 1）；
- **审批对接（t19/t21 ops-bff）**：前端调用 `GET /api/approvals`（防御式归一，兼容数组/{items}/{approvals}/{data} 形态）、`POST /api/approvals/{id}/decide`（body 含 sessionId——已按 ops-bff MVP-1 实际契约对齐；通过需键入"确认"、驳回必填理由——决策入 WORM 审计）。**ops-bff 未运行或 401 时**：页面自动回退为占位数据并以「占位数据（未连接 ops-bff）」徽标如实标注（错误详情透出在徽标 tooltip），决策按钮禁用（fail-closed，不伪造提交）；ops-bff 可用后无需改动即显示实时数据；
- **审计检索台（MVP-2）**：五元组过滤（操作者/动作类型/资源/时间范围/结果）+ 审计事件表格（客户端分页，行展开看完整 prevHash/hash 与脱敏详情）+ 取证包导出（`GET /api/audit/export`，Content-Disposition 下载流，非 2xx 如实呈现失败）+ 审计链完整性状态条（本页 prevHash 逐条复算 + 持久性边界横幅：WORM 内存态、进程重启失忆、取证包及时归档）。接口契约 `GET /api/audit`、`GET /api/audit/export` 已按 t22 任务描述下发查询参数，ops-bff 审计 API 就绪后零改动接真；Bearer 令牌从 localStorage `ops.token` 附加（登录 UI 为后续里程碑）；
- **红线映射**：无批量通过、无重试审批按钮、不显示明文参数（脱敏键▮▮▮ + argsDigest 校验徽标）；
- **端口**：7312（7301 控制面、7302 已被占用，`strictPort: true` 冲突即报错不漂移）。

## 已知权衡

- `.npmrc` 设 `lockfile=false`：生成的 pnpm-lock.yaml 含 base64 完整性哈希，落在防腐扫描目录 `src/` 内会随机命中词表中的短业务标识词（大小写不敏感子串匹配），触发 CI 误报，故本目录不生成 lockfile，依赖版本由 package.json 范围固定；
- 总览趋势图为轻量 SVG（折线 + 四维堆叠柱），无图表库依赖；
- 全局命令面板（Ctrl+K）、键盘流（g+o/g+s/g+a）等在 MVP-1 未实现，为后续里程碑工作。
