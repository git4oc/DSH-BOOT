/**
 * ops-bff MVP-1/MVP-2 契约测试（node:test，零新增依赖）。
 *
 * 覆盖承诺（每条承诺一个测试，不伪造通过）：
 * - /health：平台不可达时仍 200 且如实标注 reachable:false
 * - /api/auth/login：错误口令 401 / 正确口令 200+token / 缺 authSecret 503 fail-closed
 * - /api/extensions：无 token 401；有 token 200（合法 manifest 入册 + 非法 R3 拒绝披露）
 * - /api/approvals：平台不可达 → 502 PLATFORM_UNAVAILABLE（fail-closed，不伪造数据）
 * - /api/overview：平台不可达 → 200 逐指标 available:false（如实标注）
 * - /api/audit（MVP-2）：无 token 401；注入预填充链 → 五元组过滤 + 完整性连续；
 *   过滤不命中 → 空；审计通道不可用 → 503 fail-closed
 * - /api/audit/export（MVP-2）：JSON/CSV 均带 Content-Disposition attachment + 完整性元数据
 * - /api/audit/integrity（MVP-2）：哈希链连续 + WORM 内存态边界如实标注（persisted:false）
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WormAuditLog, type AuditEvent } from "../../../packages/control-plane/src/session-ops/session-ops.ts";
import { createOpsBffServer, type OpsBffDeps } from "./server.ts";
import type { OpsBffConfig } from "./config.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, "..", "extensions", "fixtures");

/** 故意不可达的平台基址：验证 fail-closed 与如实标注，不依赖平台可用性。 */
const UNREACHABLE_PLATFORM = "http://127.0.0.1:59999";

function baseConfig(overrides: Partial<OpsBffConfig> = {}): OpsBffConfig {
  return {
    platformBaseUrl: UNREACHABLE_PLATFORM,
    port: 0,
    authSecret: "test-secret",
    authPassword: "test-pass",
    registryPath: undefined,
    machineToken: undefined,
    userTokenTtlSeconds: 3600,
    embedTokenTtlSeconds: 300,
    env: "development",
    ...overrides,
  };
}

async function startServer(config: OpsBffConfig, auditLog?: OpsBffDeps["auditLog"], cliExecutor?: OpsBffDeps["cliExecutor"]) {
  const server = createOpsBffServer({ config, version: "test", fixturesDir, auditLog, cliExecutor });
  await new Promise<void>((resolve) => server.listen(config.port, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function login(port: number, password: string, username = "ops-admin", role = "ops-admin") {
  const r = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password, role }),
  });
  return { status: r.status, body: (await r.json()) as { token?: string; error?: string } };
}

test("GET /health 平台不可达 → 200 degraded 且如实标注 reachable:false（不误报健康）", async () => {
  const s = await startServer(baseConfig());
  try {
    const r = await fetch(`http://127.0.0.1:${s.port}/health`);
    const body = (await r.json()) as { status?: string; platform?: { reachable?: boolean } };
    assert.equal(r.status, 200);
    assert.equal(body.status, "degraded");
    assert.equal(body.platform?.reachable, false);
  } finally {
    await s.close();
  }
});

test("POST /api/auth/login 错误口令 → 401", async () => {
  const s = await startServer(baseConfig());
  try {
    const { status } = await login(s.port, "wrong-password");
    assert.equal(status, 401);
  } finally {
    await s.close();
  }
});

test("POST /api/auth/login 正确口令 → 200 并签发 token", async () => {
  const s = await startServer(baseConfig());
  try {
    const { status, body } = await login(s.port, "test-pass");
    assert.equal(status, 200);
    assert.equal(typeof body.token, "string");
    assert.ok(body.token && body.token.length > 0);
  } finally {
    await s.close();
  }
});

test("POST /api/auth/login 缺 authSecret → 503 JWT 通道不可用（fail-closed 不降级）", async () => {
  const s = await startServer(baseConfig({ authSecret: undefined }));
  try {
    const { status, body } = await login(s.port, "test-pass");
    assert.equal(status, 503);
    assert.match(body.error ?? "", /JWT_CHANNEL/);
  } finally {
    await s.close();
  }
});

test("GET /api/extensions 无 token → 401（gate fail-closed）", async () => {
  const s = await startServer(baseConfig());
  try {
    const r = await fetch(`http://127.0.0.1:${s.port}/api/extensions`);
    assert.equal(r.status, 401);
  } finally {
    await s.close();
  }
});

