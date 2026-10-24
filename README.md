# ops-console —— dsh-boot 运维管理后台

平台控制面 API 之上的**统一管理框架 + 业务扩展座舱**。

- **定位**：dsh-boot 平台自身的管理面（第三个业务系统层交付物，packages 一行不动）
- **设计方案**：[../analysis/ops-console/00-管理后台设计方案.md](../analysis/ops-console/00-管理后台设计方案.md)（00-04 系列：产品分析 / 信息架构与交互 / 技术架构 / 需求防腐规范）
- **防腐宪章**：[04-需求防腐规范.md](../analysis/ops-console/04-需求防腐规范.md)——本仓库 `AGENTS.md` 第一优先约定
- **架构**：ops-console SPA + ops-bff（无状态 BFF）+ 扩展注册中心
- **MVP-1**：只读巡检 + 审批收件箱（导航预留业务扩展分组位）

## 快速开始

```bash
pnpm install
node tools/anti-corruption-check.mjs   # 防腐 CI 检查（必须 exit 0）
```

## 仓库结构

```
ops-console/
├─ AGENTS.md        # 开发约定（防腐宪章第一优先）
├─ tools/           # 零依赖工程脚本（防腐 CI 检查）
└─ src/
   ├─ ops-bff/      # 无状态 BFF：JWT gate · SDK 聚合 · 扩展注册中心 · 审批收件箱 API
   ├─ console/      # 运维 SPA：Tailwind 响应式 · 亮/暗/跟随系统主题 · 9+1 导航
   └─ extensions/   # 扩展 fixtures（白名单目录，防腐检查豁免）
```
