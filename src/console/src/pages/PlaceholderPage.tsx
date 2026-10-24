import type { ReactNode } from 'react';
import { EmptyState, PageHeader } from '../ui/PageHeader';

/** MVP-1 只读占位页：只呈现平台能力说明，不伪造数据（后续里程碑交付） */
export function PlaceholderPage({ title, desc, capabilities }: { title: string; desc: string; capabilities: ReactNode }) {
  return (
    <div>
      <PageHeader title={title} desc={desc} />
      <div className="rounded-lg border border-app-border bg-app-surface p-4">
        <h2 className="mb-2 text-sm font-semibold">规划能力（MVP-1 占位）</h2>
        <ul className="list-disc space-y-1 pl-5 text-app-muted">{capabilities}</ul>
        <div className="mt-4">
          <EmptyState>
            本页面将在后续里程碑交付——当前为只读占位路由，不提供任何写操作。
          </EmptyState>
        </div>
      </div>
    </div>
  );
}
