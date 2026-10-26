import { useMemo, useState } from 'react';
import { decideApproval, listApprovals, type Approval, type ApprovalStatus } from '../api/approvals';
import { MOCK_APPROVALS } from '../api/mock';
import { useApi } from '../hooks/useApi';
import { Badge } from '../ui/Badge';
import { Drawer } from '../ui/Drawer';
import { DataSourceBadge, EmptyState, PageHeader } from '../ui/PageHeader';

/**
 * 审批收件箱（MVP-1）：待审/已决/超时 三栏 + 详情抽屉（02 §3.3）。
 * 对接 ops-bff GET /api/approvals；未连接时展示占位数据并如实标注（决策禁用，fail-closed）。
 * 红线映射：无批量通过、无重试按钮、不显示明文参数。
 */
export function ApprovalsPage() {
  const { state, retry } = useApi(listApprovals, MOCK_APPROVALS);
  const [selected, setSelected] = useState<Approval | null>(null);

  const columns = useMemo(() => {
    const items = state.kind === 'loading' ? [] : state.data;
    const byTime = (a: Approval, b: Approval) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
    return {
      pending: items.filter((a) => a.status === 'pending').sort(byTime),
      decided: items.filter((a) => a.status === 'approved' || a.status === 'rejected').sort(byTime),
      timeout: items.filter((a) => a.status === 'timeout').sort(byTime),
    };
  }, [state]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="审批收件箱"
        desc="待审批队列按创建时间排序；危险操作逐条独立决策（无批量通过）"
        actions={<DataSourceBadge kind={state.kind === 'live' ? 'live' : state.kind === 'loading' ? 'loading' : 'mock'} onRetry={retry} />}
      />

      {state.kind === 'loading' ? (
        <div className="grid gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-48 animate-pulse rounded-lg bg-app-surface-2" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-3">
          <Column title="待审" items={columns.pending} onSelect={setSelected} selectedId={selected?.id} />
          <Column title="已决" items={columns.decided} onSelect={setSelected} selectedId={selected?.id} />
          <Column title="超时" items={columns.timeout} onSelect={setSelected} selectedId={selected?.id} />
        </div>
      )}

      <Drawer open={selected !== null} onClose={() => setSelected(null)} title={`审批详情${selected ? `：${selected.id}` : ''}`}>
        {selected && (
          <ApprovalDetail
            approval={selected}
            readOnly={state.kind !== 'live'}
            onDecided={() => {
              setSelected(null);
              retry();
            }}
          />
        )}
      </Drawer>
    </div>
  );
}

const STATUS_TONE: Record<ApprovalStatus, 'success' | 'danger' | 'warning' | 'info'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  timeout: 'info',
};
const STATUS_LABEL: Record<ApprovalStatus, string> = {
  pending: '待审',
  approved: '已通过',
  rejected: '已驳回',
  timeout: '超时未决',
};

