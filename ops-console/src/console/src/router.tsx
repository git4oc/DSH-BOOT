import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from 'react';

/** MVP-1 轻量路由：history API + 模式匹配（/ext/:id/* 通配） */
interface RouterCtx {
  path: string;
  navigate: (to: string) => void;
}

const RouterContext = createContext<RouterCtx>({ path: '/', navigate: () => {} });

function currentPath(): string {
  const p = window.location.pathname;
  return p === '' ? '/' : p;
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const onPop = () => setPath(currentPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const navigate = useCallback((to: string) => {
    if (to === currentPath()) return;
    window.history.pushState({}, '', to);
    setPath(to);
    window.scrollTo(0, 0);
  }, []);
  return <RouterContext.Provider value={{ path, navigate }}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterCtx {
  return useContext(RouterContext);
}

interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
}

export function Link({ to, onClick, ...rest }: LinkProps) {
  const { navigate } = useRouter();
  return (
    <a
      href={to}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        // 保留浏览器修饰键行为（新标签页等）
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
      {...rest}
    />
  );
}

/** 模式匹配：'/ext/:id/*' 中 * 匹配零段或多段；命中返回参数，未命中返回 null */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const pSegs = path.split('?')[0].split('/').filter(Boolean);
  const aSegs = pattern.split('/').filter(Boolean);
  const params: Record<string, string> = {};
  for (let i = 0; i < aSegs.length; i++) {
    const a = aSegs[i];
    if (a === '*') return params;
    if (i >= pSegs.length) return null;
    if (a.startsWith(':')) {
      params[a.slice(1)] = decodeURIComponent(pSegs[i]);
    } else if (a !== pSegs[i]) {
      return null;
    }
  }
  if (pSegs.length > aSegs.length) return null;
  return params;
}
