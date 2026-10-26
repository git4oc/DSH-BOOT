import { useEffect, type ReactNode } from 'react';

/** 右侧滑出详情抽屉（02 §2.1）：lg 75% / xl 60% / md 以下全屏；Esc 关闭、焦点回原处 */
export function Drawer({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => prev?.focus();
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="absolute inset-y-0 right-0 flex w-full flex-col border-l border-app-border bg-app-surface shadow-xl lg:w-3/4 xl:w-3/5"
      >
        <header className="flex items-center justify-between border-b border-app-border px-4 py-2.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-app-muted hover:bg-app-hover hover:text-app-text"
          >
            关闭（Esc）
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
      </section>
    </div>
  );
}
