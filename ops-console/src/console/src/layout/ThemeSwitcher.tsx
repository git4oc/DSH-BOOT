import { useEffect, useRef, useState } from 'react';
import { useTheme, type ThemeMode } from '../theme';

const OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'light', label: '亮色' },
  { value: 'dark', label: '暗色' },
  { value: 'system', label: '跟随系统' },
];

function modeIcon(mode: ThemeMode): string {
  if (mode === 'light') return '☀';
  if (mode === 'dark') return '☾';
  return '◐';
}

/** 主题三态切换器（02 §6.3）：顶栏右侧图标按钮（三态下拉），localStorage（ui.theme）持久化 */
export function ThemeSwitcher() {
  const { mode, setMode } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="flex h-7 items-center gap-1 rounded border border-app-border px-2 text-xs text-app-muted hover:bg-app-hover hover:text-app-text"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="主题切换"
      >
        <span aria-hidden="true">{modeIcon(mode)}</span>
        {OPTIONS.find((o) => o.value === mode)?.label}
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute right-0 z-50 mt-1 w-32 overflow-hidden rounded-md border border-app-border bg-app-surface shadow-md"
        >
          {OPTIONS.map((o) => (
            <li key={o.value} role="option" aria-selected={o.value === mode}>
              <button
                type="button"
                onClick={() => {
                  setMode(o.value);
                  setOpen(false);
                }}
                className={`block w-full px-3 py-1.5 text-left text-xs hover:bg-app-hover ${
                  o.value === mode ? 'text-app-accent' : 'text-app-text'
                }`}
              >
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
