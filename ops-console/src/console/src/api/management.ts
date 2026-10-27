// 管理后台 MVP-4/5 页面取数（BFF 路由见 src/ops-bff/server.ts）。
// fail-closed：非 2xx 抛 ApiError（detail 为 BFF 如实标注的缺能力/环境差异说明）。
import { fetchJson } from './client';

export interface SessionIndexEntry {
  agentId: string;
  tenantId: string;
  isolationGroupId: string;
  workspaceId: string;
  events: number;
  lastAt: number;
  lastClass: string;
}

export interface SessionIndexPage {
  source: 'platform-api' | 'self-built-index-from-audit';
  total: number;
  page: number;
  pageSize: number;
  /** 双形状：平台源为 openapi Session[]（sessionId/workspaceId/...），自建索引为聚合条目——前端防御渲染。 */
  sessions: unknown[];
}

/** 会话索引：atFrom/atTo（epoch ms）必填（BFF 400 TIMERANGE_REQUIRED）。 */
export function fetchSessions(atFrom: number, atTo: number, page = 1, pageSize = 20): Promise<SessionIndexPage> {
  return fetchJson<SessionIndexPage>(`/sessions?atFrom=${atFrom}&atTo=${atTo}&page=${page}&pageSize=${pageSize}`);
}

export interface GateStatusView {
  gate: string;
  verdict: string;
  at: string;
  evidenceAvailable: boolean;
  evidencePath: string;
}

export function fetchUpgradeGates(): Promise<{ gates: GateStatusView[]; source: string }> {
  return fetchJson<{ gates: GateStatusView[]; source: string }>('/upgrade-gates');
}

export function fetchQuota(): Promise<unknown> {
  return fetchJson<unknown>('/quota');
}

export function fetchDomainPool(): Promise<unknown> {
  return fetchJson<unknown>('/domain-pool');
}

export function fetchDsr(): Promise<unknown> {
  return fetchJson<unknown>('/dsr');
}

export function fetchDegradation(): Promise<unknown> {
  return fetchJson<unknown>('/degradation');
}
