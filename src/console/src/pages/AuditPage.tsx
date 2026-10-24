import { useEffect, useMemo, useState } from 'react';
import {
  ACTION_CLASSES,
  ACTION_CLASS_LABEL,
  exportEvidencePackage,
  fetchAudit,
  type AuditEvent,
  type AuditQuery,
} from '../api/audit';
import { MOCK_AUDIT } from '../api/mock';
import { useApi } from '../hooks/useApi';
import { Badge } from '../ui/Badge';
import { DataSourceBadge, EmptyState, PageHeader } from '../ui/PageHeader';

const PAGE_SIZE = 10;

function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function defaultQuery(): AuditQuery {
  // 时间范围必选，默认最近 24h（02 §3.4 检索区）
  return { from: localInput(new Date(Date.now() - 86_400_000)), to: localInput(new Date()) };
}

/** 本页哈希链连续性复算：events 为最新在前，校验 events[i].prevHash === events[i-1].hash */
function verifyChain(events: AuditEvent[]): boolean {
  for (let i = 1; i < events.length; i++) {
    const prev = events[i - 1];
    const cur = events[i];
    if (cur.prevHash && prev.hash && cur.prevHash !== prev.hash) return false;
  }
  return true;
}

function filterEvents(events: AuditEvent[], q: AuditQuery): AuditEvent[] {
  return events.filter(
    (e) =>
      (!q.operator || e.operator.includes(q.operator)) &&
      (!q.actionClass || e.actionClass === q.actionClass) &&
      (!q.resource || e.resource.includes(q.resource)) &&
      (!q.outcome || e.outcome === q.outcome) &&
      (!q.from || e.at >= q.from) &&
      (!q.to || e.at <= q.to),
  );
}

