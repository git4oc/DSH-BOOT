# AGENTS.md —— ops-console（dsh-boot 运维管理后台）开发约定

> **本文件是任何 coding agent 在本仓库动第一行代码前的必读文件。**
> 本仓库是 dsh-boot 的运维管理后台——**dsh-boot 平台自身的管理面，不是任何业务系统的后台**。

---

## 第一优先：需求防腐（04-需求防腐规范.md）

设计依据与防腐宪章：`/workspace/dsh-boot/analysis/ops-console/00-管理后台设计方案.md` 与 [04-需求防腐规范.md](../analysis/ops-console/04-需求防腐规范.md)。

**五条红线**（全文见宪章）：

1. **平台区零业务语义**：平台功能区不出现"本体""评测集""Golden NL-SQL""客户管理"等任何业务概念；
2. **业务功能唯一接入路径 = 扩展模块**（Extension Manifest 声明式注册），禁止硬编码；
3. **命名防腐**："审批""审计""会话""配额""DSR"为平台保留名，业务扩展不得撞名；
4. **依赖防腐**：**不得 import** 业务仓库（zhuge-data / keban-crm）任何模块——已验证的实现模式可以**复制**（提交说明标注来源），不得引用；
5. **验收防腐**：MVP 验收不依赖任何单一业务系统的功能。

**每个 PR 提交说明必须附防腐自查一行**：本次改动是否引入业务语义/业务依赖？（是 → 拒绝）

---

## 工程约定

- 继承 `/workspace/dsh-boot/dsh-boot/AGENTS.md`：契约测试先行、fail-closed、**不伪造通过**（只引用实测命令与真实退出码）；
- Node ≥ 22 + TypeScript strict；零自有数据库——**状态唯一事实源是平台控制面**；
- **防腐 CI**：`node tools/anti-corruption-check.mjs` 必须 exit 0（源码命中业务语义词即失败；示例/fixture 放 `fixtures/` 或 `examples/` 白名单目录）；
- 设计依据：`/workspace/dsh-boot/analysis/ops-console/00-管理后台设计方案.md`（00-04 系列）；
- 平台对接：dev 拓扑控制面 `http://127.0.0.1:7301`（`pnpm dev:up`，在 `/workspace/dsh-boot/dsh-boot` 执行）；SDK 消费 `packages/sdk` 生成物，不手写；
- 平台三种关系（零 packages 改动）：SDK 操作消费 + JWT+RBAC 复用 + WORM 审计写入。

---

## 提交前自检清单

- [ ] `tsc --noEmit`（或 vite build）exit 0
- [ ] `node tools/anti-corruption-check.mjs` exit 0
- [ ] 改动范围与需求一致，无越界文件
- [ ] 提交说明附防腐自查一行
