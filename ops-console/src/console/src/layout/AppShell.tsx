import { useEffect, useState, type ReactNode } from 'react';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

/**
 * 全局框架（02 §2.1）：顶栏 48px + 左侧导航（三级折叠）+ 内容区。
 * 导航断点策略（02 §6.1）：xl 完整 240px / lg 图标栏 64px / md 以下 off-canvas。
 */
export function AppShell({ children }: { children: ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);

  // 路由变化时收起 off-canvas（避免遮罩滞留）
  useEffect(() => {
    const close = () => setNavOpen(false);
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, []);

  return (
    <div className="min-h-screen bg-app-bg text-app-text">
      {/* skip-link（02 §5.4 键盘可达） */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-app-surface focus:px-3 focus:py-1.5 focus:shadow"
      >
        跳到内容区
      </a>
      <TopBar onMenu={() => setNavOpen((v) => !v)} />
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
      {navOpen && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setNavOpen(false)} />
      )}
      <div className="pt-12 lg:pl-16 xl:pl-60">
        <main id="main" className="mx-auto max-w-7xl p-4 md:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