/** 审计检索台 MVP-2（02 §3.4）：五元组过滤 + 审计事件表格 + 取证包导出 + 审计链完整性状态条 */
export function AuditPage() {
  const [draft, setDraft] = useState<AuditQuery>(defaultQuery);
  const [applied, setApplied] = useState<AuditQuery>(defaultQuery);
  const { state, retry } = useApi(() => fetchAudit(applied), MOCK_AUDIT);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [exportInfo, setExportInfo] = useState<{ kind: 'idle' | 'busy' | 'done' | 'failed'; message?: string }>({ kind: 'idle' });

  const events = state.kind === 'loading' ? [] : state.data.events;
  const filtered = useMemo(() => filterEvents(events, applied), [events, applied]);
  const chainOk = useMemo(() => verifyChain(events), [events]);
  const pageCount = Math.max(Math.ceil(filtered.length / PAGE_SIZE), 1);
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
    setExpanded(null);
  }, [applied]);

  const apply = () => {
    setApplied(draft);
    setPage(1);
    retry();
  };

  const runExport = async () => {
    if (state.kind !== 'live') return;
    setExportInfo({ kind: 'busy' });
    try {
      const { filename, bytes } = await exportEvidencePackage(applied);
      setExportInfo({ kind: 'done', message: `已下载 ${filename}（${bytes} 字节）；导出留痕由平台写入 WORM 审计` });
    } catch (e) {
      setExportInfo({ kind: 'failed', message: e instanceof Error ? e.message : '取证包导出失败' });
    }
  };

  if (state.kind === 'loading') {
    return (
      <div className="space-y-4">
        <PageHeader title="审计" />
        <div className="h-10 animate-pulse rounded-lg bg-app-surface-2" />
        <div className="h-64 animate-pulse rounded-lg bg-app-surface-2" />
      </div>
    );
  }

  const live = state.kind === 'live';

  return (
    <div className="space-y-4">
      <PageHeader
        title="审计"
        desc="WORM 哈希链轨迹检索 + 取证包导出（六类封闭审计集）"
        actions={<DataSourceBadge kind={live ? 'live' : 'mock'} detail={state.kind === 'mock' ? state.detail : undefined} onRetry={retry} />}
      />

      {/* 审计链完整性状态条：哈希链连续性 + 持久性边界如实标注（01-产品分析 §2.3 生产前提） */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-app-border bg-app-surface px-3 py-2.5">
        <Badge tone={chainOk ? 'success' : 'danger'} dot>
          哈希链连续性（本页复算）：{chainOk ? '连续 ✓' : '断裂'}
        </Badge>
        <span className="text-app-muted">
          事件总数 <span className="font-mono">{state.data.chain.total}</span>
        </span>
        {state.data.chain.headHash && (
          <span className="truncate font-mono text-xs text-app-muted" title={`链首哈希 ${state.data.chain.headHash}`}>
            链首 {state.data.chain.headHash}
          </span>
        )}
        <span className="w-full rounded border border-warning-border bg-warning-bg px-2 py-1 text-warning-fg">
          持久性边界：WORM 审计当前为内存态实现——进程重启后链数据失忆，取证包请及时导出归档（落盘改造完成前不得将平台内存数据误判为持久证据）。
        </span>
      </div>

      {/* 取证包导出（02 §3.4：范围确认 → 生成 → 下载 + 导出留痕；独立校验入口占位） */}
      <section className="rounded-lg border border-app-border bg-app-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold">取证包导出</h2>
          <Badge tone="neutral">范围：当前筛选（{filtered.length} 条）</Badge>
        </div>
        <p className="mt-1 text-app-muted">
          导出范围=当前五元组过滤条件；导出记录本身留痕进哈希链。审计写入通道故障时平台将拒绝相关动作（fail-closed）。
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={runExport}
            disabled={!live || exportInfo.kind === 'busy'}
            className="rounded bg-app-accent px-3 py-1.5 font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {exportInfo.kind === 'busy' ? '生成中…' : '生成并下载取证包'}
          </button>
          <button
            type="button"
            disabled
            title="独立校验入口在后续里程碑提供；当前可用时间线中 prevHash 逐条复算连续性"
            className="rounded border border-app-border px-3 py-1.5 text-app-muted disabled:cursor-not-allowed"
          >
            独立校验方法（占位）
          </button>
          {!live && (
            <span className="text-warning-fg">占位数据——导出需连接 ops-bff（不伪造取证包下载）。</span>
          )}
        </div>
        {exportInfo.message && (
          <p
            className={`mt-2 rounded border px-2 py-1.5 ${
              exportInfo.kind === 'failed'
                ? 'border-danger-border bg-danger-bg text-danger-fg'
                : 'border-success-border bg-success-bg text-success-fg'
            }`}
          >
            {exportInfo.message}
          </p>
        )}
      </section>

      {/* 五元组过滤表单：操作者/动作类型/资源/时间范围/结果 */}
      <form
        className="grid grid-cols-1 items-end gap-3 rounded-lg border border-app-border bg-app-surface p-4 md:grid-cols-3 xl:grid-cols-6"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <label className="block text-xs text-app-muted">
          操作者
          <input
            type="text"
            value={draft.operator ?? ''}
            onChange={(e) => setDraft({ ...draft, operator: e.target.value })}
            placeholder="如 ops-admin"
            className="mt-1 w-full rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-text"
          />
        </label>
        <label className="block text-xs text-app-muted">
          动作类型
          <select
            value={draft.actionClass ?? ''}
            onChange={(e) => setDraft({ ...draft, actionClass: e.target.value })}
            className="mt-1 w-full rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-text"
          >
            <option value="">全部</option>
            {ACTION_CLASSES.map((c) => (
              <option key={c} value={c}>
                {ACTION_CLASS_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-app-muted">
          资源
          <input
            type="text"
            value={draft.resource ?? ''}
            onChange={(e) => setDraft({ ...draft, resource: e.target.value })}
            placeholder="如 approvals/"
            className="mt-1 w-full rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-text"
          />
        </label>
        <label className="block text-xs text-app-muted">
          时间范围（起）
          <input
            type="datetime-local"
            value={draft.from ?? ''}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
            className="mt-1 w-full rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-text"
          />
        </label>
        <label className="block text-xs text-app-muted">
          时间范围（止）
          <input
            type="datetime-local"
            value={draft.to ?? ''}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
            className="mt-1 w-full rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-text"
          />
        </label>
        <label className="block text-xs text-app-muted">
          结果
          <select
            value={draft.outcome ?? ''}
            onChange={(e) => setDraft({ ...draft, outcome: e.target.value })}
            className="mt-1 w-full rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-text"
          >
            <option value="">全部</option>
            <option value="success">成功</option>
            <option value="denied">拒绝</option>
          </select>
        </label>
        <div className="flex gap-2 xl:col-span-6">
          <button type="submit" className="rounded bg-app-accent px-3 py-1.5 font-medium text-white hover:opacity-90">
            查询
          </button>
          <button
            type="button"
            onClick={() => {
              setDraft(defaultQuery());
              setApplied(defaultQuery());
              retry();
            }}
            className="rounded border border-app-border px-3 py-1.5 text-app-muted hover:bg-app-hover"
          >
            重置
          </button>
        </div>
      </form>

      {/* 审计事件表格：敏感字段脱敏展示 */}
      <section className="rounded-lg border border-app-border bg-app-surface">
        <header className="flex items-center justify-between border-b border-app-border px-3 py-2">
          <h2 className="text-sm font-semibold">审计事件时间线</h2>
          <Badge tone="neutral">
            {filtered.length} 条 / 共 {events.length} 条
          </Badge>
        </header>
        {pageItems.length === 0 ? (
          <div className="p-3">
            <EmptyState>所选五元组条件下无审计事件——调整过滤或扩大时间范围</EmptyState>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead>
                <tr className="border-b border-app-border text-xs text-app-muted">
                  <th className="px-3 py-2 font-medium">时间（UTC）</th>
                  <th className="px-3 py-2 font-medium">操作者</th>
                  <th className="px-3 py-2 font-medium">动作类型</th>
                  <th className="px-3 py-2 font-medium">资源</th>
                  <th className="px-3 py-2 font-medium">结果</th>
                  <th className="px-3 py-2 font-medium">哈希链</th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((e, i) => {
                  const open = expanded === e.id;
                  return (
                    <tr
                      key={e.id}
                      className={`cursor-pointer border-b border-app-border hover:bg-app-hover ${
                        i % 2 === 1 ? 'bg-app-surface-2' : ''
                      }`}
                      onClick={() => setExpanded(open ? null : e.id)}
                    >
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{e.at}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{e.operator}</td>
                      <td className="whitespace-nowrap px-3 py-2">{ACTION_CLASS_LABEL[e.actionClass] ?? e.actionClass}</td>
                      <td className="max-w-[220px] truncate px-3 py-2 font-mono text-xs" title={e.resource}>
                        {e.resource}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={e.outcome === 'success' ? 'success' : 'danger'} dot>
                          {e.outcome === 'success' ? '成功' : '拒绝'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-app-muted" title={open ? e.hash : `prevHash ${e.prevHash || '（链首）'}`}>
                        {open ? (
                          <div className="space-y-1">
                            <p>
                              本条 <span className="break-all">{e.hash}</span>
                            </p>
                            <p>
                              prevHash <span className="break-all">{e.prevHash || '（链首）'}</span>
                            </p>
                            {e.detail && (
                              <p className="whitespace-pre-wrap break-all">
                                {JSON.stringify(e.detail, null, 2)}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="block max-w-[220px] truncate">{e.hash}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-app-border px-3 py-2 text-xs text-app-muted">
          <span>点击行展开哈希与脱敏详情；脱敏字段以▮▮▮▮▮▮显示，完整值不落前端。</span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded border border-app-border px-2 py-0.5 hover:bg-app-hover disabled:opacity-40"
            >
              上一页
            </button>
            第 {page} / {pageCount} 页
            <button
              type="button"
              disabled={page >= pageCount}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-app-border px-2 py-0.5 hover:bg-app-hover disabled:opacity-40"
            >
              下一页
            </button>
          </span>
        </div>
      </section>
    </div>
  );
}
