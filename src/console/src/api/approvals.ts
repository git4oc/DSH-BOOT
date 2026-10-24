import { fetchJson, postJson } from './client';

/** 审批单状态：待审 / 已通过 / 已驳回 / 超时未决（超时保持 pending 语义，不丢失） */
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'timeout';

export interface Approval {
  id: string;
  sessionId: string;
  turnId: string;
  tool: string;
  tenant?: string;
  scenario?: string;
  requester?: string;
  dangerous?: boolean;
  status: ApprovalStatus;
  /** 参数通道输出的脱敏/截断摘要（平台不提供明文参数） */
  argsPreview?: unknown;
  argsDigest?: string;
  createdAt?: string;
  expiresAt?: string;
  decidedAt?: string;
  decidedBy?: string;
  reason?: string;
}

const STATUSES: ApprovalStatus[] = ['pending', 'approved', 'rejected', 'timeout'];

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

/** 防御式归一：兼容 t19 ops-bff 并行实现期的字段命名差异（approvalId/session 等） */
export function normalizeApproval(raw: unknown, index = 0): Approval {
  const r = asRecord(raw) ?? {};
  const statusRaw = str(r.status, 'pending');
  const status: ApprovalStatus = STATUSES.includes(statusRaw as ApprovalStatus)
    ? (statusRaw as ApprovalStatus)
    : 'pending';
  return {
    id: str(r.id) || str(r.approvalId) || `approval-${index}`,
    sessionId: str(r.sessionId) || str(r.session) || '-',
    turnId: str(r.turnId) || str(r.turn) || '-',
    tool: str(r.tool) || str(r.toolName) || '-',
    tenant: str(r.tenant) || undefined,
    scenario: str(r.scenario) || undefined,
    requester: str(r.requester) || undefined,
    dangerous: r.dangerous === true,
    status,
    argsPreview: r.argsPreview ?? r.args ?? undefined,
    argsDigest: str(r.argsDigest) || undefined,
    createdAt: str(r.createdAt) || undefined,
    expiresAt: str(r.expiresAt) || undefined,
    decidedAt: str(r.decidedAt) || undefined,
    decidedBy: str(r.decidedBy) || undefined,
    reason: str(r.reason) || undefined,
  };
}

/** GET /api/approvals —— 兼容数组 / {items} / {approvals} / {data} 四种返回形态 */
export async function listApprovals(): Promise<Approval[]> {
  const body = await fetchJson<unknown>('/approvals');
  const r = asRecord(body);
  const list: unknown[] = Array.isArray(body)
    ? body
    : Array.isArray(r?.items)
      ? (r.items as unknown[])
      : Array.isArray(r?.approvals)
        ? (r.approvals as unknown[])
        : Array.isArray(r?.data)
          ? (r.data as unknown[])
          : [];
  return list.map(normalizeApproval);
}

/** POST /api/approvals/{id}/decision —— �条独立决策（平台禁跨 callId 授权复用，无批量操作） */
export async function decideApproval(
  id: string,
  sessionId: string,
  decision: 'approve' | 'reject',
  reason?: string,
): Promise<void> {
  // ops-bff 契约：POST /api/approvals/:id/decide（body.sessionId 必填，decideApproval 路径需 (sessionId, approvalId)）
  await postJson(`/approvals/${encodeURIComponent(id)}/decide`, { decision, reason, sessionId });
}
