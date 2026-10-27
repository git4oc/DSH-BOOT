import { fetchSessions, type SessionIndexEntry } from '../api/management';
import { ApiError } from '../api/client';
import { useApi } from '../hooks/useApi';
import { DataSourceBadge, EmptyState, PageHeader } from '../ui/PageHeader';

interface SessionsView {
  source: string;
  total: number;
  page: number;
  pageSize: number;
  sessions: unknown[];
  detail?: string;
}

function empty(): SessionsView {
  return { source: 'self-built-index-from-audit', total: 0, page: 1, pageSize: 20, sessions: [] };
}

async function load(): Promise<SessionsView> {
  // 必选时间范围：默认最近 24h（02 §3.2 红线：会话检索必选时间范围）。
  const atTo = Date.now();
  const atFrom = atTo - 24 * 60 * 60 * 1000;
  try {
    return await fetchSessions(atFrom, atTo);
  } catch (error) {
    const view = empty();
    view.detail = error instanceof ApiError || error instanceof Error ? error.message : String(error);
    return view;
  }
}

/** 平台会话形状（openapi Session：sessionId/workspaceId/presetId/status/createdAt）。 */
interface PlatformSession {
  sessionId?: unknown;
  workspaceId?: unknown;
  presetId?: unknown;
  status?: unknown;
  createdAt?: unknown;
}

function isPlatformSession(s: unknown): s is PlatformSession {
  return typeof s === 'object' && s !== null && 'sessionId' in s;
}

/** 会话浏览器（MVP-1 范围）：自建会话索引 + 服务端分页 + 必选时间范围（02 §3.2）。
 *  双形状防御渲染：平台源显示 Session 字段，自建索引显示聚合字段——任一形状异常都不白屏。 */
export function SessionsPage() {
  const { state, retry } = useApi(load, empty());
  const loading = state.kind === 'loading';
  const data = state.kind === 'loading' ? empty() : state.data;
  const detail = state.kind === 'mock' ? state.detail : undefined;
  const rows = Array.isArray(data.sessions) ? data.sessions : [];
  const platformSource = data.source === 'platform-api';

  return (
    <div className="space-y-4">
      <PageHeader
        title="会话"
        desc="会话浏览器——自建索引（审计事件聚合），平台 /v1/sessions 可用时自动切换权威数据源"
        actions={<DataSourceBadge kind={state.kind === 'loading' ? 'loading' : state.kind === 'live' ? 'live' : 'mock'} onRetry={retry} />}
      />

      {!loading && detail !== undefined && (
        <div className="rounded-lg border border-app-border bg-app-surface p-4 text-sm text-app-muted">
          <p className="font-semibold text-app-fg">数据源说明（fail-closed 如实标注）</p>
          <p className="mt-1">{detail}</p>
        </div>
      )}

      {loading ? (
        <div className="h-40 animate-pulse rounded-lg bg-app-surface-2" />
      ) : rows.length === 0 ? (
        <EmptyState>
          {platformSource
            ? '平台会话列表为空——在业务系统创建会话后此处出现。'
            : '当前时间范围内（最近 24h）没有会话索引条目——审计事件按 tenantId + isolationGroupId + agentId 聚合。'}
        </EmptyState>
      ) : platformSource ? (
        <div className="overflow-x-auto rounded-lg border border-app-border bg-app-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-app-border text-xs text-app-muted">
              <tr>
                <th className="px-3 py-2">会话 ID</th>
                <th className="px-3 py-2">工作区</th>
                <th className="px-3 py-2">预设</th>
                <th className="px-3 py-2">状态</th>
                <th className="px-3 py-2">创建时间</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s, i) => {
                const ps = isPlatformSession(s) ? s : {};
                return (
                  <tr key={String(ps.sessionId ?? i)} className="border-b border-app-border last:border-0">
                    <td className="px-3 py-2 font-mono text-xs">{String(ps.sessionId ?? '—')}</td>
                    <td className="px-3 py-2">{String(ps.workspaceId ?? '—')}</td>
                    <td className="px-3 py-2">{String(ps.presetId ?? '—')}</td>
                    <td className="px-3 py-2">{String(ps.status ?? '—')}</td>
                    <td className="px-3 py-2 text-xs text-app-muted">{String(ps.createdAt ?? '—')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-app-border bg-app-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-app-border text-xs text-app-muted">
              <tr>
                <th className="px-3 py-2">Agent</th>
                <th className="px-3 py-2">租户</th>
                <th className="px-3 py-2">隔离组</th>
                <th className="px-3 py-2">事件数</th>
                <th className="px-3 py-2">最近动作</th>
                <th className="px-3 py-2">最近活动</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((entry, i) => {
                const s = entry as SessionIndexEntry;
                return (
                  <tr key={`${s.tenantId}|${s.isolationGroupId}|${s.agentId}|${i}`} className="border-b border-app-border last:border-0">
                    <td className="px-3 py-2 font-mono text-xs">{String(s.agentId ?? '—')}</td>
                    <td className="px-3 py-2">{String(s.tenantId ?? '—')}</td>
                    <td className="px-3 py-2">{String(s.isolationGroupId ?? '—')}</td>
                    <td className="px-3 py-2">{String(s.events ?? '—')}</td>
                    <td className="px-3 py-2">{String(s.lastClass ?? '—')}</td>
                    <td className="px-3 py-2 text-xs text-app-muted">
                      {typeof s.lastAt === 'number' ? new Date(s.lastAt).toISOString() : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-app-muted">
        数据源：{data.source} · 共 {data.total} 条 · 第 {data.page} 页（每页 {data.pageSize} 条）
        {platformSource ? '——平台权威会话数据源。' : '——自建索引基于管理审计事件聚合，非平台权威会话数据源（平台 /v1/sessions 可用时自动切换）。'}
      </p>
    </div>
  );
}
