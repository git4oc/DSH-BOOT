import { EmptyState, PageHeader } from '../ui/PageHeader';

/**
 * 业务扩展分组页（02 §7.1）：一级导航末尾分组位的清单页。
 * MVP-1 未接入注册中心——展示空态与注册机制说明（平台概念，零业务语义）。
 */
export function ExtensionsPage() {
  return (
    <div>
      <PageHeader
        title="业务扩展"
        desc="业务系统经声明式 Extension Manifest 注册的管理模块挂载区（路由前缀 /ext/<id>/*）"
      />
      <div className="rounded-lg border border-app-border bg-app-surface p-4">
        <h2 className="mb-2 text-sm font-semibold">扩展清单</h2>
        <EmptyState>
          暂无已注册扩展。业务模块由扩展注册中心 fail-closed 校验后入册（ID 格式 / 路由前缀 / 权限声明），
          停用后路由返回占位页而非 404。
        </EmptyState>
        <ul className="list-disc space-y-1 pl-5 pt-3 text-app-muted">
          <li>业务模块不得注册一级导航项，统一挂载于本分组之下；</li>
          <li>扩展页与平台页用来源 chip 区分责任边界，主题只可消费全局 token；</li>
          <li>扩展版本只增不改，破坏性变更走新路由 + 弃用横幅。</li>
        </ul>
      </div>
    </div>
  );
}
