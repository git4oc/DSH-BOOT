import { useState, type FormEvent } from 'react';
import { login } from '../api/auth';
import { ApiError, setToken } from '../api/client';
import { useRouter } from '../router';
import { ThemeSwitcher } from '../layout/ThemeSwitcher';
import { Badge } from '../ui/Badge';

const ROLES = ['ops-admin', 'ops-viewer'];

/** 登录页（/login）：POST /api/auth/login → 写 localStorage ops.token → 跳转总览；错误如实呈现，不伪造成功 */
export function LoginPage() {
  const { navigate } = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState(ROLES[0] ?? 'ops-admin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await login(username.trim(), password, role);
      setToken(result.token);
      navigate('/overview');
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message });
      } else {
        setError({ code: 'UNKNOWN', message: '登录失败——未知错误，请重试' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-app-bg text-app-text">
      {/* 主题三态在登录页同样生效（02 §6.3 切换器） */}
      <div className="flex justify-end p-3">
        <ThemeSwitcher />
      </div>
      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-sm rounded-lg border border-app-border bg-app-surface p-6 shadow-sm">
          <h1 className="text-base font-semibold">dsh-boot 运维管理台</h1>
          <p className="mt-0.5 text-app-muted">登录后进入控制台（令牌 1 小时有效，过期需重新登录）</p>
          <form onSubmit={submit} className="mt-5 space-y-3">
            <label className="block text-xs text-app-muted">
              用户名
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoComplete="username"
                className="mt-1 w-full rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-text"
              />
            </label>
            <label className="block text-xs text-app-muted">
              口令
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="mt-1 w-full rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-text"
              />
            </label>
            <label className="block text-xs text-app-muted">
              角色
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="mt-1 w-full rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-text"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              disabled={busy || !username.trim() || !password}
              className="w-full rounded bg-app-accent px-3 py-1.5 font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? '登录中…' : '登录'}
            </button>
          </form>
          {error && (
            <div className="mt-3 rounded border border-danger-border bg-danger-bg px-2 py-1.5 text-danger-fg" role="alert">
              <Badge tone="danger" dot>
                {error.code}
              </Badge>
              <p className="mt-1">{error.message}</p>
              <p className="mt-1 text-xs">
                {error.code === 'CREDENTIALS_INVALID'
                  ? '用户名或口令错误——请核对后重试（不自动重试）。'
                  : error.code === 'JWT_CHANNEL_UNCONFIGURED'
                    ? '用户令牌通道未注入配置——联系平台管理员处理。'
                    : error.code === 'BFF_UNREACHABLE'
                      ? 'ops-bff 未运行——登录请求失败，本页不伪造成功。'
                      : '请按错误码与详情处置后重试。'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