test("GET /api/extensions 有 token → 200：合法 manifest 入册 + 非法 R3 拒绝披露", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/extensions`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as {
      extensions: unknown[];
      rejected: { file: string; reasons: string[] }[];
    };
    assert.equal(r.status, 200);
    assert.ok(data.extensions.length >= 1, "至少一个合法 manifest 入册");
    assert.ok(
      data.rejected.length >= 1,
      "fixtures 中违反 R3 的非法 manifest 必须被拒绝并披露原因",
    );
    assert.ok(
      data.rejected.every((x) => Array.isArray(x.reasons) && x.reasons.length > 0),
      "拒绝原因必须披露",
    );
  } finally {
    await s.close();
  }
});

test("ENG-067: 扩展清单 links 声明——合法透传 + javascript: 注入 R8 拒绝（fail-closed）", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/extensions`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as {
      extensions: { manifest: { id: string; links?: { label: string; url: string }[] } }[];
      rejected: { file: string; reasons: string[] }[];
    };
    assert.equal(r.status, 200);
    const linksExt = data.extensions.find((e) => e.manifest.id === "docs-links-extension");
    assert.ok(linksExt, "合法 links manifest 入册");
    assert.equal(linksExt.manifest.links?.[0]?.url, "https://example.com/architecture", "links 原样透传");
    const bad = data.rejected.find((x) => x.file.includes("invalid-links"));
    assert.ok(bad, "javascript: 注入的 links manifest 必须拒绝");
    assert.ok(bad.reasons.some((x) => x.includes("R8")), "拒绝原因披露 R8");
  } finally {
    await s.close();
  }
});

test("GET /api/approvals 平台不可达 → 502 PLATFORM_UNAVAILABLE（fail-closed 不伪造）", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/approvals`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as { error?: string; note?: string };
    assert.equal(r.status, 502);
    assert.equal(data.error, "PLATFORM_UNAVAILABLE");
    assert.ok(data.note && data.note.length > 0, "环境差异必须如实标注");
  } finally {
    await s.close();
  }
});

test("GET /api/overview 平台不可达 → 200 逐指标 available:false（如实标注）", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/overview`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as {
      metrics: Record<string, { available?: boolean }>;
    };
    assert.equal(r.status, 200);
    assert.ok(Object.keys(data.metrics).length > 0, "指标聚合非空");
    assert.ok(
      Object.values(data.metrics).every((m) => m.available === false),
      "平台不可达时每个指标必须 available:false，不伪造数据",
    );
  } finally {
    await s.close();
  }
});

// ── MVP-2 审计检索台（只读）──────────────────────────────────────────────

/** 预填充 WORM 审计链：两条真实管理动作事件（平台 WormAuditLog 模块）。 */
function seededAuditLog(): WormAuditLog {
  const log = new WormAuditLog();
  const base = { tenantId: "t-ops", isolationGroupId: "iso-1", workspaceId: "-", agentId: "ops-admin", serverName: "ops-bff" };
  const events: AuditEvent[] = [
    { ...base, auditClass: "approval", rawName: "approvals/appr-1/decide", at: 1_700_000_000_000 },
    { ...base, auditClass: "policy-change", rawName: "extensions/reload", at: 1_700_000_001_000 },
  ];
  for (const event of events) log.append(event);
  return log;
}

test("GET /api/audit 无 token → 401（gate fail-closed）", async () => {
  const s = await startServer(baseConfig(), seededAuditLog());
  try {
    const r = await fetch(`http://127.0.0.1:${s.port}/api/audit`);
    assert.equal(r.status, 401);
  } finally {
    await s.close();
  }
});

