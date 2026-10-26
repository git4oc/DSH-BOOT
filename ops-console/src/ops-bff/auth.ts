/**
 * ops-bff 鉴权 gate（MVP-1）：JWT + RBAC 复用平台 identity 模块，零平台层改动。
 *
 * 实现模式为**复制不引用**（防腐红线 4）：复制业务 BFF 参考实现
 * `apps/<biz>-bff/src/auth.ts:11-46` 的范式——相对路径 import 平台
 * control-plane identity 模块（与平台契约测试同款引用模式）；
 * 具体来源仓库标识见提交说明（源码零业务语义词，anti-corruption-check 白名单不含本文件）。
 *
 * - 登录：POST /api/auth/login 口令校验（timing-safe）→ signUserToken 签发用户令牌
 *   （sub/tenantId/role/workspaceIds/isolationGroupId/exp，HS256，secret = OPS_AUTH_SECRET）；
 * - 校验：verifyUserToken（签名/过期/畸形/吊销 fail-closed，HARD_REJECTION_CODES 口径原样透出，
 *   后台不自造平台拒绝码语义）+ rbacCheck（角色口径，未知角色拒绝 RBAC_ROLE_UNKNOWN）；
 * - 机读通道：OPS_AUTH_TOKEN 静态令牌保留；未注入时仅用户令牌通道。
 */
import {
  rbacCheck,
  signUserToken,
  verifyUserToken,
  type RbacPolicy,
  type UserTokenClaims,
} from "../../../packages/control-plane/src/identity-quota/identity.ts";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { OpsBffConfig } from "./config.ts";

/**
 * 后台 RBAC 策略（03-技术架构.md §4.2：运维角色是**配置数据**，不是平台代码；
 * 未知角色一律拒绝 RBAC_ROLE_UNKNOWN）。只读角色沙箱上限 read-only。
 */
export const OPS_RBAC: RbacPolicy = {
  roles: {
    "ops-admin": {
      scenarios: ["ops-console"],
      plugins: [],
      tools: [],
      mcpConnectors: [],
      sandboxModeCeiling: "workspace-write",
    },
    "ops-viewer": {
      scenarios: ["ops-console"],
      plugins: [],
      tools: [],
      mcpConnectors: [],
      sandboxModeCeiling: "read-only",
    },
  },
};

