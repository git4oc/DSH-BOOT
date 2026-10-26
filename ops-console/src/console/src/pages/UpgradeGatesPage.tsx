import { fetchUpgradeGates, type GateStatusView } from '../api/management';
import { useApi } from '../hooks/useApi';
import { Badge } from '../ui/Badge';
import { DataSourceBadge, EmptyState, PageHeader } from '../ui/PageHeader';

interface GatesView {
  gates: GateStatusView[];
  source: string;
  detail?: string;
}

function empty(): GatesView {
  return { gates: [], source: 'repo-evidence-artifacts' };
}

async function load(): Promise<GatesView> {
  try {
    return await fetchUpgradeGates();
  } catch (error) {
    const view = empty();
    view.detail = error instanceof Error ? error.message : String(error);
    return view;
  }
}

const VERDICT_TONE = { pass: 'success', fail: 'danger', 'no-evidence': 'neutral' } as const;

/** 升级门禁页（MVP-2 范围）：GATE-001…006 状态卡——数据源 = 仓库门禁证据工件（只读无改写入口） */
export function UpgradeGatesPage() {
  const { state, retry } = useApi(load, empty());
  const loading = state.kind === 'loading';
  const data = state.kind === 'loading' ? empty() : state.data;

  return (
    <div className="space-y-4">
      <PageHeader
        title="升级门禁"
        desc="六道阶段门禁状态（GATE-001…006）——数据源为仓库门禁证据工件，只读无改写入口"
        actions={<DataSourceBadge kind={state.kind === 'loading' ? 'loading' : state.kind === 'live' ? 'live' : 'mock'} onRetry={retry} />}
      />

      {!loading && data.detail !== undefined && (
        <div className="rounded-lg border border-app-border bg-app-surface p-4 text-sm text-app-muted">
          <p className="font-semibold text-app-fg">数据源说明（fail-closed 如实标注）</p>
          <p className="mt-1">{data.detail}</p>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg bg-app-surface-2" />
          ))}
        </div>
      ) : data.gates.length === 0 ? (
        <EmptyState>门禁证据工件不可读——fail-closed 不伪造门禁状态。</EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.gates.map((gate) => {
            const tone = gate.verdict === 'pass' ? 'success' : gate.verdict === 'fail' ? 'danger' : 'neutral';
            return (
              <div key={gate.gate} className="rounded-lg border border-app-border bg-app-surface p-4">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold">{gate.gate}</span>
                  <Badge tone={VERDICT_TONE[gate.verdict as keyof typeof VERDICT_TONE] ?? 'neutral'}>{gate.verdict}</Badge>
                </div>
                <p className="mt-2 text-xs text-app-muted">
                  {gate.evidenceAvailable ? `证据工件：${gate.evidencePath}` : '证据工件未就位（门禁未跑或无证据）——如实标注'}
                </p>
                {gate.at.length > 0 && <p className="mt-1 text-xs text-app-muted">{new Date(gate.at).toISOString()}</p>}
              </div>
            );
          })}
        </div>
      )}

      <p className="text-xs text-app-muted">数据源：{data.source} · 快照只读，无改写入口（升级门禁放行/阻断的平台管理面写 API 开放后接入）。</p>
    </div>
  );
}
