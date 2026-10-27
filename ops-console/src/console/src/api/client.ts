// ops-bff HTTP 客户端：默认同源 /api（dev 下由 Vite 代理到 ops-bff）；
// 可用 VITE_OPS_API_BASE 覆盖为 bff 直连地址。
export const API_BASE: string = import.meta.env.VITE_OPS_API_BASE ?? '/api';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const TOKEN_KEY = 'ops.token';

/** 读取本地令牌（ops-bff /api/* 鉴权 gate：verifyUserToken）。 */
export function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** 写入本地令牌（登录成功后调用）。 */
export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* localStorage 不可用：会话内仍可用，刷新后需重新登录 */
  }
}

/** 清除本地令牌（登出时调用）。 */
export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 忽略 */
  }
}

/** Bearer 令牌头；令牌缺失时不附带（BFF 返回 401 由调用方如实呈现）。 */
export function authHeaders(): Record<string, string> {
  const token = readToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchJson<T>(path: string, init?: RequestInit, timeoutMs = 4000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { Accept: 'application/json', ...authHeaders(), ...(init?.headers ?? {}) },
      signal: controller.signal,
    });
    if (!res.ok) {
      // BFF 错误体如实透出：{ error, detail }（如 401 CREDENTIALS_INVALID / 503 JWT_CHANNEL_UNCONFIGURED）
      let code = `HTTP_${res.status}`;
      let message = `ops-bff 响应异常：HTTP ${res.status}`;
      try {
        const body = (await res.json()) as { error?: unknown; detail?: unknown };
        if (typeof body.error === 'string' && body.error) code = body.error;
        if (typeof body.detail === 'string' && body.detail) message = `${body.detail}（HTTP ${res.status}）`;
      } catch {
        /* 非 JSON 错误体：保留默认消息 */
      }
      if (res.status === 401 && window.location.pathname !== '/login') {
        // 会话过期（401）：清除本地令牌并回登录页重新登录，而非各页挂"占位数据"徽标。
        // 登录接口自身的 401（凭据错误）不触发——此时已在 /login 路径，错误由表单如实呈现。
        clearToken();
        window.location.assign('/login');
      }
      throw new ApiError(res.status, code, message);
    }
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, 'BFF_UNREACHABLE', 'ops-bff 不可达（未启动或网络异常）');
  } finally {
    clearTimeout(timer);
  }
}

export async function postJson<T>(path: string, body: unknown, timeoutMs = 8000): Promise<T> {
  return fetchJson<T>(
    path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    timeoutMs,
  );
}
