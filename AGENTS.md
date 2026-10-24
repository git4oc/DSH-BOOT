# AGENTS.md —— dsh-boot 业务应用开发约定（coding agent 必读）

> **本文件是任何 coding agent 在本仓库工作、或以 dsh-boot 为基座开发业务应用之前的必读文件。**
> 全部规则来自本仓库的既有设计与契约（LAYER-001 / SEC-032 / ENG 系列），违反任何一条都会被门禁、契约测试或评审拦下。
> 设计详情见 `README.md`、`DSH企业级技术方案设计.md` 与 `spec/`。

---

## 0. 你在哪种场景

- **场景 A（最常见）**：以 dsh-boot 为基座开发业务应用——你写的是**业务系统层**，平台层只复用不修改；
- **场景 B**：为本仓库贡献平台代码——一切改动走需求流程（先领需求 ID）+ 架构评审；
- 两条场景共用 §1–§5、§8–§10 的红线与清单。

**动手前必做（基线自证）**：
1. 通读 `README.md`，理解三层架构——业务系统层（你写的）/ **DSH-BOOT 平台层（只复用，不修改）** / DSH 内核（不修改）；
2. 跑通基线并确认全绿（任何一步红灯先修复环境，不许带病开工）：
   ```bash
   pnpm install && pnpm typecheck
   pnpm dev:up && pnpm dev:smoke && pnpm gate:001
   ```
3. 新需求先领**需求 ID**（格式：段前缀 + 恰好三位数字，`node tools/check-id-format.mjs` 校验）。没有 ID 的改动不予评审。

---

## 1. 架构红线（违反 = CI 红灯，没有例外）

依赖方向由 `tools/check-deps.mjs` 强制（LAYER-001）：

- `packages/protocol` 是唯一叶包——只放类型与 schema，**零运行期依赖**；
- `packages/domain-bridge` / `reverse-gateway` 只依赖 protocol，反转面**恰好 ≤ 4**，不得新增目录；
- **禁止** `domain-bridge` → `control-plane`；
- **禁止**产品壳 import `@deepseek-ai/dsh` 内核（内核只通过平台层间接使用）；
- `apps/domain` 不得被任何包依赖；
- 白名单矩阵逐条比对：**未列出的依赖边一律禁止**（保守禁止）。

业务代码（你的应用逻辑、连接器、UI）属于**业务系统层**，通过平台 SDK 与工具桥接入。平台层要改：先提需求走评审，不在业务迭代里顺手改。

---

## 2. 信任模型红线：域内只执行，域外做判定

- 授权、审计、制品校验、就绪判定**只在域外做**；域内上报只能作参考（detective 交叉核验），**不得作为放行依据**。
- **数据面必须在域外**（SEC-032）：
  - 禁止在域内塞任何数据库驱动 / FTS 派生库 / 查询库；
  - 凭证（`DATABASE_URL`、连接串、密钥）**绝不出现**在域内环境变量或载荷中（凭证拒绝清单有断言）；
  - 数据访问 = 域外数据服务 + 能力封装为 **MCP 工具**经工具桥注册进域，复用准入/审批/参数脱敏/短 TTL 凭证引用。
- **数据权限在查询工具包装层实现**（主题域/模型/列/行按需下沉）；**绝不依赖 workspace 分区充当隔离手段**（C44：读不隔离已如实披露）。
- 危险操作必经审批：识别规则在业务侧 `decide()` 实现，平台保证"必经审批才执行 + argsDigest 参数绑定 + 审批失败不自动重试"。

---

## 3. fail-closed：不伪造通过

- **记不下即拒绝**：审计、审批、锁文件任何写入失败都走拒绝路径，不降级放行。
- **撕裂尾永不返回给用户**；审批失败不自动重试；恢复后禁自动重试非幂等工具。
- **不伪造通过**：报告/提交说明只引用实测命令与真实退出码；禁止"应该会过""大致没问题"式表述；门禁输出与 `evidence/` 归档不可手工编辑。
- **修复即钉死**：每个 bug 修复伴随一条契约断言，防止回归。

---

## 4. 契约测试先行

- 平台或业务的每条承诺 = 一个契约测试（`tests/contract/`）。**新语义先写契约再写实现**。
- 跑法：`pnpm contract:llm` / `contract:tools` / `contract:approval` / `contract:ready` / `contract:persistence-l1|l2` / `contract:pool` / `contract:identity-quota` / `contract:registry` / `contract:session-ops` / `contract:lifecycle`。
- **存量断言零删改**：测试红了改代码，不改断言。删改存量断言 = 破坏承诺，必须走评审。
- 业务应用的验收口径（如评测集、准确率门禁）同样以契约测试钉死并纳入 CI：schema、口径或 prompt 变更触发回归。

