import type { ReactNode } from 'react';
import { Badge } from './Badge';

/** 数据来源徽章：live=ops-bff 实时 / mock=占位数据（如实标注，不伪造）；detail 透出失败原因 */
export function DataSourceBadge({
  kind,
  onRetry,
  detail,
}: {
  kind: 'live' | 'mock' | 'loading' | 'error';
  onRetry?: () => void;
  detail?: string;
}) {
  if (kind === 'live') {
    return (
      <Badge tone="success" dot title="数据来自 ops-bff 实时接口">
        实时数据
      </Badge>
    );
  }
  if (kind === 'loading') {
    return <Badge tone="info" dot title="正在请求 ops-bff">加载中</Badge>;
  }
  return (
    <Badge
      tone="warning"
      dot
      title={`ops-bff 未连接——当前为占位数据，非实时${detail ? `（${detail}）` : ''}`}
    >
      占位数据（未连接 ops-bff）
      {onRetry && (
        <button type="button" onClick={onRetry} className="ml-1 underline decoration-dotted">
          重试
        </button>
      )}
    </Badge>
  );
}

/** 页头：标题 + 数据来源 + 动作区 */
export function PageHeader({ title, desc, actions }: { title: string; desc?: string; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
      <div>
        <h1 className="text-base font-semibold">{title}</h1>
        {desc && <p className="mt-0.5 text-app-muted">{desc}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/** 空态（02 附录 B：说明 + 引导动作） */
export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-app-border bg-app-surface-2 px-4 py-8 text-center text-app-muted">
      {children}
    </div>
  );
}