test("GET /api/audit 注入预填充链 → 200：五元组过滤命中 + 哈希链连续 + 数据源如实标注", async () => {
  const s = await startServer(baseConfig(), seededAuditLog());
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/audit?auditClass=approval&agentId=ops-admin&tenantId=t-ops&atFrom=1699999999000&atTo=1700000000000`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as {
      source?: { chain?: string; platformApi?: { available?: boolean; reason?: string } };
      total?: number;
      events: { event: { auditClass: string; rawName: string }; hash: string }[];
      integrity?: { continuous?: boolean; events?: number };
    };
    assert.equal(r.status, 200);
    assert.equal(data.total, 1, "五元组过滤应恰好命中 approval 一条");
    assert.equal(data.events[0]?.event.auditClass, "approval");
    assert.equal(data.events[0]?.event.rawName, "approvals/appr-1/decide");
    assert.match(data.events[0]?.hash ?? "", /^[0-9a-f]{64}$/, "链哈希为 sha256 hex");
    assert.equal(data.integrity?.continuous, true, "哈希链重算连续");
    assert.equal(data.integrity?.events, 2, "完整性元数据覆盖全链事件数");
    assert.equal(data.source?.chain, "ops-bff-in-process-worm");
    assert.equal(data.source?.platformApi?.available, false, "平台侧审计读 API 缺口必须如实标注");
    assert.ok(data.source?.platformApi?.reason && data.source.platformApi.reason.length > 0, "数据源边界必须披露原因");
  } finally {
    await s.close();
  }
});

test("GET /api/audit 过滤不命中 → 200 events 空数组（不伪造数据）", async () => {
  const s = await startServer(baseConfig(), seededAuditLog());
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/audit?agentId=nobody`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as { total?: number; events: unknown[] };
    assert.equal(r.status, 200);
    assert.equal(data.total, 0);
    assert.equal(data.events.length, 0);
  } finally {
    await s.close();
  }
});

test("GET /api/audit 审计通道不可用 → 503 AUDIT_WORM_UNAVAILABLE（fail-closed）", async () => {
  const log = seededAuditLog();
  log.available = false;
  const s = await startServer(baseConfig(), log);
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/audit`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as { error?: string };
    assert.equal(r.status, 503);
    assert.equal(data.error, "AUDIT_WORM_UNAVAILABLE");
  } finally {
    await s.close();
  }
});

test("GET /api/audit/export JSON → 200 Content-Disposition attachment + 完整性元数据", async () => {
  const s = await startServer(baseConfig(), seededAuditLog());
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/audit/export`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="audit-export-.*\.json"$/, "必须触发下载");
    assert.match(r.headers.get("content-type") ?? "", /application\/json/);
    const data = (await r.json()) as {
      exportedAt?: string;
      integrity?: { continuous?: boolean; events?: number; headHash?: string };
      events: { hash: string }[];
    };
    assert.equal(data.integrity?.continuous, true);
    assert.equal(data.integrity?.events, 2);
    assert.match(data.integrity?.headHash ?? "", /^[0-9a-f]{64}$/);
    assert.equal(data.events.length, 2);
    assert.equal(typeof data.exportedAt, "string");
  } finally {
    await s.close();
  }
});

test("GET /api/audit/export?format=csv → 200 text/csv + 表头与逐事件行", async () => {
  const s = await startServer(baseConfig(), seededAuditLog());
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/audit/export?format=csv`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="audit-export-.*\.csv"$/);
    assert.match(r.headers.get("content-type") ?? "", /text\/csv/);
    const text = (await r.text()).trimEnd();
    const lines = text.split("\n");
    assert.equal(lines.length, 3, "表头 + 两条事件行");
    assert.match(lines[0] ?? "", /^index,hash,auditClass,tenantId,/);
    assert.match(lines[1] ?? "", /^0,[0-9a-f]{64},approval,/);
  } finally {
    await s.close();
  }
});

test("GET /api/audit/integrity → 200 哈希链连续 + WORM 内存态边界如实标注（persisted:false）", async () => {
  const s = await startServer(baseConfig(), seededAuditLog());
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/audit/integrity`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as {
      continuous?: boolean;
      events?: number;
      persisted?: boolean;
      note?: string;
      headHash?: string;
    };
    assert.equal(r.status, 200);
    assert.equal(data.continuous, true, "哈希链重算连续");
    assert.equal(data.events, 2);
    assert.match(data.headHash ?? "", /^[0-9a-f]{64}$/);
    assert.equal(data.persisted, false, "WORM 内存态必须如实标注 persisted:false");
    assert.match(data.note ?? "", /内存态/, "持久性边界提示必须如实披露");
  } finally {
    await s.close();
  }
});

// ── MVP-3 扩展注册 API + 资产反向代理（03-技术架构.md §3.3 R1-R7）────────────

