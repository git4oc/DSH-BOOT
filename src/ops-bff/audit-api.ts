/**
 * 审计检索台 API（MVP-2 合规场景 P1，只读，零平台层改动）。
 *
 * 数据源（如实标注，不伪造）：ops-bff 进程内 WORM 审计链——平台 control-plane
 * WormAuditLog 模块同格式、同哈希链（t19 审计接线写入的管理动作事件）。
 * 平台控制面未暴露审计读 API：SDK 34 操作无审计检索操作（生成物不手写），
 * dev 桩亦无审计路由——平台侧审计链读取需平台层改动（本任务零平台层改动），
 * 当前仅本进程链可检索；响应体 source 字段如实标注该边界。
 *
 * - 检索：按五元组审计键过滤（操作者 agentId / 动作类型 auditClass / 资源 rawName /
 *   租户 tenantId / 时间范围 atFrom~atTo）；"结果"维度由哈希链重算承载
 *   （fail-closed 口径下仅成功入链事件存在——记不下即拒绝，失败不入链）；
 * - 取证包：JSON/CSV 导出，含审计链完整性元数据（事件数/链头哈希/链重算结果），
 *   响应头 Content-Disposition 触发下载（01-产品分析.md §2.3 P1）；
 * - 完整性：平台 WormAuditLog.exportForensicsPack().verify() 哈希链重算 +
 *   WORM 内存态持久性边界**如实标注**（00-管理后台设计方案.md §10 风险 2：
 *   内存态证据，进程重启失忆，导出请及时归档）。
 */
import type { AuditEvent, WormAuditLog } from "../../../dsh-boot/packages/control-plane/src/session-ops/session-ops.ts";

/** 审计检索过滤（五元组审计键 + 时间范围）。 */
export interface AuditSearchFilters {
  /** 操作者（审计键 agentId）。 */
  readonly agentId?: string;
  /** 动作类型（六类封闭集内，如 approval / policy-change）。 */
  readonly auditClass?: string;
  /** 资源（rawName，如 approvals/<id>/decide）。 */
  readonly rawName?: string;
  /** 租户（tenantId）。 */
  readonly tenantId?: string;
  /** 时间范围起（epoch ms，含）。 */
  readonly atFrom?: number;
  /** 时间范围止（epoch ms，含）。 */
  readonly atTo?: number;
}

/** 检索结果事件视图（链内序号 + 平台审计事件 + WORM 链哈希）。 */
export interface AuditEventView {
  readonly index: number;
  readonly event: AuditEvent;
  readonly hash: string;
}

/** 审计链完整性状态（00-管理后台设计方案.md §10 风险 2：内存态边界如实标注）。 */
export interface AuditIntegrity {
  /** 哈希链重算连续（平台 verify()：逐条 sha256(previous|event) 重算比对）。 */
  readonly continuous: boolean;
  /** 链内事件数。 */
  readonly events: number;
  /** 链头哈希（空链为 GENESIS）。 */
  readonly headHash: string;
  /** WORM 当前为内存实现——持久性边界如实标注，恒为 false（不误导运维）。 */
  readonly persisted: false;
  /** 内存态边界提示（导出请及时归档）。 */
  readonly note: string;
}

/** 完整性状态（哈希链重算 + 内存态边界如实标注）。 */
export function auditIntegrity(log: WormAuditLog): AuditIntegrity {
  const pack = log.exportForensicsPack();
  const headHash = pack.hashes.length > 0 ? (pack.hashes[pack.hashes.length - 1] ?? "GENESIS") : "GENESIS";
  return {
    continuous: pack.verify(),
    events: pack.events.length,
    headHash,
    persisted: false,
    note: "WORM 审计为内存态实现，进程重启失忆（00-管理后台设计方案.md §10 风险 2）——内存态证据，导出请及时归档。",
  };
}

/**
 * 审计事件检索：按五元组审计键过滤进程内 WORM 链。
 * 只读；链完整性由 integrity.continuous 承载（哈希链重算）。
 */
export function searchAuditEvents(
  log: WormAuditLog,
  filters: AuditSearchFilters,
): { events: AuditEventView[]; total: number; integrity: AuditIntegrity } {
  const pack = log.exportForensicsPack();
  const views: AuditEventView[] = [];
  pack.events.forEach((event, index) => {
    if (filters.agentId !== undefined && event.agentId !== filters.agentId) return;
    if (filters.auditClass !== undefined && event.auditClass !== filters.auditClass) return;
    if (filters.rawName !== undefined && event.rawName !== filters.rawName) return;
    if (filters.tenantId !== undefined && event.tenantId !== filters.tenantId) return;
    if (filters.atFrom !== undefined && event.at < filters.atFrom) return;
    if (filters.atTo !== undefined && event.at > filters.atTo) return;
    views.push({
      index,
      event,
      hash: pack.hashes[index] ?? "",
    });
  });
  return { events: views, total: views.length, integrity: auditIntegrity(log) };
}

/** CSV 字段最小转义（含逗号/引号/换行时双引号包裹）。 */
function csvField(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

const CSV_COLUMNS = ["index", "hash", "auditClass", "tenantId", "isolationGroupId", "workspaceId", "agentId", "serverName", "rawName", "at"] as const;

/** 取证包 CSV 序列化（表头 + 逐事件行；完整性元数据由调用方附在响应头/JSON 元数据）。 */
export function forensicsCsv(events: readonly AuditEventView[]): string {
  const lines: string[] = [CSV_COLUMNS.join(",")];
  for (const view of events) {
    const e = view.event;
    const row = [String(view.index), view.hash, e.auditClass, e.tenantId, e.isolationGroupId, e.workspaceId, e.agentId, e.serverName, e.rawName, String(e.at)];
    lines.push(row.map(csvField).join(","));
  }
  return `${lines.join("\n")}\n`;
}
