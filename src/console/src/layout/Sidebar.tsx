import { useEffect, useState } from 'react';
import { listApprovals } from '../api/approvals';
import { fetchExtensions } from '../api/extensions';
import { MOCK_EXTENSIONS } from '../api/mock';
import { useApi } from '../hooks/useApi';
import { EXT_GROUP, Icon, PLATFORM_NAV } from '../nav';
import { Link, useRouter } from '../router';

/**
 * 左侧导航 10 + 1（02 §2.2）：平台十项 + 末尾业务扩展分组位（分隔线区隔）。
 * 三级折叠（02 §6.1）：xl 完整 240px / lg 图标栏 64px（悬停飞出） / md 以下 off-canvas。
 */
export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { path } = useRouter();
  const pending = usePendingCount();
  const extNav = useExtensionNav();

  const itemCls = (active: boolean) =>
    `group relative flex items-center gap-3 rounded-md px-3 py-2 text-app-muted hover:bg-app-hover hover:text-app-text ${
      active ? 'bg-app-accent-soft text-app-accent' : ''
    }`;

  const isActive = (p: string) => path === p || path.startsWith(`${p}/`);

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-app-border bg-app-surface pt-12 transition-transform duration-150 ${
        open ? 'translate-x-0' : '-translate-x-full'
      } lg:translate-x-0 lg:w-16 xl:w-60`}
      aria-label="主导航"
    >
      <nav className="flex-1 overflow-y-auto px-2 py-3">
        <ul className="space-y-0.5">
          {PLATFORM_NAV.map((item) => (
            <li key={item.key}>
              <Link to={item.path} className={itemCls(isActive(item.path))} onClick={onClose} title={item.label}>
                <Icon name={item.key} />
                {/* lg 图标栏隐藏文字，xl 起恢复完整标签；md 以下 off-canvas 显示完整标签 */}
                <span className="lg:hidden xl:inline">{item.label}</span>
                {item.badge === 'pending' && pending !== null && pending > 0 && (
                  <span className="ml-auto hidden rounded-full bg-danger px-1.5 text-xs text-white lg:inline xl:ml-auto xl:inline">
                    {pending}
                  </span>
                )}
                {/* lg 图标栏悬停飞出（1024–1279 区间） */}
                <span className="pointer-events-none absolute left-full ml-2 hidden whitespace-nowrap rounded-md border border-app-border bg-app-surface px-2 py-1 shadow-md lg:group-hover:block xl:hidden">
                  {item.label}
                </span>
              </Link>
            </li>
          ))}
        </ul>

        {/* 平台 / 业务分隔线（02 §7.1） */}
        <div className="my-3 border-t border-app-border" role="separator" />
        <p className="px-3 pb-1 text-xs text-app-muted lg:hidden xl:block">
          业务扩展{extNav.mock ? '（占位数据）' : ''}
        </p>
        <ul className="space-y-0.5">
          <li>
            <Link
              to={EXT_GROUP.path}
              className={itemCls(isActive(EXT_GROUP.path))}
              onClick={onClose}
              title={EXT_GROUP.label}
            >
              <Icon name="extensions" />
              <span className="lg:hidden xl:inline">{EXT_GROUP.label}</span>
              <span className="pointer-events-none absolute left-full ml-2 hidden whitespace-nowrap rounded-md border border-app-border bg-app-surface px-2 py-1 shadow-md lg:group-hover:block xl:hidden">
                {EXT_GROUP.label}
              </span>
            </Link>
          </li>
          {/* 已注册扩展子项（注册中心动态驱动；lg 图标栏不展示子项） */}
          {extNav.items.map((e) => (
            <li key={e.id} className="lg:hidden xl:block">
              <Link
                to={e.routePrefix}
                className={`block truncate rounded-md px-3 py-1.5 pl-9 text-xs text-app-muted hover:bg-app-hover hover:text-app-text ${
                  isActive(e.routePrefix) ? 'text-app-accent' : ''
                }`}
                onClick={onClose}
                title={e.title}
              >
                {e.title}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <p className="border-t border-app-border px-3 py-2 text-xs text-app-muted lg:hidden xl:block">
        dsh-boot 运维管理台 · MVP-3
      </p>
    </aside>
  );
}

/** 审批项角标 = pending 数，30s 自动刷新（02 §2.4）；ops-bff 不可达时不显示数字（不伪造） */
function usePendingCount(): number | null {
  const [pending, setPending] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      listApprovals()
        .then((items) => {
          if (alive) setPending(items.filter((a) => a.status === 'pending').length);
        })
        .catch(() => {
          if (alive) setPending(null);
        });
    };
    void load();
    const id = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return pending;
}

/** 业务扩展分组子项：注册中心动态驱动；mock 数据时如实标注占位（分组标签后缀） */
function useExtensionNav(): { items: { id: string; title: string; routePrefix: string }[]; mock: boolean } {
  const { state } = useApi(() => fetchExtensions(), MOCK_EXTENSIONS);
  if (state.kind === 'loading') return { items: [], mock: false };
  return {
    items: state.data.extensions.map((e) => ({
      id: e.manifest.id,
      title: e.manifest.title,
      routePrefix: e.manifest.nav?.routePrefix ?? `/ext/${e.manifest.id}`,
    })),
    mock: state.kind === 'mock',
  };
}
