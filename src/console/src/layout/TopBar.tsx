import { clearToken, readToken } from '../api/client';
import { Icon } from '../nav';
import { useRouter } from '../router';
import { ThemeSwitcher } from './ThemeSwitcher';

/** 顶栏 48px（02 §2.1）：产品标识 + 环境 chip + 主题切换器 + 账号/登出 */
export function TopBar({ onMenu }: { onMenu: () => void }) {
  const env = import.meta.env.VITE_OPS_ENV ?? 'dev';
  const { navigate } = useRouter();

  const logout = () => {
    clearToken();
    navigate('/login');
  };

  return (
    <header className="fixed inset-x-0 top-0 z-50 flex h-12 items-center gap-3 border-b border-app-border bg-app-surface px-3">
      <button
        type="button"
        className="rounded p-1.5 text-app-muted hover:bg-app-hover hover:text-app-text lg:hidden"
        onClick={onMenu}
        aria-label="打开导航"
      >
        <Icon name="menu" className="h-5 w-5" />
      </button>
      <span className="text-sm font-semibold">dsh-boot 运维管理台</span>
      {/* 环境 chip 常驻：生产红色描边（域外写操作第一道误操作防线） */}
      <span
        className={`rounded border px-1.5 py-0.5 text-xs ${
          env === 'prod'
            ? 'border-danger text-danger'
            : 'border-app-border text-app-muted'
        }`}
      >
        {env}
      </span>
      <div className="flex-1" />
      <ThemeSwitcher />
      <span
        className="flex h-7 w-7 items-center justify-center rounded-full border border-app-border text-xs text-app-muted"
        aria-label="账号"
        title={`账号（${readToken() ? '已登录' : '未登录'}）`}
      >
        运
      </span>
      <button
        type="button"
        onClick={logout}
        className="rounded border border-app-border px-2 py-1 text-xs text-app-muted hover:bg-app-hover hover:text-app-text"
        title="清除本地令牌并返回登录页"
      >
        登出
      </button>
    </header>
  );
}
