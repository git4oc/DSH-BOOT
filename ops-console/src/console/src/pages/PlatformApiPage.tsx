import type { ReactNode } from 'react';
import { DataSourceBadge, EmptyState, PageHeader } from '../ui/PageHeader';
import { useApi } from '../hooks/useApi';

export interface PlatformApiView {
  error?: string;
  detail?: string;
  body?: unknown;
}

/**
 * 平台 API fail-closed 页面（MVP-2 合规管理页共用）：
 * - 200 → live（JSON 呈现）；非 2xx → ApiError detail（BFF 如实标注的缺能力/环境差异说明）显式呈现；
 * - 不伪造数据：拒绝路径显式呈现错误码与处置动作（02 §5 fail-closed 的 UI 化）。
 */
export function PlatformApiPage(
  props: { title: string; desc: string; fetcher: () => Promise<unknown>; capabilities: ReactNode },
) {
  const { state, retry } = useApi(props.fetcher, { failClosed: true as const });

  if (state.kind === 'loading') {
    return (
      <div className="space-y-4">
        <PageHeader title={props.title} />
        <div className="h-40 animate-pulse rounded-lg bg-app-surface-2" />
      </div>
    );
  }

  if (state.kind === 'mock') {
    return (
      <div className="space-y-4">
        <PageHeader title={props.title} desc={props.desc} actions={<DataSourceBadge kind="mock" onRetry={retry} />} />
        <div className="rounded-lg border border-app-border bg-app-surface p-4">
          <p className="text-sm font-semibold text-app-fg">平台 API 当前不可用（fail-closed 如实呈现）</p>
          <p className="mt-1 text-sm text-app-muted">{state.detail ?? '平台调用失败'}</p>
          <div className="mt-3">{props.capabilities}</div>
        </div>
        <EmptyState>
          本页面在平台提供对应 API 后自动切换为真数据——缺能力 = 如实等待平台需求流程扩 API，不伪造数据。
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title={props.title} desc={props.desc} actions={<DataSourceBadge kind="live" onRetry={retry} />} />
      <div className="rounded-lg border border-app-border bg-app-surface p-4">
        <pre className="overflow-x-auto text-xs">{JSON.stringify(state.data, null, 2)}</pre>
      </div>
    </div>
  );
}