/** 合法 manifest 基线（全量 R1-R7 通过）。 */
function validManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "sample-ext",
    version: "0.1.0",
    title: "样例扩展",
    nav: { group: "扩展", order: 1, routePrefix: "/ext/sample-ext" },
    permissions: { roles: ["ops-admin"], sdkOperations: ["listWorkspaces"] },
    mount: { kind: "route" },
    api: { baseUrl: "/api/ext/sample-ext/", upstream: "http://127.0.0.1:7301" },
    ...overrides,
  };
}

async function register(port: number, token: string, manifest: unknown) {
  const r = await fetch(`http://127.0.0.1:${port}/api/extensions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(manifest),
  });
  return { status: r.status, body: (await r.json()) as { error?: string; reasons?: string[]; registered?: unknown } };
}

test("POST /api/extensions 无 token → 401（gate fail-closed）", async () => {
  const s = await startServer(baseConfig());
  try {
    const r = await fetch(`http://127.0.0.1:${s.port}/api/extensions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validManifest()),
    });
    assert.equal(r.status, 401);
  } finally {
    await s.close();
  }
});

test("POST /api/extensions viewer 角色 → 403（注册仅 ops-admin，§3.3）", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass", "viewer1", "ops-viewer");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/extensions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${body.token}` },
      body: JSON.stringify(validManifest()),
    });
    assert.equal(r.status, 403);
  } finally {
    await s.close();
  }
});

test("POST /api/extensions 注册成功 → 201 + GET 列表可见（内存注册表与 fixtures 合并，persisted:false 如实标注）", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const reg = await register(s.port, body.token ?? "", validManifest());
    assert.equal(reg.status, 201);
    assert.ok(reg.body?.registered !== undefined, "注册成功返回入册条目");
    const list = await fetch(`http://127.0.0.1:${s.port}/api/extensions`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await list.json()) as {
      extensions: { manifest: { id: string }; source: string; integrityHash: string }[];
      rejected: unknown[];
      registry?: { persisted?: boolean; note?: string };
    };
    const sample = data.extensions.find((e) => e.manifest.id === "sample-ext");
    assert.ok(sample, "注册的扩展必须在清单可见");
    assert.equal(sample?.source, "registry");
    assert.match(sample?.integrityHash ?? "", /^[0-9a-f]{128}$/, "入册即计算 sha512 完整性哈希（R7）");
    assert.ok(data.extensions.length >= 2, "与 fixtures 合并展示");
    assert.equal(data.registry?.persisted, false, "内存态注册表必须如实标注 persisted:false");
    assert.match(data.registry?.note ?? "", /内存态/, "持久性边界必须如实披露");
  } finally {
    await s.close();
  }
});

test("R1 非法 id → 422 EXT_ID_INVALID；同 id 同 version → 422 EXT_VERSION_DUPLICATE（不静默覆盖）", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const invalid = await register(s.port, body.token ?? "", validManifest({ id: "Bad_Id!" }));
    assert.equal(invalid.status, 422);
    assert.ok(invalid.body?.reasons?.some((r) => r.startsWith("EXT_ID_INVALID")), "R1 拒绝原因码必须披露");
    const duplicate = await register(s.port, body.token ?? "", validManifest({ id: "demo-extension", version: "0.1.0" }));
    assert.equal(duplicate.status, 422);
    assert.ok(duplicate.body?.reasons?.some((r) => r.startsWith("EXT_VERSION_DUPLICATE")), "fixtures 同 id 同 version 拒绝");
  } finally {
    await s.close();
  }
});

test("R2 baseUrl 错误 → 422 EXT_API_PREFIX_INVALID；同 id 升级（版本只增）→ 201 不误报前缀冲突", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const invalid = await register(s.port, body.token ?? "", validManifest({ api: { baseUrl: "/api/wrong/", upstream: "http://127.0.0.1:7301" } }));
    assert.equal(invalid.status, 422);
    assert.ok(invalid.body?.reasons?.some((r) => r.startsWith("EXT_API_PREFIX_INVALID")));
    const upgrade = await register(s.port, body.token ?? "", validManifest({
      id: "demo-extension",
      version: "0.2.0",
      nav: { group: "扩展", order: 1, routePrefix: "/ext/demo-extension" },
      api: { baseUrl: "/api/ext/demo-extension/", upstream: "http://127.0.0.1:7301" },
    }));
    assert.equal(upgrade.status, 201, "同 id 升级版本只增不改，不构成前缀冲突");
  } finally {
    await s.close();
  }
});