---

## 5. 工程约定

- Node ≥ 22 + pnpm + TypeScript strict（`pnpm typecheck` 必须零错误）。
- `tools/*.mjs` 保持**零第三方依赖**（只读 Node 内置模块）。
- 快照**只读**：CI 与本地校验用 `pnpm snapshot:diff`；`snapshot:generate` 改写快照必须走评审 PR，禁止在 CI 里自动改写。
- 生产 **Linux-only**（Windows 已实测排除，`windowsAllowed=false` 如实披露）。
- CI 契约 job 强制全量（11 套件 + typecheck），`tools/check-ci-paths.mjs` 断言口径，**禁止收窄**。
- 提交纪律：一条语义一个 commit；提交信息写明对应需求 ID；**禁止提交契约套件之外的绿标证据**（`evidence/` 由门禁脚本生成）。

---

## 6. 平台能力复用清单（不要重新发明）

| 你要做的 | 平台已有的（直接用） |
|---|---|
| 多轮对话与断线恢复 | Session/Turn API + L1 持久化（中断轮次保留不回滚） |
| 模型调用 | LlmAdapter（流式、T_m 重试预算、resolve-model fail-closed） |
| 危险操作拦截 | 审批瀑布（O-3 判定前上报、argsDigest 参数绑定、T_a 自持超时） |
| 操作留痕 | WORM 哈希链审计 + 取证包导出 |
| 计费与限流 | BillingLedger 四维聚合 + 公平调度（超额按比例限速不连坐） |
| 数据删除 | DSR 八类清单 + 墓碑 + 撤销窗口 |
| 业务界面 API | SDK 全量操作（由 `pnpm gen-sdk` 生成，**不手写**） |

**重复发明以上任何一项 = 方案评审不通过。**

---

## 7. 已知边界与预算（编码时必须适配）

- 单轮次 **T_turn ≤ 900s**；复杂任务拆多轮；
- 审批参数 preview 上限 **64 KiB**（UTF-8，固定截断顺序）；
- 控制面为内存实现：**长会话状态自建域外索引**，别指望重启恢复；
- WORM 审计当前为内存实现：**生产多租户前必须完成落盘改造**；
- LLM 调用 fail-closed：调用失败走拒绝/澄清路径，不静默吞错。

---

## 8. Vibe coding 专属禁令（针对 coding agent 的高频错误）

1. **禁止凭想象调用平台 API**——先读 `packages/*/src` 与 `openapi.json`；SDK 是生成物，不手写（`pnpm gen-sdk` / `pnpm check:sdk-sync`）。
2. **禁止改契约断言让测试变绿**——红灯说明代码破坏了承诺。
3. **禁止绕过 check-\* 脚本**——它们是门禁，不是建议。
4. **禁止在域内塞数据库驱动或凭证**（SEC-032，见 §2）。
5. **禁止用 mock 平台行为跑通就交付**——必须用真实命令验证并在提交说明里列出命令与退出码。
6. **禁止引入未声明依赖**——`pnpm-lock.yaml` 变更需在提交说明中说明理由。
7. **禁止伪造门禁输出**——不跑命令就说"已验证"是最高级违规。
8. **禁止改平台层代码而不提架构评审**——平台层改动走需求流程。

---

## 9. 提交前自检清单（全部满足才允许提交）

- [ ] `pnpm typecheck` exit 0
- [ ] 改动涉及的契约套件全部 exit 0
- [ ] `node tools/check-deps.mjs` exit 0
- [ ] `node tools/check-ci-paths.mjs` exit 0
- [ ] `node tools/check-id-format.mjs` exit 0
- [ ] 改动范围与需求一致，无越界文件（`git diff --stat` 核对）
- [ ] 新语义有契约断言；存量断言零删改
- [ ] 提交信息含需求 ID 与语义说明

---

## 10. 遇到不确定

- 规格在 `spec/`，设计在 `DSH企业级技术方案设计.md` 与 `docs/`——**规格与实现冲突时以规格为准**，并提出偏差报告，不擅自改实现语义。
- 本文档未覆盖的问题：停下来问，不要猜。
- 本文件的修订本身走评审：agent 不得自行修改本文件。
- **下游业务仓库建议**：以 dsh-boot 为基座新建业务仓库时，把本文件复制/改编为该仓库根目录的 `AGENTS.md`，让每个 coding agent 打开仓库即读约定。
