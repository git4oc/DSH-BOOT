import { Icon } from '../nav';
import { ThemeSwitcher } from './ThemeSwitcher';

/** 顶栏 48px（02 §2.1）：产品标识 + 环境 chip + 主题切换器 + 账号位 */
export function TopBar({ onMenu }: { onMenu: () => void }) {
  const env = import.meta.env.VITE_OPS_ENV ?? 'dev';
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
      <button
        type="button"
        className="flex h-7 w-7 items-center justify-center rounded-full border border-app-border text-xs text-app-muted"
        aria-label="账号"
        title="账号（MVP-1 占位）"
      >
        运
      </button>
    </header>
  );
}