test("R3 routePrefix 错误 → 422 EXT_ROUTE_INVALID", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const invalid = await register(s.port, body.token ?? "", validManifest({ nav: { group: "扩展", order: 1, routePrefix: "/ext/other" } }));
    assert.equal(invalid.status, 422);
    assert.ok(invalid.body?.reasons?.some((r) => r.startsWith("EXT_ROUTE_INVALID")));
  } finally {
    await s.close();
  }
});

test("R4 未知角色 → 422 EXT_ROLE_UNKNOWN", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const invalid = await register(s.port, body.token ?? "", validManifest({ permissions: { roles: ["biz-admin"], sdkOperations: ["listWorkspaces"] } }));
    assert.equal(invalid.status, 422);
    assert.ok(invalid.body?.reasons?.some((r) => r.startsWith("EXT_ROLE_UNKNOWN")));
  } finally {
    await s.close();
  }
});

test("R5 未知 SDK 操作 → 422 EXT_SDK_OPERATION_UNKNOWN", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const invalid = await register(s.port, body.token ?? "", validManifest({ permissions: { roles: ["ops-admin"], sdkOperations: ["deleteEverything"] } }));
    assert.equal(invalid.status, 422);
    assert.ok(invalid.body?.reasons?.some((r) => r.startsWith("EXT_SDK_OPERATION_UNKNOWN")));
  } finally {
    await s.close();
  }
});

test("R6 iframe 缺 assetUrl → 422 EXT_MOUNT_INVALID；生产环境 http 资产 → 422 EXT_ASSET_INSECURE", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const noAsset = await register(s.port, body.token ?? "", validManifest({ mount: { kind: "iframe" } }));
    assert.equal(noAsset.status, 422);
    assert.ok(noAsset.body?.reasons?.some((r) => r.startsWith("EXT_MOUNT_INVALID")));
    const previousEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const insecure = await register(s.port, body.token ?? "", validManifest({ mount: { kind: "iframe", assetUrl: "http://ext.example.com/app" } }));
      assert.equal(insecure.status, 422);
      assert.ok(insecure.body?.reasons?.some((r) => r.startsWith("EXT_ASSET_INSECURE")), "生产环境远程资产必须 https");
    } finally {
      if (previousEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousEnv;
    }
  } finally {
    await s.close();
  }
});

test("R7 审计通道不可用 → 503 AUDIT_WORM_UNAVAILABLE，注册不发生（fail-closed）", async () => {
  const log = seededAuditLog();
  log.available = false;
  const s = await startServer(baseConfig(), log);
  try {
    const { body } = await login(s.port, "test-pass");
    const reg = await register(s.port, body.token ?? "", validManifest());
    assert.equal(reg.status, 503);
    assert.equal(reg.body?.error, "AUDIT_WORM_UNAVAILABLE");
    const list = await fetch(`http://127.0.0.1:${s.port}/api/extensions`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await list.json()) as { extensions: { manifest: { id: string } }[] };
    assert.ok(data.extensions.every((e) => e.manifest.id !== "sample-ext"), "注册失败不入册");
  } finally {
    await s.close();
  }
});

