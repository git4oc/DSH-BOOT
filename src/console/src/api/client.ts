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

export async function fetchJson<T>(path: string, init?: RequestInit, timeoutMs = 4000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { Accept: 'application/json', ...(init?.headers ?? {}) },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new ApiError(res.status, `HTTP_${res.status}`, `ops-bff 响应异常：HTTP ${res.status}`);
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