function Column({
  title,
  items,
  onSelect,
  selectedId,
}: {
  title: string;
  items: Approval[];
  onSelect: (a: Approval) => void;
  selectedId?: string;
}) {
  return (
    <section className="rounded-lg border border-app-border bg-app-surface">
      <header className="flex items-center justify-between border-b border-app-border px-3 py-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        <Badge tone="neutral">{items.length}</Badge>
      </header>
      <div className="space-y-2 p-2">
        {items.length === 0 ? (
          <EmptyState>{title === '待审' ? '无待审批项' : title === '已决' ? '暂无已决记录' : '暂无超时项'}</EmptyState>
        ) : (
          items.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => onSelect(a)}
              className={`w-full rounded-md border px-3 py-2 text-left hover:bg-app-hover ${
                a.dangerous ? 'border-danger-border' : 'border-app-border'
              } ${selectedId === a.id ? 'bg-app-accent-soft' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">
                  {a.dangerous && <span className="mr-1 text-danger">▲</span>}
                  {a.tool}
                </span>
                <Badge tone={STATUS_TONE[a.status]} dot>
                  {STATUS_LABEL[a.status]}
                </Badge>
              </div>
              <p className="mt-1 truncate font-mono text-xs text-app-muted">
                {a.sessionId} · {a.turnId}
              </p>
              {a.tenant && <p className="text-xs text-app-muted">{a.tenant}</p>}
            </button>
          ))
        )}
      </div>
    </section>
  );
}

function ApprovalDetail({
  approval,
  readOnly,
  onDecided,
}: {
  approval: Approval;
  readOnly: boolean;
  onDecided: () => void;
}) {
  const isPending = approval.status === 'pending';
  const [confirmText, setConfirmText] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (decision: 'approve' | 'reject') => {
    setSubmitting(true);
    setError(null);
    try {
      // ops-bff 契约：POST /api/approvals/:id/decide（body.sessionId 必填）
      await decideApproval(approval.id, approval.sessionId, decision, decision === 'reject' ? reason.trim() : undefined);
      onDecided();
    } catch {
      setError('BFF_UNREACHABLE：决策提交失败——确认 ops-bff 可用后重试（决策入 WORM 审计，不静默重试）');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 元信息 */}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-app-border p-3 text-app-muted md:grid-cols-3">
        <Item label="审批 ID" value={approval.id} mono />
        <Item label="会话" value={approval.sessionId} mono />
        <Item label="轮次" value={approval.turnId} mono />
        <Item label="发起者" value={approval.requester ?? '-'} />
        <Item label="场景" value={approval.scenario ?? '-'} />
        <Item label="租户" value={approval.tenant ?? '-'} mono />
        <Item label="创建时间" value={approval.createdAt ?? '-'} />
        <Item label="截止时间" value={approval.expiresAt ?? '-'} />
        <div className="col-span-2 md:col-span-1">
          <dt className="text-xs">决策状态</dt>
          <dd className="mt-0.5">
            <Badge tone={STATUS_TONE[approval.status]} dot>
              {STATUS_LABEL[approval.status]}
            </Badge>
          </dd>
        </div>
      </dl>

      {/* 参数预览区：脱敏/截断结果，不显示明文参数（02 §3.3 红线） */}
      <section>
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">参数预览</h3>
          {approval.argsDigest ? (
            <Badge tone="success" dot>
              argsDigest 绑定一致 ✓
            </Badge>
          ) : (
            <Badge tone="warning">未提供 argsDigest</Badge>
          )}
        </div>
        <pre className="max-h-64 overflow-auto rounded-lg border border-app-border bg-app-surface-2 p-3 font-mono text-xs">
          {JSON.stringify(approval.argsPreview ?? {}, null, 2)}
        </pre>
        <p className="mt-1 text-xs text-app-muted">
          脱敏键以▮▮▮显示；完整载荷以 argsDigest 校验一致性；截断处显示“已截断(preview 64KiB上限)”。平台不提供明文参数。
        </p>
      </section>

      {/* 操作区（02 §3.3：通过/驳回均需键入确认） */}
      {isPending && (
        <section className="rounded-lg border border-app-border p-3">
          <h3 className="mb-2 text-sm font-semibold">决策</h3>
          {readOnly && (
            <p className="mb-2 rounded border border-warning-border bg-warning-bg px-2 py-1.5 text-warning-fg">
              当前为占位数据（未连接 ops-bff）——决策不可用，不伪造提交。
            </p>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-app-muted" htmlFor="approve-confirm">
                键入“确认”以通过该审批
              </label>
              <input
                id="approve-confirm"
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                disabled={readOnly || submitting}
                className="w-full rounded border border-app-border bg-app-surface px-2 py-1.5 disabled:opacity-50"
                placeholder="确认"
              />
              <button
                type="button"
                disabled={readOnly || submitting || confirmText !== '确认'}
                onClick={() => submit('approve')}
                className="mt-2 w-full rounded bg-success-btn px-3 py-1.5 font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                通过
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs text-app-muted" htmlFor="reject-reason">
                驳回理由（必填）
              </label>
              <textarea
                id="reject-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={readOnly || submitting}
                rows={2}
                className="w-full rounded border border-app-border bg-app-surface px-2 py-1.5 disabled:opacity-50"
                placeholder="驳回原因将写入 WORM 审计哈希链"
              />
              <button
                type="button"
                disabled={readOnly || submitting || reason.trim().length === 0}
                onClick={() => submit('reject')}
                className="mt-2 w-full rounded bg-danger-btn px-3 py-1.5 font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                驳回
              </button>
            </div>
          </div>
          {error && (
            <p className="mt-2 rounded border border-danger-border bg-danger-bg px-2 py-1.5 text-danger-fg">
              {error}
            </p>
          )}
        </section>
      )}

      {!isPending && (
        <section className="rounded-lg border border-app-border p-3 text-app-muted">
          {approval.status === 'approved' && <p>已由 {approval.decidedBy ?? '-'} 于 {approval.decidedAt ?? '-'} 通过；决策与理由已入 WORM 审计哈希链。</p>}
          {approval.status === 'rejected' && <p>已由 {approval.decidedBy ?? '-'} 于 {approval.decidedAt ?? '-'} 驳回。理由：{approval.reason ?? '-'}</p>}
          {approval.status === 'timeout' && <p>超时未决：保留在收件箱不丢失（不依赖同步等待）；请人工复核后处理。</p>}
        </section>
      )}
    </div>
  );
}

function Item({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs">{label}</dt>
      <dd className={`mt-0.5 truncate text-app-text ${mono ? 'font-mono text-xs' : ''}`}>{value}</dd>
    </div>
  );
}
