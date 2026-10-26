import { useState } from 'react';
import { MOCK_OVERVIEW } from '../api/mock';
import { fetchOverview, type EventItem, type TenantToken } from '../api/overview';
import { useApi } from '../hooks/useApi';
import { Badge } from '../ui/Badge';
import { DataSourceBadge, EmptyState, PageHeader } from '../ui/PageHeader';
import { useRouter } from '../router';

const EVENT_TONE = { alert: 'danger', audit: 'info', drift: 'warning', removal: 'neutral' } as const;
const EVENT_LABEL = { alert: '告警', audit: '审计', drift: '连接器漂移', removal: '域摘除' } as const;
type EventFilter = 'all' | keyof typeof EVENT_LABEL;

/** 总览 Dashboard（02 §3.1）：R1 健康度条 + R2 六张 stat 卡（窄屏两列降级）+ R3 趋势 + R4 事件流 */
export function OverviewPage() {
  const { state, retry } = useApi(fetchOverview, MOCK_OVERVIEW);
  const { navigate } = useRouter();

  if (state.kind === 'loading') {
    return (
      <div className="space-y-4">
        <PageHeader title="总览" />
        <div className="h-16 animate-pulse rounded-lg bg-app-surface-2" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-lg bg-app-surface-2" />
          ))}
        </div>
      </div>
    );
  }

  const data = state.data;
  const source = state.kind === 'live' ? 'live' : 'mock';

  return (
    <div className="space-y-4">
      <PageHeader
        title="总览"
        desc="平台健康度与关键指标（值守默认落地页）"
        actions={<DataSourceBadge kind={source} onRetry={retry} />}
      />

      {/* R1 服务健康度条：红绿灯 + 最近检查时间，异常项可点击（02 §3.1） */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {data.health.map((h) => (
          <button
            key={h.name}
            type="button"
            onClick={() => navigate('/domain-pool')}
            className="flex items-center gap-2 rounded-lg border border-app-border bg-app-surface px-3 py-2.5 text-left hover:bg-app-hover"
            title="查看域池详情"
          >
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${h.ok ? 'bg-success' : 'bg-danger'}`}
            />
            <span className="min-w-0">
              <span className="block truncate font-medium">{h.name}</span>
              <span className="block text-xs text-app-muted">最近检查 {h.checkedAt}</span>
            </span>
          </button>
        ))}
      </div>

      {/* R2 关键指标行：6 张 stat 卡，窄屏 grid-cols-2 三行降级（02 §6.1） */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="活跃会话" value={String(data.stats.activeSessions24h)} window="24h" onClick={() => navigate('/sessions')} />
        <StatCard label="待审批" value={String(data.stats.pendingApprovals)} onClick={() => navigate('/approvals')} />
        <StatCard label="今日审计事件" value={String(data.stats.auditEventsToday)} window="今日" onClick={() => navigate('/audit')} />
        <StatCard label="配额水位 TOP 租户" value={data.stats.quotaTopTenant} mono onClick={() => navigate('/quota')} />
        <StatCard label="DSR 进行中" value={String(data.stats.dsrInProgress)} onClick={() => navigate('/dsr')} />
        <StatCard
          label="当前降级层级"
          value={data.stats.degradationLevel}
          tone={data.stats.degradationLevel === 'L0' ? 'success' : 'warning'}
          onClick={() => navigate('/degradation')}
        />
      </div>

      {/* R3 趋势区：12 栅格两栏，窄屏上下堆叠 */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <div className="rounded-lg border border-app-border bg-app-surface p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">会话/轮次量</h2>
            <Badge tone="neutral">窗口 24h</Badge>
          </div>
          <TrendLine points={data.sessionTrend.map((p) => p.turns)} labels={data.sessionTrend.map((p) => p.label)} />
        </div>
        <div className="rounded-lg border border-app-border bg-app-surface p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">按租户 token 消耗（四维堆叠）</h2>
            <Badge tone="neutral">窗口 24h</Badge>
          </div>
          <StackedBars data={data.tokenByTenant} />
        </div>
      </div>

      {/* R4 统一事件流：可按类型筛选的时间线 */}
      <EventStream events={data.events} />
    </div>
  );
}

function StatCard({
  label,
  value,
  window: win,
  tone,
  mono,
  onClick,
}: {
  label: string;
  value: string;
  window?: string;
  tone?: 'success' | 'warning';
  mono?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg border border-app-border bg-app-surface p-3 text-left hover:bg-app-hover"
    >
      <p className="text-app-muted">{label}</p>
      <p className={`mt-1 truncate text-lg font-semibold ${mono ? 'font-mono text-sm' : ''}`}>
        {tone === 'warning' ? <span className="text-warning-fg">{value}</span> : tone === 'success' ? <span className="text-success-fg">{value}</span> : value}
      </p>
      {win && <p className="text-xs text-app-muted">统计窗口：{win}</p>}
    </button>
  );
}

/** 轻量折线（无图表库）：归一化到 100x40 视图 */
function TrendLine({ points, labels }: { points: number[]; labels: string[] }) {
  if (points.length < 2) return <EmptyState>数据点不足</EmptyState>;
  const max = Math.max(...points, 1);
  const w = 100;
  const h = 40;
  const coords = points.map((v, i) => {
    const x = (i / (points.length - 1)) * w;
    const y = h - (v / max) * (h - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-24 w-full" aria-hidden="true">
        <polyline points={coords.join(' ')} fill="none" stroke="var(--app-accent)" strokeWidth="1.5" />
      </svg>
      <div className="mt-1 flex justify-between text-xs text-app-muted">
        <span>{labels[0]}</span>
        <span>{labels[labels.length - 1]}</span>
      </div>
    </div>
  );
}

/** 轻量堆叠柱（四维：workspace/user/scenario/connector） */
function StackedBars({ data }: { data: TenantToken[] }) {
  const dims = ['workspace', 'user', 'scenario', 'connector'] as const;
  const colors = ['var(--app-accent)', 'var(--app-success)', 'var(--app-warning)', 'var(--app-info)'];
  const totals = data.map((d) => dims.reduce((s, k) => s + d[k], 0));
  const max = Math.max(...totals, 1);
  return (
    <div>
      <div className="flex h-24 items-end gap-3">
        {data.map((d, i) => (
          <div key={d.tenant} className="flex flex-1 flex-col justify-end" title={`${d.tenant}: ${totals[i]}`}>
            <div className="flex w-full flex-col justify-end overflow-hidden rounded-t" style={{ height: `${(totals[i] / max) * 100}%` }}>
              {dims.map((k, di) => (
                <div key={k} style={{ height: `${(d[k] / Math.max(totals[i], 1)) * 100}%`, backgroundColor: colors[di] }} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-3 justify-between text-xs text-app-muted">
        {data.map((d) => (
          <span key={d.tenant} className="font-mono">
            {d.tenant}
          </span>
        ))}
      </div>
    </div>
  );
}

function EventStream({ events }: { events: EventItem[] }) {
  const [filter, setFilter] = useState<EventFilter>('all');
  const shown = events.filter((e) => filter === 'all' || e.type === filter);
  return (
    <div className="rounded-lg border border-app-border bg-app-surface p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-sm font-semibold">统一事件流</h2>
        {(['all', 'alert', 'audit', 'drift', 'removal'] as EventFilter[]).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded border px-2 py-0.5 text-xs ${
              filter === f ? 'border-app-accent text-app-accent' : 'border-app-border text-app-muted hover:bg-app-hover'
            }`}
          >
            {f === 'all' ? '全部' : EVENT_LABEL[f]}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <EmptyState>该类型暂无事件</EmptyState>
      ) : (
        <ol className="space-y-2">
          {shown.map((e) => (
            <li key={e.id} className="flex items-center gap-3 rounded border border-app-border px-3 py-2">
              <Badge tone={EVENT_TONE[e.type]} dot>
                {EVENT_LABEL[e.type]}
              </Badge>
              <span className="min-w-0 flex-1 truncate">{e.summary}</span>
              <span className="font-mono text-xs text-app-muted">{e.time}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

