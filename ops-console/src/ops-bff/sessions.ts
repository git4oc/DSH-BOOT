/**
 * 自建会话索引（00-管理后台设计方案.md §8 MVP-1 前置工程）。
 *
 * - 平台 /v1/sessions 优先（SDK 契约路径）；dev 拓扑桩上不可用（fail-closed 如实标注）；
 * - 回退：基于管理审计事件聚合的会话视图（self-built index，按
 *   tenantId + isolationGroupId + agentId 聚合）——数据源如实标注
 *   "自建索引（审计事件聚合）"，非平台权威会话数据源；
 * - 服务端分页 + 必选时间范围（02-信息架构与交互设计.md §3.2 红线）。
 */
import { searchAuditEvents, type AuditSearchFilters } from "./audit-api.ts";
import type { WormAuditLog } from "../../../packages/control-plane/src/session-ops/session-ops.ts";

/** 会话索引条目（聚合视图：一个 agentId + 租户/隔离组 = 一条）。 */
export interface SessionIndexEntry {
  readonly agentId: string;
  readonly tenantId: string;
  readonly isolationGroupId: string;
  readonly workspaceId: string;
  /** 该 Agent 名下审计事件数。 */
  readonly events: number;
  /** 最近活动时间（epoch ms）。 */
  readonly lastAt: number;
  /** 最近动作类型。 */
  readonly lastClass: string;
}

/** 会话索引聚合结果（服务端分页）。 */
export interface SessionIndexPage {
  readonly source: "self-built-index-from-audit";
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly sessions: readonly SessionIndexEntry[];
}

/** 从管理审计事件聚合会话索引：按 tenantId+isolationGroupId+agentId 分组，lastAt 倒序，服务端分页。 */
export function buildSessionIndex(
  log: WormAuditLog,
  filters: { atFrom: number; atTo: number; page: number; pageSize: number },
): SessionIndexPage {
  const search: AuditSearchFilters = { atFrom: filters.atFrom, atTo: filters.atTo };
  const { events } = searchAuditEvents(log, search);
  const grouped = new Map<string, SessionIndexEntry>();
  for (const { event } of events) {
    const key = `${event.tenantId}|${event.isolationGroupId}|${event.agentId}`;
    const existing = grouped.get(key);
    if (existing === undefined) {
      grouped.set(key, {
        agentId: event.agentId,
        tenantId: event.tenantId,
        isolationGroupId: event.isolationGroupId,
        workspaceId: event.workspaceId,
        events: 1,
        lastAt: event.at,
        lastClass: event.auditClass,
      });
      continue;
    }
    if (event.at >= existing.lastAt) {
      grouped.set(key, { ...existing, events: existing.events + 1, lastAt: event.at, lastClass: event.auditClass });
      continue;
    }
    grouped.set(key, { ...existing, events: existing.events + 1 });
  }
  const all = [...grouped.values()].sort((a, b) => b.lastAt - a.lastAt);
  const start = (filters.page - 1) * filters.pageSize;
  return {
    source: "self-built-index-from-audit",
    total: all.length,
    page: filters.page,
    pageSize: filters.pageSize,
    sessions: all.slice(start, start + filters.pageSize),
  };
}
