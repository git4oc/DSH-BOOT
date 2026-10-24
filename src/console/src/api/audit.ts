import { API_BASE, ApiError, authHeaders } from './client';
import { fetchJson } from './client';

/** 审计事件（平台六类封闭集，见 03-技术架构.md F5；本页不新增审计类） */
export type AuditActionClass =
  | 'approval'
  | 'tool-verdict'
  | 'credential-exception'
  | 'policy-change'
  | 'allowlist-register-denied'
  | 'domain-gate';

export const ACTION_CLASSES: AuditActionClass[] = [
  'approval',
  'tool-verdict',
  'credential-exception',
  'policy-change',
  'allowlist-register-denied',
  'domain-gate',
];

export const ACTION_CLASS_LABEL: Record<AuditActionClass, string> = {
  approval: '审批',
  'tool-verdict': '工具裁决',
  'credential-exception': '凭证例外',
  'policy-change': '策略变更',
  'allowlist-register-denied': '白名单注册被拒',
  'domain-gate': '域门禁',
};

export type AuditOutcome = 'success' | 'denied';

export interface AuditEvent {
  id: string;
  /** ISO 时间 */
  at: string;
  operator: string;
  actionClass: AuditActionClass;
  resource: string;
  summary: string;
  outcome: AuditOutcome;
  /** 敏感字段脱敏后的详情（完整值不落前端） */
  detail?: Record<string, unknown>;
  /** 本条哈希（WORM 哈希链） */
  hash: string;
  /** 上一条哈希（可逐条复算连续性） */
  prevHash: string;
}

export interface ChainStatus {
  total: number;
  headHash?: string;
}

export interface AuditData {
  events: AuditEvent[]; // 最新在前
  chain: ChainStatus;
}

/** 五元组过滤（任务契约）：操作者/动作类型/资源/时间范围/结果 */
export interface AuditQuery {
  operator?: string;
  actionClass?: string;
  resource?: string;
  from?: string;
  to?: string;
  outcome?: string;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

const CLASSES: string[] = ACTION_CLASSES;

function normalizeEvent(raw: unknown, index: number): AuditEvent {
  const r = asRecord(raw) ?? {};
  const classRaw = str(r.actionClass) || str(r.auditClass) || 'policy-change';
  const outcomeRaw = str(r.outcome) || str(r.result);
  return {
    id: str(r.id) || `audit-${index}`,
    at: str(r.at) || str(r.time) || '-',
    operator: str(r.operator) || str(r.agentId) || str(r.actor) || '-',
    actionClass: (CLASSES.includes(classRaw) ? classRaw : 'policy-change') as AuditActionClass,
    resource: str(r.resource) || str(r.rawName) || '-',
    summary: str(r.summary) || str(r.rawName) || '-',
    outcome: outcomeRaw === 'denied' || outcomeRaw === '拒绝' ? 'denied' : 'success',
    detail: asRecord(r.detail) ?? undefined,
    hash: str(r.hash) || '-',
    prevHash: str(r.prevHash) || '',
  };
}

function normalizeAudit(raw: unknown): AuditData {
  const r = asRecord(raw) ?? {};
  const list: unknown[] = Array.isArray(r.events)
    ? (r.events as unknown[])
    : Array.isArray(raw)
      ? (raw as unknown[])
      : Array.isArray(r.items)
        ? (r.items as unknown[])
        : [];
  const chain = asRecord(r.chain) ?? {};
  return {
    events: list.map(normalizeEvent),
    chain: {
      total: typeof chain.total === 'number' ? chain.total : list.length,
      headHash: str(chain.headHash) || str(chain.head) || undefined,
    },
  };
}

/** GET /api/audit：五元组过滤参数已按契约下发；返回形态防御式归一 */
export async function fetchAudit(query: AuditQuery): Promise<AuditData> {
  const params = new URLSearchParams();
  if (query.operator) params.set('operator', query.operator);
  if (query.actionClass) params.set('actionClass', query.actionClass);
  if (query.resource) params.set('resource', query.resource);
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.outcome) params.set('outcome', query.outcome);
  const qs = params.toString();
  const raw = await fetchJson<unknown>(`/audit${qs ? `?${qs}` : ''}`);
  return normalizeAudit(raw);
}

/**
 * GET /api/audit/export：取证包下载流（Content-Disposition）。
 * 不伪造：非 2xx 或无下载流即抛错，由页面如实呈现失败（重试由人触发）。
 */
export async function exportEvidencePackage(query: AuditQuery, timeoutMs = 30000): Promise<{ filename: string; bytes: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const params = new URLSearchParams();
    if (query.operator) params.set('operator', query.operator);
    if (query.actionClass) params.set('actionClass', query.actionClass);
    if (query.resource) params.set('resource', query.resource);
    if (query.from) params.set('from', query.from);
    if (query.to) params.set('to', query.to);
    if (query.outcome) params.set('outcome', query.outcome);
    const qs = params.toString();
    const res = await fetch(`${API_BASE}/audit/export${qs ? `?${qs}` : ''}`, {
      headers: { Accept: 'application/octet-stream', ...authHeaders() },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new ApiError(res.status, `HTTP_${res.status}`, `取证包导出失败：HTTP ${res.status}`);
    }
    const disposition = res.headers.get('content-disposition') ?? '';
    const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
    const filename = match ? decodeURIComponent(match[1].replace(/"/g, '')) : `evidence-package-${Date.now()}.json`;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { filename, bytes: blob.size };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, 'BFF_UNREACHABLE', '取证包导出失败：ops-bff 不可达（未启动或网络异常）');
  } finally {
    clearTimeout(timer);
  }
}