test("GET /api/ext/<id>/* 未注册 → 404 fail-closed 不反代", async () => {
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/ext/ghost-ext/asset.js`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as { error?: string };
    assert.equal(r.status, 404);
    assert.equal(data.error, "EXT_NOT_REGISTERED");
  } finally {
    await s.close();
  }
});

test("GET /api/ext/<id>/* 已注册 → 反代上游响应 + 归因三元组头传播（§4.3）", async () => {
  // 本地 upstream：响应固定内容并回显收到的归因头。
  const seen: { id?: string; operator?: string; tenant?: string } = {};
  const upstream = http.createServer((req, res) => {
    seen.id = req.headers["x-ext-id"] as string | undefined;
    seen.operator = req.headers["x-ext-operator"] as string | undefined;
    seen.tenant = req.headers["x-ext-tenant"] as string | undefined;
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("upstream-ok");
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const upstreamPort = (upstream.address() as AddressInfo).port;
  const s = await startServer(baseConfig());
  try {
    const { body } = await login(s.port, "test-pass");
    const manifest = validManifest({ api: { baseUrl: "/api/ext/sample-ext/", upstream: `http://127.0.0.1:${upstreamPort}` } });
    const reg = await register(s.port, body.token ?? "", manifest);
    assert.equal(reg.status, 201);
    const proxied = await fetch(`http://127.0.0.1:${s.port}/api/ext/sample-ext/asset.js?v=1`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    assert.equal(proxied.status, 200);
    assert.equal(await proxied.text(), "upstream-ok", "反代返回上游响应");
    assert.equal(seen.id, "sample-ext", "归因头 x-ext-id 随请求传播");
    assert.equal(seen.operator, "ops-admin", "归因头 x-ext-operator 随请求传播");
    assert.equal(seen.tenant, "default", "归因头 x-ext-tenant 随请求传播");
  } finally {
    await s.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

// ── 内核插件管理（dsh CLI 封装，executor 注入不真跑 CLI）────────────────────

import type { CliResult } from "./kernel-plugins.ts";

function okCli(stdout = ""): CliResult {
  return { ok: true, exitCode: 0, stdout, stderr: "" };
}

function failCli(exitCode = 1, stderr = "command failed"): CliResult {
  return { ok: false, exitCode, stdout: "", stderr };
}

async function pluginAction(port: number, token: string, action: "add" | "remove", body: unknown) {
  return fetch(`http://127.0.0.1:${port}/api/kernel-plugins/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

test("GET /api/kernel-plugins 无 token → 401（gate fail-closed）", async () => {
  const s = await startServer(baseConfig());
  try {
    const r = await fetch(`http://127.0.0.1:${s.port}/api/kernel-plugins`);
    assert.equal(r.status, 401);
  } finally {
    await s.close();
  }
});

test("GET /api/kernel-plugins 注入 executor → 200 source=cli-wrapper + pluginSet 解析（不真跑 CLI）", async () => {
  const stdout = JSON.stringify([{ dependencies: { "@deepseek-ai/dsh-web": { version: "1.0.0" } } }]);
  const s = await startServer(baseConfig(), undefined, async () => okCli(stdout));
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/kernel-plugins?profile=web`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as {
      source?: string;
      profile?: string;
      plugins: { name: string; version: string }[];
    };
    assert.equal(r.status, 200);
    assert.equal(data.source, "cli-wrapper", "source 必须如实标注 cli-wrapper");
    assert.equal(data.profile, "web");
    assert.equal(data.plugins.length, 1);
    assert.equal(data.plugins[0]?.name, "@deepseek-ai/dsh-web");
    assert.equal(data.plugins[0]?.version, "1.0.0");
  } finally {
    await s.close();
  }
});

test("GET /api/kernel-plugins CLI 不可用 → 503 CLI_WRAPPER_UNAVAILABLE（fail-closed）", async () => {
  const s = await startServer(baseConfig(), undefined, async () => ({ ok: false, unavailable: true, exitCode: -1, stdout: "", stderr: "ENOENT" }));
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await fetch(`http://127.0.0.1:${s.port}/api/kernel-plugins`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const data = (await r.json()) as { error?: string };
    assert.equal(r.status, 503);
    assert.equal(data.error, "CLI_WRAPPER_UNAVAILABLE");
  } finally {
    await s.close();
  }
});

test("POST /api/kernel-plugins/add 包名注入攻击 → 400（shell 元字符与选项注入一律拒绝）", async () => {
  const calls: string[][] = [];
  const s = await startServer(baseConfig(), undefined, async (args) => {
    calls.push([...args]);
    return okCli();
  });
  try {
    const { body } = await login(s.port, "test-pass");
    const injection = await pluginAction(s.port, body.token ?? "", "add", { profile: "web", pkg: "pkg; rm -rf /" });
    assert.equal(injection.status, 400, "shell 元字符注入必须拒绝");
    const option = await pluginAction(s.port, body.token ?? "", "add", { profile: "web", pkg: "pkg --evil" });
    assert.equal(option.status, 400, "选项注入必须拒绝");
    assert.equal(calls.length, 0, "被拒绝的请求绝不触达 CLI");
  } finally {
    await s.close();
  }
});

test("POST /api/kernel-plugins/add 白名单外与 profile 注入 → 400", async () => {
  const s = await startServer(baseConfig(), undefined, async () => okCli());
  try {
    const { body } = await login(s.port, "test-pass");
    const badPkg = await pluginAction(s.port, body.token ?? "", "add", { profile: "web", pkg: "Pkg Name!" });
    assert.equal(badPkg.status, 400);
    const badProfile = await pluginAction(s.port, body.token ?? "", "add", { profile: "web; reboot", pkg: "some-pkg" });
    assert.equal(badProfile.status, 400);
    const missing = await pluginAction(s.port, body.token ?? "", "add", { profile: "web" });
    assert.equal(missing.status, 400, "pkg 必填");
  } finally {
    await s.close();
  }
});

test("POST /api/kernel-plugins/add 成功 → 200 + WORM 审计写入（policy-change）", async () => {
  const calls: string[][] = [];
  const s = await startServer(baseConfig(), undefined, async (args) => {
    calls.push([...args]);
    return okCli();
  });
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await pluginAction(s.port, body.token ?? "", "add", { profile: "web", pkg: "@deepseek-ai/dsh-web" });
    assert.equal(r.status, 200);
    const data = (await r.json()) as { audit?: { hash?: string } };
    assert.match(data.audit?.hash ?? "", /^[0-9a-f]{64}$/, "管理动作必须返回 WORM 审计哈希");
    assert.equal(calls.length, 1, "CLI 恰好调用一次");
    assert.deepEqual(calls[0], ["plugin", "--profile", "web", "add", "@deepseek-ai/dsh-web"], "参数数组直传（无 shell 拼接）");
    const audit = await fetch(`http://127.0.0.1:${s.port}/api/audit?auditClass=policy-change`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const auditData = (await audit.json()) as { events: { event: { rawName: string; auditClass: string } }[] };
    assert.ok(
      auditData.events.some((e) => e.event.rawName === "kernel-plugin/@deepseek-ai/dsh-web" && e.event.auditClass === "policy-change"),
      "add 动作必须落 WORM 审计（policy-change，rawName=kernel-plugin/<pkg>）",
    );
  } finally {
    await s.close();
  }
});

test("POST /api/kernel-plugins/add pnpm 失败 → 502 透出退出码与 stderr（不伪造成功）", async () => {
  const s = await startServer(baseConfig(), undefined, async () => failCli(1, "pnpm: dependency resolution failed"));
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await pluginAction(s.port, body.token ?? "", "add", { profile: "web", pkg: "some-pkg" });
    const data = (await r.json()) as { error?: string; exitCode?: number; stderr?: string };
    assert.equal(r.status, 502);
    assert.equal(data.error, "CLI_COMMAND_FAILED");
    assert.equal(data.exitCode, 1);
    assert.match(data.stderr ?? "", /dependency resolution failed/);
  } finally {
    await s.close();
  }
});