/** 登录口令校验（timing-safe；expected 未配置时一律拒绝）。 */
export function verifyPassword(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** 登录签发用户令牌（sub=username；secret 未配置时抛错，登录路由前置 503 拦截）。 */
export function issueUserToken(config: OpsBffConfig, username: string, role: string): string {
  if (!config.authSecret) throw new Error("OPS_AUTH_SECRET 未注入，用户令牌通道不可用");
  return signUserToken(
    {
      sub: username,
      tenantId: "default",
      role,
      workspaceIds: ["local"],
      isolationGroupId: "default",
      exp: Math.floor(Date.now() / 1000) + config.userTokenTtlSeconds,
    },
    config.authSecret,
  );
}

export interface AuthOutcome {
  ok: boolean;
  /** 平台 HARD_REJECTION_CODES 口径拒绝原因码（JWT_*、RBAC_*；可诊断呈现）。 */
  reason?: string;
  /** 命中机读通道（静态令牌）时为 true。 */
  viaMachineToken?: boolean;
  /** 用户令牌 claims（供管理动作审计五元组按操作者构造；机读通道为 undefined）。 */
  claims?: UserTokenClaims;
}

/**
 * 请求级鉴权：机读静态令牌 → verifyUserToken → rbacCheck。
 * fail-closed：无令牌、畸形、签名不符、过期、未知角色一律拒绝。
 */
export function authenticate(config: OpsBffConfig, token: string | undefined): AuthOutcome {
  if (!token || token.length === 0) return { ok: false, reason: "TOKEN_MISSING" };
  // 机读通道：静态令牌 timing-safe 比对。
  if (config.machineToken) {
    const provided = Buffer.from(token, "utf8");
    const required = Buffer.from(config.machineToken, "utf8");
    if (provided.length === required.length && timingSafeEqual(provided, required)) {
      return { ok: true, viaMachineToken: true };
    }
  }
  // 用户令牌通道：verifyUserToken（签名/过期/畸形 fail-closed）+ rbacCheck（角色口径）。
  if (!config.authSecret) return { ok: false, reason: "JWT_CHANNEL_UNCONFIGURED" };
  const verified = verifyUserToken(token, config.authSecret);
  if (!verified.ok) return { ok: false, reason: verified.reason };
  const claims = verified.claims;
  if (!claims) return { ok: false, reason: "JWT_MALFORMED" };
  const allowed = rbacCheck(OPS_RBAC, claims.role, { scenario: "ops-console" });
  if (!allowed.allowed) return { ok: false, reason: allowed.reason };
  return { ok: true, claims };
}

// ─────────────────────────── 扩展嵌入令牌（MVP-4 t30） ───────────────────────────
//
// 浏览器动态 import()（扩展内容槽加载扩展模块）无法附加 Authorization 头，扩展资产路径
// /api/ext/<id>/* 因此增加**嵌入令牌**通道：短 TTL（缺省 300s）、HS256 签名、绑定
// extId（换路径即失效）、typ=ext-embed（与用户令牌互不可用）。签发仅经已鉴权的
// GET /api/extensions/:id/embed-token；校验 fail-closed：签名/过期/typ/extId 任一不符拒绝。

function base64url(input: Buffer): string {
  return input.toString("base64url");
}

/** 签发扩展嵌入令牌（短 TTL、绑定 extId；secret 未配置时抛错，路由前置 503 拦截）。 */
export function issueEmbedToken(config: OpsBffConfig, extId: string, sub: string, role: string): string {
  if (!config.authSecret) throw new Error("OPS_AUTH_SECRET 未注入，嵌入令牌通道不可用");
  const header = base64url(Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" }), "utf8"));
  const payload = base64url(
    Buffer.from(
      JSON.stringify({
        typ: "ext-embed",
        extId,
        sub,
        role,
        exp: Math.floor(Date.now() / 1000) + config.embedTokenTtlSeconds,
      }),
      "utf8",
    ),
  );
  const signature = createHmac("sha256", config.authSecret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

export type EmbedTokenVerification =
  | { ok: true; sub: string; role: string }
  | { ok: false; reason: string };

/** 校验扩展嵌入令牌（fail-closed：签名 timing-safe / typ / extId 绑定 / 过期任一不符拒绝）。 */
export function verifyEmbedToken(token: string | undefined, secret: string | undefined, extId: string): EmbedTokenVerification {
  if (!token || token.length === 0) return { ok: false, reason: "EMBED_TOKEN_MISSING" };
  if (!secret) return { ok: false, reason: "EMBED_TOKEN_CHANNEL_UNCONFIGURED" };
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "EMBED_TOKEN_MALFORMED" };
  const [header, payload, signature] = parts;
  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  const provided = Buffer.from(signature, "utf8");
  const required = Buffer.from(expected, "utf8");
  if (provided.length !== required.length || !timingSafeEqual(provided, required)) {
    return { ok: false, reason: "EMBED_TOKEN_SIGNATURE_INVALID" };
  }
  let claims: { typ?: string; extId?: string; sub?: string; role?: string; exp?: number };
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as typeof claims;
  } catch {
    return { ok: false, reason: "EMBED_TOKEN_MALFORMED" };
  }
  if (claims.typ !== "ext-embed") return { ok: false, reason: "EMBED_TOKEN_TYPE_INVALID" };
  if (claims.extId !== extId) return { ok: false, reason: "EMBED_TOKEN_EXT_MISMATCH" };
  if (typeof claims.exp !== "number" || claims.exp * 1000 < Date.now()) {
    return { ok: false, reason: "EMBED_TOKEN_EXPIRED" };
  }
  if (typeof claims.sub !== "string" || typeof claims.role !== "string") {
    return { ok: false, reason: "EMBED_TOKEN_MALFORMED" };
  }
  return { ok: true, sub: claims.sub, role: claims.role };
}
