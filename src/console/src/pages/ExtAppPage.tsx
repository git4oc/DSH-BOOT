import { Badge } from '../ui/Badge';
import { PageHeader } from '../ui/PageHeader';

/**
 * 扩展挂载占位页（02 §7.5）：扩展未注册或未启用时路由返回占位页（不静默 404）。
 * 容器三级形态（同构模块/微前端/iframe）在后续里程碑接入。
 */
export function ExtAppPage({ extensionId, path }: { extensionId: string; path: string }) {
  return (
    <div>
      {/* 面包屑（业务扩展 / <id> / 当前路由） */}
      <nav aria-label="面包屑" className="mb-2 text-xs text-app-muted">
        <span>业务扩展</span>
        <span className="mx-1">/</span>
        <span className="font-mono">{extensionId}</span>
        <span className="mx-1">/</span>
        <span className="font-mono">{path}</span>
      </nav>
      <PageHeader
        title={`扩展模块：${extensionId}`}
        actions={
          <Badge tone="warning" dot title="扩展未注册或未启用">
            未挂载
          </Badge>
        }
      />
      <div className="rounded-lg border border-app-border bg-app-surface p-4">
        <p className="text-app-muted">
          扩展模块 <span className="font-mono">{extensionId}</span> 尚未注册或未启用——当前展示平台占位页。
          扩展注册需通过 manifest 校验（ID 格式、路由前缀 /ext/&lt;id&gt;/*、权限声明）后由管理员启用。
        </p>
      </div>
    </div>
  );
}
