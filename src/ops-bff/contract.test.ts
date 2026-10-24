/**
 * ops-bff MVP-1 契约测试（node:test，零新增依赖）。
 *
 * 覆盖承诺（每条承诺一个测试，不伪造通过）：
 * - /health：平台不可达时仍 200 且如实标注 reachable:false
 * - /api/auth/login：错误口令 401 / 正确口令 200+token / 缺 authSecret 503 fail-closed
 * - /api/extensions：无 token 401；有 token 200（合法 manifest 入册 + 非法 R3 拒绝披露）
 * - /api/approvals：平台不可达 → 502 PLATFORM_UNAVAILABLE（fail-closed，不伪造数据）
 * - /api/overview：平台不可达 → 200 逐指标 available:false（如实标注）
 */
import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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

async function startServer(config: OpsBffConfig) {
  const server = createOpsBffServer({ config, version: "test", fixturesDir });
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