test("POST /api/kernel-plugins/remove 成功 → 200 + WORM 审计写入", async () => {
  const calls: string[][] = [];
  const s = await startServer(baseConfig(), undefined, async (args) => {
    calls.push([...args]);
    return okCli();
  });
  try {
    const { body } = await login(s.port, "test-pass");
    const r = await pluginAction(s.port, body.token ?? "", "remove", { profile: "web", pkg: "@deepseek-ai/dsh-web" });
    assert.equal(r.status, 200);
    assert.deepEqual(calls[0], ["plugin", "--profile", "web", "remove", "@deepseek-ai/dsh-web"], "参数数组直传（无 shell 拼接）");
    const audit = await fetch(`http://127.0.0.1:${s.port}/api/audit?auditClass=policy-change`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    const auditData = (await audit.json()) as { events: { event: { rawName: string } }[] };
    assert.ok(
      auditData.events.some((e) => e.event.rawName === "kernel-plugin/@deepseek-ai/dsh-web"),
      "remove 动作必须落 WORM 审计",
    );
  } finally {
    await s.close();
  }
});

test("POST /api/kernel-plugins/add viewer 角色 → 403（仅 ops-admin）", async () => {
  const s = await startServer(baseConfig(), undefined, async () => okCli());
  try {
    const { body } = await login(s.port, "test-pass", "viewer1", "ops-viewer");
    const r = await pluginAction(s.port, body.token ?? "", "add", { profile: "web", pkg: "some-pkg" });
    assert.equal(r.status, 403);
  } finally {
    await s.close();
  }
});
