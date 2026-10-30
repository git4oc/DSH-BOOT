import { Component, useEffect, useState, type ReactNode } from 'react';
import { embedEntry, fetchExtensions, type ExtensionManifest } from '../api/extensions';
import { MOCK_EXTENSIONS } from '../api/mock';
import { useApi } from '../hooks/useApi';
import { Link } from '../router';
import { Badge } from '../ui/Badge';
import { DataSourceBadge, PageHeader } from '../ui/PageHeader';

/** 扩展模块渲染错误边界（02 §7.2 加载/错误边界）：渲染异常 fail-closed，不伪造内容 */
class SlotBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="rounded border border-danger-border bg-danger-bg px-3 py-2 text-danger-fg">
          <Badge tone="danger" dot>
            MODULE_RENDER_ERROR
          </Badge>
          <p className="mt-1">扩展模块渲染异常：{this.state.error.message}（fail-closed，不伪造内容）</p>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * 扩展内容槽（02 §7）：embed.entry / mount.assetUrl 动态加载扩展模块渲染在内容槽；
 * 加载失败或模块不存在 → fail-closed 错误边界如实呈现（不伪造内容）。
 */
function ExtensionSlot({ manifest }: { manifest: ExtensionManifest }) {
  const entry = embedEntry(manifest);
  const [load, setLoad] = useState<{ kind: 'idle' | 'loading' | 'failed' | 'loaded'; message?: string; hasComponent?: boolean }>(() => ({
    kind: entry ? 'loading' : 'idle',
  }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!entry) {
      setLoad({ kind: 'idle' });
      return;
    }
    let alive = true;
    setLoad({ kind: 'loading' });
    import(/* @vite-ignore */ entry)
      .then((mod) => {
        if (!alive) return;
        const m = mod as { default?: unknown; render?: unknown; mount?: unknown };
        const hasComponent =
          typeof m.default === 'function' || typeof m.render === 'function' || typeof m.mount === 'function';
        setLoad({ kind: 'loaded', hasComponent });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setLoad({ kind: 'failed', message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      alive = false;
    };
  }, [entry, attempt]);

  if (!entry) {
    return (
      <div className="space-y-2 rounded-lg border border-app-border bg-app-surface p-4">
        <Badge tone="warning" dot>
          无可嵌入模块
        </Badge>
        <p className="text-app-muted">
          该扩展未声明可嵌入模块入口（mount: <span className="font-mono">{manifest.mount?.kind ?? '未声明'}</span>
          {manifest.api?.baseUrl && (
            <>
              ，api.baseUrl <span className="font-mono">{manifest.api.baseUrl}</span>
            </>
          )}
          ）——内容槽按 fail-closed 留空，不伪造扩展内容。
        </p>
        {(manifest.links ?? []).length > 0 && (
          <div className="flex flex-wrap gap-2">
            {manifest.links!.map((l) => (
              <a
                key={l.url}
                href={l.url}
                target="_blank"
                rel="noreferrer"
                className="rounded border border-app-border px-2 py-1 text-sm hover:bg-app-hover"
              >
                {l.label} ↗
              </a>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (load.kind === 'loading') {
    return <div className="h-40 animate-pulse rounded-lg bg-app-surface-2" />;
  }

  if (load.kind === 'failed') {
    return (
      <div className="space-y-2 rounded-lg border border-danger-border bg-danger-bg p-4 text-danger-fg">
        <Badge tone="danger" dot>
          MODULE_LOAD_FAILED
        </Badge>
        <p>
          扩展模块加载失败：entry 不可达或不存在——<span className="font-mono break-all">{entry}</span>
        </p>
        {load.message && <p className="break-all text-xs opacity-80">{load.message}</p>}
        <p>fail-closed：不伪造扩展内容。</p>
        <button
          type="button"
          onClick={() => setAttempt((a) => a + 1)}
          className="rounded border border-app-border px-2 py-1 hover:bg-app-hover"
        >
          重试加载
        </button>
      </div>
    );
  }

  if (load.kind === 'loaded' && !load.hasComponent) {
    return (
      <div className="space-y-2 rounded-lg border border-app-border bg-app-surface p-4">
        <Badge tone="warning" dot>
          无可用组件导出
        </Badge>
        <p className="text-app-muted">
          模块已加载，但未导出可用组件（default / render / mount）——如实标注，不伪造扩展内容。
        </p>
      </div>
    );
  }

  // loaded 且存在组件导出：动态渲染（错误由 SlotBoundary fail-closed 兜底）
  return (
    <SlotBoundary>
      <ExtModuleHost entry={entry} />
    </SlotBoundary>
  );
}

/** 动态挂载已加载模块的 default 组件（挂载异常由 SlotBoundary 兜底） */
function ExtModuleHost({ entry }: { entry: string }) {
  const [Comp, setComp] = useState<React.ComponentType | null>(null);
  useEffect(() => {
    let alive = true;
    import(/* @vite-ignore */ entry)
      .then((mod) => {
        if (!alive) return;
        const m = mod as { default?: unknown };
        setComp(typeof m.default === 'function' ? (m.default as React.ComponentType) : null);
      })
      .catch(() => setComp(null));
    return () => {
      alive = false;
    };
  }, [entry]);
  if (!Comp) {
    return <div className="h-40 animate-pulse rounded-lg bg-app-surface-2" />;
  }
  return <Comp />;
}

/**
 * 扩展页容器（02 §7）：统一 ExtensionPage 容器——面包屑「业务扩展 / <displayName> / <页面>」、
 * 页头 + 来源 chip + 环境 chip、内容槽、声明权限页脚（RBAC 实际校验在 ops-bff 逐请求执行）。
 */
export function ExtAppPage({ extensionId, path }: { extensionId: string; path: string }) {
  const { state, retry } = useApi(() => fetchExtensions(), MOCK_EXTENSIONS);
  const env = import.meta.env.VITE_OPS_ENV ?? 'dev';

  if (state.kind === 'loading') {
    return (
      <div className="space-y-4">
        <div className="h-4 w-40 animate-pulse rounded bg-app-surface-2" />
        <div className="h-10 animate-pulse rounded-lg bg-app-surface-2" />
        <div className="h-40 animate-pulse rounded-lg bg-app-surface-2" />
      </div>
    );
  }

  const found = state.data.extensions.find((e) => e.manifest.id === extensionId);
  const rejectedHit = state.data.rejected.find((r) => (r.file ?? '').includes(extensionId));

  if (!found) {
    // 未注册/已拒绝扩展路由访问 → 404 语义页如实标注（fail-closed，不伪造内容）
    return (
      <div className="space-y-4">
        <nav aria-label="面包屑" className="text-xs text-app-muted">
          <Link to="/extensions" className="hover:underline">
            业务扩展
          </Link>
          <span className="mx-1">/</span>
          <span className="font-mono">{extensionId}</span>
        </nav>
        <PageHeader
          title="扩展未注册"
          desc={`路由 ${path}`}
          actions={<DataSourceBadge kind={state.kind === 'mock' ? 'mock' : 'live'} detail={state.kind === 'mock' ? state.detail : undefined} onRetry={retry} />}
        />
        <div className="rounded-lg border border-danger-border bg-danger-bg p-4 text-danger-fg">
          <Badge tone="danger" dot>
            {rejectedHit ? 'EXTENSION_REJECTED' : 'EXTENSION_NOT_REGISTERED'}
          </Badge>
          <p className="mt-1">
            扩展 <span className="font-mono">{extensionId}</span>{' '}
            {rejectedHit ? 'manifest 未通过校验、已拒绝入册' : '未在注册中心注册'}——按 fail-closed 不提供内容，不伪造扩展页面。
          </p>
          {rejectedHit?.reasons?.length ? (
            <ul className="mt-2 list-disc pl-5 text-xs">
              {rejectedHit.reasons.map((reason, i) => (
                <li key={i}>{reason}</li>
              ))}
            </ul>
          ) : null}
          <p className="mt-2 text-xs">
            <Link to="/extensions" className="underline">
              返回业务扩展清单
            </Link>
          </p>
        </div>
      </div>
    );
  }

  const manifest = found.manifest;

  return (
    <div className="space-y-4">
      {/* 面包屑：业务扩展 / <displayName> / <页面> */}
      <nav aria-label="面包屑" className="text-xs text-app-muted">
        <Link to="/extensions" className="hover:underline">
          业务扩展
        </Link>
        <span className="mx-1">/</span>
        <span>{manifest.title}</span>
        <span className="mx-1">/</span>
        <span className="font-mono">{path}</span>
      </nav>
      <PageHeader
        title={manifest.title}
        desc={`扩展自报挂载声明 v${manifest.version}`}
        actions={
          <>
            {/* 来源 chip：扩展自报 displayName/version，区分平台页与扩展页责任边界 */}
            <Badge tone="info" title={`扩展来源：${manifest.id}（扩展自报声明，非平台功能）`}>
              扩展 · {manifest.id}
            </Badge>
            <Badge tone="neutral">环境 {env}</Badge>
            <DataSourceBadge kind={state.kind === 'mock' ? 'mock' : 'live'} detail={state.kind === 'mock' ? state.detail : undefined} onRetry={retry} />
          </>
        }
      />
      <ExtensionSlot manifest={manifest} />
      {/* 声明权限页脚：如实标注——RBAC 实际校验在 ops-bff 逐请求执行，前端不放开也不放大 */}
      <footer className="space-y-1 rounded-lg border border-app-border bg-app-surface px-3 py-2.5 text-app-muted">
        <p className="text-xs">
          声明角色：<span className="font-mono">{manifest.permissions?.roles?.join(', ') || '（未声明）'}</span>
          ；SDK 操作：
          <span className="font-mono">{manifest.permissions?.sdkOperations?.join(', ') || '（未声明）'}</span>
        </p>
        {found.integrityHash && (
          <p className="truncate font-mono text-xs" title={`manifest 完整性哈希 ${found.integrityHash}`}>
            完整性哈希 {found.integrityHash}
          </p>
        )}
        <p className="text-xs">
          权限以 ops-bff 逐请求 RBAC 校验为准（前端不放开、不放大）；扩展版本只增不改，破坏性变更走新路由 + 弃用横幅。
        </p>
      </footer>
    </div>
  );
}
