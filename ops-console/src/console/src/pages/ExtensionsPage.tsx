import { fetchExtensions } from '../api/extensions';
import { MOCK_EXTENSIONS } from '../api/mock';
import { useApi } from '../hooks/useApi';
import { Link } from '../router';
import { Badge } from '../ui/Badge';
import { DataSourceBadge, EmptyState, PageHeader } from '../ui/PageHeader';

/**
 * 业务扩展分组页（02 §7.1）：一级导航末尾分组位的清单页。
 * MVP-3：从注册中心（GET /api/extensions）动态列出已注册/已拒绝扩展；ops-bff 不可达时回退占位并如实标注。
 */
export function ExtensionsPage() {
  const { state, retry } = useApi(() => fetchExtensions(), MOCK_EXTENSIONS);

  if (state.kind === 'loading') {
    return (
      <div className="space-y-4">
        <PageHeader title="业务扩展" />
        <div className="h-40 animate-pulse rounded-lg bg-app-surface-2" />
      </div>
    );
  }

  const live = state.kind === 'live';

  return (
    <div className="space-y-4">
      <PageHeader
        title="业务扩展"
        desc="业务系统经声明式 Extension Manifest 注册的管理模块挂载区（路由前缀 /ext/<id>/*）"
        actions={<DataSourceBadge kind={live ? 'live' : 'mock'} detail={state.kind === 'mock' ? state.detail : undefined} onRetry={retry} />}
      />

      {state.data.note && (
        <p className="rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-muted">{state.data.note}</p>
      )}

      <section className="rounded-lg border border-app-border bg-app-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">已注册扩展</h2>
          <Badge tone="neutral">{state.data.extensions.length} 个</Badge>
        </div>
        {state.data.extensions.length === 0 ? (
          <div className="pt-3">
            <EmptyState>
              暂无已注册扩展。业务模块由扩展注册中心 fail-closed 校验后入册（ID 格式 / 路由前缀 / 权限声明）。
            </EmptyState>
          </div>
        ) : (
          <ul className="divide-y divide-app-border">
            {state.data.extensions.map((e) => (
              <li key={e.manifest.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{e.manifest.title}</p>
                  <p className="truncate font-mono text-xs text-app-muted">
                    {e.manifest.id} · v{e.manifest.version} · {e.manifest.nav?.routePrefix ?? `/ext/${e.manifest.id}`}
                    {e.manifest.permissions?.roles?.length ? ` · 声明角色 ${e.manifest.permissions.roles.join('/')}` : ''}
                  </p>
                </div>
                <Link
                  to={e.manifest.nav?.routePrefix ?? `/ext/${e.manifest.id}`}
                  className="rounded border border-app-border px-2 py-1 text-xs text-app-muted hover:bg-app-hover"
                >
                  进入扩展页
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-app-border bg-app-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">已拒绝入册（fail-closed）</h2>
          <Badge tone="danger">{state.data.rejected.length} 个</Badge>
        </div>
        {state.data.rejected.length === 0 ? (
          <p className="pt-2 text-app-muted">无拒绝记录。</p>
        ) : (
          <ul className="space-y-2 pt-2">
            {state.data.rejected.map((r, i) => (
              <li key={i} className="rounded border border-danger-border bg-danger-bg px-2 py-1.5 text-danger-fg">
                <p className="font-mono text-xs">{r.file ?? '（未知来源）'}</p>
                {r.reasons?.length ? (
                  <ul className="list-disc pl-5 text-xs">
                    {r.reasons.map((reason, j) => (
                      <li key={j}>{reason}</li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-app-border bg-app-surface p-4">
        <h2 className="mb-2 text-sm font-semibold">分组规则</h2>
        <ul className="list-disc space-y-1 pl-5 text-app-muted">
          <li>业务模块不得注册一级导航项，统一挂载于本分组之下；</li>
          <li>扩展页与平台页用来源 chip 区分责任边界，主题只可消费全局 token；</li>
          <li>扩展版本只增不改，破坏性变更走新路由 + 弃用横幅。</li>
        </ul>
      </section>
    </div>
  );
}
