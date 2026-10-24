import { AppShell } from './layout/AppShell';
import { PLATFORM_NAV } from './nav';
import { ApprovalsPage } from './pages/ApprovalsPage';
import { ExtAppPage } from './pages/ExtAppPage';
import { ExtensionsPage } from './pages/ExtensionsPage';
import { OverviewPage } from './pages/OverviewPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { EmptyState, PageHeader } from './ui/PageHeader';
import { matchPath, RouterProvider, useRouter } from './router';

const PLACEHOLDER_COPY: Record<string, { name: string; desc: string; capabilities: string[] }> = {
  '/sessions': {
    name: '会话',
    desc: '会话/轮次检索与轨迹查看',
    capabilities: ['会话列表（服务端分页 + 必选时间范围）', '轮次轨迹抽屉（消息时间线/工具调用树）', '数据源标注：域外会话索引服务'],
  },
  '/audit': {
    name: '审计',
    desc: 'WORM 轨迹检索 + 取证包导出',
    capabilities: ['审计键五元组检索', '哈希链时间线（prevHash 可复算）', '取证包导出与独立验证入口'],
  },
  '/quota': {
    name: '配额',
    desc: '策略、四维用量、限速与对账',
    capabilities: ['四维用量聚合（workspace/user/scenario/connector）', '限速中的租户列表（超额限速不连坐）', '少计/多计分列对账视图'],
  },
  '/dsr': {
    name: 'DSR 请求',
    desc: '删除请求处置与证明下载',
    capabilities: ['八类清单四步进度（停写→删→墓碑→释锁）', '撤销窗口 7 天倒计时', '删除报告/证明下载'],
  },
  '/degradation': {
    name: '降级状态',
    desc: 'L0–L3 阶梯、阈值与错误预算',
    capabilities: ['当前层级大字展示 + 进入/退出阈值与滞回参数', '按租户聚合告警', '错误预算余量进度条'],
  },
  '/upgrade-gates': {
    name: '升级门禁',
    desc: '六道 GATE 与升级流水线',
    capabilities: ['GATE-001…006 状态卡', '升级五道 gate 视图（快照只读，无改写入口）', '迁移状态机五态追踪'],
  },
  '/domain-pool': {
    name: '域池',
    desc: '隔离域三态、租约、漂移与摘除',
    capabilities: ['域列表（热/温/零三态过滤）', '单域详情（租约、fencing epoch、工具清单哈希比对）', '漂移事件区分授权/未授权；摘域键入确认'],
  },
};

function Routes() {
  const { path } = useRouter();

  if (path === '/' || path === '/overview') return <OverviewPage />;
  if (path === '/approvals') return <ApprovalsPage />;
  if (path === '/extensions' || path === '/ext') return <ExtensionsPage />;
  for (const [route, copy] of Object.entries(PLACEHOLDER_COPY)) {
    if (path === route) {
      return <PlaceholderPage title={copy.name} desc={copy.desc} capabilities={copy.capabilities} />;
    }
  }
  const ext = matchPath('/ext/:id/*', path);
  if (ext && ext.id) return <ExtAppPage extensionId={ext.id} path={path} />;

  // 未匹配路由：返回占位页而非静默 404（02 §7.5 同款语义）
  const navHint = PLATFORM_NAV.map((n) => n.label).join(' / ');
  return (
    <div>
      <PageHeader title="未找到页面" desc={`当前路由 ${path}`} />
      <EmptyState>
        请从左侧导航进入：{navHint} / 业务扩展
      </EmptyState>
    </div>
  );
}

export function App() {
  return (
    <RouterProvider>
      <AppShell>
        <Routes />
      </AppShell>
    </RouterProvider>
  );
}
