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
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WormAuditLog, type AuditEvent } from "../../../dsh-boot/packages/control-plane/src/session-ops/session-ops.ts";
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
    machineToken: undefined,
    userTokenTtlSeconds: 3600,
    env: "development",
    ...overrides,
  };
}

async function startServer(config: OpsBffConfig, auditLog?: OpsBffDeps["auditLog"]) {
  const server = createOpsBffServer({ config, version: "test", fixturesDir, auditLog });
  await new Promise<void>((resolve) => server.listen(config.port, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function login(port: number, password: string, username = "ops-admin") {
  const r = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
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
