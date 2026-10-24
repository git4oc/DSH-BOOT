/**
 * 平台控制面客户端（无状态：单次尝试、fail-closed、不自动重试）。
 *
 * - API 路径与平台 SDK 34 操作契约对齐（packages/sdk/src/index.ts，生成物不手写）：
 *   listApprovals → GET /v1/approvals、decideApproval → POST /v1/sessions/{id}/approvals/{aid}、
 *   getUsage → GET /v1/usage、listWorkspaces → GET /v1/workspaces；
 * - dev 拓扑（dev:up 网关桩 :7301）仅实现 /healthz 与 /internal/kernel/*，
 *   /v1/* 业务会话面在 dev 桩上**不可用**——非 2xx 响应定性为 PLATFORM_UNAVAILABLE
 *   并如实标注环境差异，不伪造数据（AGENTS.md：不伪造通过）。
 */
import type { OpsBffConfig } from "./config.ts";

/** 单次平台调用结果（无重试；non-2xx 即失败，原样保留状态码供诊断）。 */
export interface PlatformResult<T> {
  ok: boolean;
  status: number;
  body: T | undefined;
  /** 网络/超时失败的诊断（如 ECONNREFUSED、TIMEOUT）。 */
  transportError?: string;
}

const REQUEST_TIMEOUT_MS = 5000;

/** 单次平台调用：超时/网络错误即 fail-closed，不自动重试。 */
export async function callPlatform<T>(
  config: OpsBffConfig,
  path: string,
  init: { method: string; body?: unknown },
): Promise<PlatformResult<T>> {
  try {
    const response = await fetch(`${config.platformBaseUrl}${path}`, {
      method: init.method,
      headers: init.body === undefined ? undefined : { "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await response.text();
    let body: T | undefined;
    try {
      body = text.length > 0 ? (JSON.parse(text) as T) : undefined;
    } catch {
      body = undefined;
    }
    return { ok: response.ok, status: response.status, body };
  } catch (error) {
    const reason = error instanceof Error ? error.name : String(error);
    return { ok: false, status: 0, body: undefined, transportError: reason };
  }
}

/** 平台健康探测（GET /healthz）：/health 与 /api/overview 的可达性依据。 */
export async function getPlatformHealth(config: OpsBffConfig): Promise<{ reachable: boolean; detail: string }> {
  const result = await callPlatform<unknown>(config, "/healthz", { method: "GET" });
  if (result.ok) return { reachable: true, detail: "platform healthz ok" };
  if (result.transportError !== undefined) {
    return { reachable: false, detail: `platform unreachable: ${result.transportError}` };
  }
  return { reachable: false, detail: `platform healthz status ${result.status}` };
}

/** 审批收件箱（SDK listApprovals → GET /v1/approvals）。 */
export function listApprovals(config: OpsBffConfig): Promise<PlatformResult<unknown>> {
  return callPlatform<unknown>(config, "/v1/approvals", { method: "GET" });
}

/** 审批决策（SDK decideApproval → POST /v1/sessions/{id}/approvals/{aid}；请求体原样透传）。 */
export function decideApproval(
  config: OpsBffConfig,
  sessionId: string,
  approvalId: string,
  body: unknown,
): Promise<PlatformResult<unknown>> {
  const path = `/v1/sessions/${encodeURIComponent(sessionId)}/approvals/${encodeURIComponent(approvalId)}`;
  return callPlatform<unknown>(config, path, { method: "POST", body });
}

/** 用量（SDK getUsage → GET /v1/usage）。 */
export function getUsage(config: OpsBffConfig): Promise<PlatformResult<unknown>> {
  return callPlatform<unknown>(config, "/v1/usage", { method: "GET" });
}

/** 工作区列表（SDK listWorkspaces → GET /v1/workspaces）。 */
export function listWorkspaces(config: OpsBffConfig): Promise<PlatformResult<unknown>> {
  return callPlatform<unknown>(config, "/v1/workspaces", { method: "GET" });
}
