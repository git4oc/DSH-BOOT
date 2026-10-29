/**
 * 反向网关桩（`ENG-043`；设计 §6.3 反向 I/O 契约）。
 *
 * 端点清单与设计 §6.3 表格逐条对齐（`ENG-043` 判据①：路由表条目数 == 10）：
 *   1.  POST /internal/kernel/llm/stream        硬   模型调用（流式，显式终止帧）
 *   2.  POST /internal/kernel/llm/models        缓存 模型目录（TTL）
 *   3.  POST /internal/kernel/llm/resolve-model 硬   模型解析
 *   4.  POST /internal/kernel/llm/prepare-call  硬   调用准备
 *   5.  POST /internal/kernel/approval/request  硬   审批（须携带 sessionId/turnId/callId）
 *   6.  POST /internal/kernel/tool-audit        软   副作用台账 + 工具审计
 *   7.  POST /internal/kernel/skills/resolve    缓存 Skill 解析
 *   8.  POST /internal/kernel/usage             软   用量与一般审计
 *   9.  POST /internal/kernel/attest            硬（门禁） 域启动 attest；响应含降级级别
 *   10. ALL  /internal/egress/{kind}/{name}     硬   凭证代理出站
 *
 * 统一要求：缺归因头的请求返回 400（`ENG-008` 判据③）；protocolVersion 不兼容返回 426；
 * 硬端点 fail-closed；不存在 `/internal/kernel/tools/resolve`（工具强制已在挂载期完成）。
 * 故障旋钮（`ENG-043` 判据②）：TTFB 延迟、aborted、adapter error、审批不响应、端点不可达。
 */

import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createAttestStub, } from "./attest.ts";
import type { AttestStub } from "./attest.ts";
import type { FaultKnobs, StubOptions } from "./types.ts";

/** 设计 §6.3 的 10 个端点（方法 + 路径；egress 为 ALL + 参数化路径）。 */
export const GATEWAY_ROUTES: readonly { method: string; path: string; level: string }[] = [
  { method: "POST", path: "/internal/kernel/llm/stream", level: "硬" },
  { method: "POST", path: "/internal/kernel/llm/models", level: "缓存" },
  { method: "POST", path: "/internal/kernel/llm/resolve-model", level: "硬" },
  { method: "POST", path: "/internal/kernel/llm/prepare-call", level: "硬" },
  { method: "POST", path: "/internal/kernel/approval/request", level: "硬" },
  { method: "POST", path: "/internal/kernel/tool-audit", level: "软" },
  { method: "POST", path: "/internal/kernel/skills/resolve", level: "缓存" },
  { method: "POST", path: "/internal/kernel/usage", level: "软" },
  { method: "POST", path: "/internal/kernel/attest", level: "硬（门禁）" },
  { method: "ALL", path: "/internal/egress/{kind}/{name}", level: "硬" },
];

const PROTOCOL_VERSION = "1.0";

export interface GatewayStub {
  readonly server: http.Server;
  readonly port: number;
  readonly attest: AttestStub;
  /** 路由表条目数断言（`ENG-043` 判据①）。 */
  routeCount(): number;
  /** 应用故障旋钮。 */
  applyKnobs(knobs: FaultKnobs): void;
  /** 桩自检：路由条目数 + 缺归因头 400 + protocolVersion 426 + 端点不可达 503。 */
  selfCheck(): Promise<{ verdict: "pass" | "fail"; problems: readonly string[] }>;
  close(): Promise<void>;
}

/** 请求体默认上限：1 MiB（本方案自定义——无界缓冲禁止，`CTR-001` §2.4 背压条款）。 */
export const STUB_BODY_MAX_BYTES = 1024 * 1024;

/** 请求体读取：带上限（超限 413 拒绝，不无界缓冲）；无 body 解析为空串。 */
function readBody(req: IncomingMessage, maxBytes: number = STUB_BODY_MAX_BYTES): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    let total = 0;
    req.on("data", (c: Buffer) => {
      total += c.byteLength;
      if (total > maxBytes) {
        req.destroy(); // 停止接收：不再无界缓冲
        reject(new Error(`BODY_TOO_LARGE: request body exceeds ${maxBytes} bytes`));
        return;
      }
      data += c.toString("utf8");
    });
    req.on("end", () => resolve(data));
    req.on("error", (error) => reject(error));
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(payload);
}

export function createGatewayStub(options: StubOptions): GatewayStub {
  const attributionHeaderNames = options.attributionHeaderNames ?? ["x-ov-turn-id", "x-ov-attribution"];
  let attest = createAttestStub(options.seedProfile, options.initialKnobs ?? {});
  let knobs: FaultKnobs = { ...(options.initialKnobs ?? {}) };
  // ENG-064：/v1 业务会话面内存态（dev 桩，重启即复位——诚实标注，非持久化）
  const sessions: Array<{ sessionId: string; workspaceId: string; presetId: string; status: string; createdAt: string }> = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;

    if (pathname === "/healthz") {
      sendJson(res, 200, { ok: true });
      return;
    }

    // 开发态控制面（非 §6.3 端点，仅桩基础设施）。
    if (pathname === "/__routes") {
      sendJson(res, 200, { routes: GATEWAY_ROUTES, count: GATEWAY_ROUTES.length });
      return;
    }
    if (pathname === "/__knobs" && req.method === "POST") {
      // 坏 JSON ⇒ 400（不抛未处理拒绝——Node ≥15 默认会因此崩溃进程）。
      let body: string;
      try {
        body = await readBody(req);
      } catch (error) {
        sendJson(res, 413, { error: "BODY_TOO_LARGE", detail: String(error) });
        return;
      }
      let parsed: FaultKnobs;
      try {
        parsed = JSON.parse(body || "{}") as FaultKnobs;
      } catch {
        sendJson(res, 400, { error: "BAD_JSON" });
        return;
      }
      knobs = { ...knobs, ...parsed };
      attest.applyKnobs(parsed); // attest 覆盖（forceVerdict / degradationLevel）同步给 attest 桩
      sendJson(res, 200, { knobs });
      return;
    }
    if (pathname === "/__reset" && req.method === "POST") {
      knobs = {};
      attest = createAttestStub(options.seedProfile, {}); // 复位 attest 的强制覆盖
      sendJson(res, 200, { knobs });
      return;
    }

    // ENG-064：/v1 业务会话面（管理后台 MVP-4/5 真数据；contracts/openapi.json 契约对齐）。
    // dev 桩内种子状态：workspaces 来自 seedProfile，sessions/usage 内存态（重启即复位，如实标注）。
    const seed = options.seedProfile as {
      workspaces?: Array<{ workspaceId: string; writable?: boolean }>;
      tenantId?: string;
      isolationGroupId?: string;
      presetId?: string;
    };
    if (pathname === "/v1/workspaces" && req.method === "GET") {
      const items = (seed.workspaces ?? []).map((ws) => ({
        workspaceId: ws.workspaceId,
        tenantId: seed.tenantId ?? "dev-tenant",
        isolationGroupId: seed.isolationGroupId,
        name: ws.workspaceId,
        writable: ws.writable ?? true,
        createdAt: new Date().toISOString(),
      }));
      sendJson(res, 200, { hasMore: false, items });
      return;
    }
    if (pathname === "/v1/sessions" && req.method === "POST") {
      let raw = "";
      try {
        raw = await readBody(req);
      } catch {
        sendJson(res, 413, { error: "BODY_TOO_LARGE" });
        return;
      }
      let parsed: Record<string, unknown> = {};
      try {
        parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      } catch {
        sendJson(res, 400, { error: "BAD_JSON" });
        return;
      }
      const workspaceId = typeof parsed.workspaceId === "string" ? parsed.workspaceId : "";
      const presetId = typeof parsed.presetId === "string" ? parsed.presetId : (seed.presetId ?? "dev-preset");
      if (workspaceId.length === 0) {
        sendJson(res, 400, { error: "WORKSPACE_REQUIRED", detail: "workspaceId 必填（openapi 契约）" });
        return;
      }
      // ENG-065：记忆命名空间按调用方分区——caller 非空 ⇒ 注入 viking://user/{caller}/；
      // caller 空串 ⇒ 400 fail-closed（拒绝路径，不静默降级到共享命名空间）；
      // caller 缺省 ⇒ 保持向后兼容（dev 共享命名空间，无 memoryNamespace 字段）。
      const caller = typeof parsed.caller === "string" ? parsed.caller : undefined;
      if (caller !== undefined && caller.length === 0) {
        sendJson(res, 400, {
          error: "CALLER_INVALID",
          detail: "caller 为空——记忆命名空间分区要求非空调用方标识（ENG-065 fail-closed）",
        });
        return;
      }
      if (caller !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(caller)) {
        sendJson(res, 400, {
          error: "CALLER_INVALID",
          detail: "caller 须为 [A-Za-z0-9_-]{1,64}（ENG-065 防御）",
        });
        return;
      }
      const memoryNamespace = caller !== undefined ? `viking://user/${caller}/` : undefined;
      const session = {
        sessionId: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        workspaceId,
        presetId,
        status: "creating" as const,
        createdAt: new Date().toISOString(),
        ...(memoryNamespace !== undefined ? { memoryNamespace } : {}),
      };
      sessions.push(session);
      sendJson(res, 200, session);
      return;
    }
    if (pathname === "/v1/sessions" && req.method === "GET") {
      sendJson(res, 200, { hasMore: false, items: sessions });
      return;
    }
    if (pathname === "/v1/usage" && req.method === "GET") {
      const windowEnd = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      sendJson(res, 200, {
        items: [
          { dim: "workspace", key: seed.tenantId ?? "dev-tenant", tokensIn: 0, tokensOut: 0, cachedTokens: 0, cost: 0, reconciled: true },
        ],
        reconciliation: {
          windowEnd,
          diffUnder: 0,
          diffOver: 0,
          note: "对账只能发现『不一致』，不能发现『伪造』（必填边界声明）",
        },
      });
      return;
    }

    const isInternal = pathname.startsWith("/internal/");
    if (!isInternal) {
      sendJson(res, 404, { error: "NOT_FOUND", path: pathname });
      return;
    }

    // 端点不可达旋钮（`ENG-043` 判据②；夹具 8：反向网关各端点不可达）。
    for (const prefix of knobs.unreachable ?? []) {
      if (pathname.startsWith(prefix)) {
        sendJson(res, 503, { error: "ENDPOINT_UNREACHABLE", path: pathname, knob: true });
        return;
      }
    }

    // `ENG-008` 判据③：缺归因头的请求返回 400。
    const missingHeaders = attributionHeaderNames.filter(
      (h) => !req.headers[h] || String(req.headers[h]).length === 0,
    );
    if (missingHeaders.length > 0) {
      sendJson(res, 400, { error: "ATTRIBUTION_MISSING", missing: missingHeaders });
      return;
    }

    let body: Record<string, unknown> = {};
    if (req.method === "POST" || req.method === "PUT") {
      let raw: string;
      try {
        raw = await readBody(req);
      } catch (error) {
        // 请求体超限：413 拒绝（不无界缓冲，`CTR-001` §2.4 背压条款）。
        sendJson(res, 413, { error: "BODY_TOO_LARGE", detail: String(error) });
        return;
      }
      try {
        body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      } catch {
        sendJson(res, 400, { error: "BAD_JSON" });
        return;
      }
    }

    // 设计 §6.3：反向通道须带 protocolVersion，不兼容返回 426。
    const version = (body.protocolVersion as string) ?? req.headers["x-ov-protocol-version"];
    if (version !== undefined && version !== PROTOCOL_VERSION) {
      sendJson(res, 426, { error: "PROTOCOL_VERSION_UNSUPPORTED", got: version });
      return;
    }

    // 1. POST /internal/kernel/llm/stream —— 流式：逐 chunk 透传 + 显式终止帧。
    if (pathname === "/internal/kernel/llm/stream" && req.method === "POST") {
      if (!body.options) {
        sendJson(res, 400, { error: "MISSING_OPTIONS" });
        return;
      }
      const mode = knobs.streamMode ?? "normal";
      const deltas = knobs.fixedChunks ?? [
        "Hello",
        " ",
        "from",
        " ",
        "the",
        " ",
        "stub",
        " ",
        "model",
        ".",
      ];
      res.writeHead(200, {
        "content-type": "application/x-ndjson; charset=utf-8",
        "x-ov-stream-mode": mode,
        "request-id": `stream-${Date.now()}`,
      });
      const writeFrame = (frame: unknown) => res.write(`${JSON.stringify(frame)}\n`);
      const ttfb = knobs.ttfbMs ?? 0;
      setTimeout(() => {
        if (mode === "adapter-error") {
          writeFrame({ kind: "error", message: "injected adapter error", code: "ADAPTER_ERROR" });
          writeFrame({ kind: "done", reason: "adapter-error" });
          res.end();
          return;
        }
        if (mode === "aborted") {
          writeFrame({ kind: "done", reason: "aborted" });
          res.end();
          return;
        }
        if (mode === "bad-frame") {
          // 故障旋钮：合法 delta 后写一条**坏 JSON 帧**（网关输出损坏）——
          // 客户端必须定性为 adapter-error，不得伪装成 aborted（CTR-001 §2.5）。
          writeFrame({ kind: "delta", text: "ok" });
          res.write('{"kind":"delta","tex');
          res.end();
          return;
        }
        for (const text of deltas) writeFrame({ kind: "delta", text });
        writeFrame({ kind: "done", reason: "completed" });
        res.end();
      }, ttfb);
      return;
    }

    // 2. POST /internal/kernel/llm/models —— 模型目录（TTL 缓存）。
    if (pathname === "/internal/kernel/llm/models" && req.method === "POST") {
      sendJson(res, 200, {
        models: [
          { provider: "stub", model: "stub-small", contextWindow: 128000 },
          { provider: "stub", model: "stub-large", contextWindow: 200000 },
        ],
        "x-ov-cache-ttl": 60,
      });
      return;
    }

    // 3. POST /internal/kernel/llm/resolve-model —— 模型解析（fail-closed）。
    if (pathname === "/internal/kernel/llm/resolve-model" && req.method === "POST") {
      const provider = String(body.provider ?? "");
      const model = String(body.model ?? "");
      if (provider.length === 0 || model.length === 0) {
        sendJson(res, 400, { error: "MISSING_PROVIDER_OR_MODEL" });
        return;
      }
      sendJson(res, 200, { provider, model, contextWindow: 128000 });
      return;
    }

    // 4. POST /internal/kernel/llm/prepare-call —— 调用准备（fail-closed）。
    if (pathname === "/internal/kernel/llm/prepare-call" && req.method === "POST") {
      if (!body.options) {
        sendJson(res, 400, { error: "MISSING_OPTIONS" });
        return;
      }
      sendJson(res, 200, {
        prepared: true,
        callId: `call-${Date.now()}`,
        streamPath: "/internal/kernel/llm/stream",
      });
      return;
    }

    // 5. POST /internal/kernel/approval/request —— 审批（四态；旋钮：不响应 → T_a）。
    if (pathname === "/internal/kernel/approval/request" && req.method === "POST") {
      for (const field of ["sessionId", "turnId", "callId"]) {
        if (!body[field]) {
          sendJson(res, 400, { error: "MISSING_FIELD", field });
          return;
        }
      }
      if (knobs.approvalNoResponse) {
        return; // 挂起不响应 → 客户端 T_a 超时收敛（`ENG-043` 判据②）。
      }
      const outcome = knobs.approvalOutcome ?? "allowed-once";
      sendJson(res, 200, { outcome, requestId: `appr-${Date.now()}` });
      return;
    }

    // 6. POST /internal/kernel/tool-audit —— 软端点（本地缓冲语义）。
    if (pathname === "/internal/kernel/tool-audit" && req.method === "POST") {
      sendJson(res, 202, { buffered: true });
      return;
    }

    // 7. POST /internal/kernel/skills/resolve —— Skill 解析（TTL 缓存）。
    if (pathname === "/internal/kernel/skills/resolve" && req.method === "POST") {
      const name = String(body.name ?? "");
      sendJson(res, 200, { resolved: name.length > 0, name, reason: name.length > 0 ? undefined : "not-found" });
      return;
    }

    // 8. POST /internal/kernel/usage —— 软端点（缓冲/有界丢弃）。
    if (pathname === "/internal/kernel/usage" && req.method === "POST") {
      sendJson(res, 202, { buffered: true });
      return;
    }

    // 9. POST /internal/kernel/attest —— 门禁：四值响应 + 当前降级级别。
    if (pathname === "/internal/kernel/attest" && req.method === "POST") {
      sendJson(res, 200, attest.attest(body as unknown as Parameters<AttestStub["attest"]>[0]));
      return;
    }

    // 10. ALL /internal/egress/{kind}/{name} —— 凭证代理出站（fail-closed）。
    if (pathname.startsWith("/internal/egress/")) {
      const parts = pathname.split("/").filter(Boolean); // ["internal","egress",kind,name]
      const kind = parts[2] ?? "";
      const name = parts[3] ?? "";
      if (kind !== "http" && kind !== "mcp") {
        sendJson(res, 403, { error: "EGRESS_KIND_NOT_ALLOWED", kind });
        return;
      }
      sendJson(res, 200, { allowed: true, kind, name });
      return;
    }

    sendJson(res, 404, { error: "NOT_FOUND", path: pathname });
  });

  const port = options.port ?? 0;

  return {
    server,
    port,
    get attest() {
      return attest;
    },
    routeCount: () => GATEWAY_ROUTES.length,
    applyKnobs(next: FaultKnobs) {
      knobs = { ...knobs, ...next };
    },
    async selfCheck() {
      const problems: string[] = [];
      if (GATEWAY_ROUTES.length !== 10) {
        problems.push(`route table must have exactly 10 entries, got ${GATEWAY_ROUTES.length}`);
      }
      // 用**实际绑定端口**（`server.address().port`）：配置 port=0（临时端口）时
      // 静态 port 字段为 0，fetch 端口 0 必失败——自检必须对 listen 后的实际端口执行。
      const address = server.address();
      const boundPort = typeof address === "object" && address !== null ? address.port : undefined;
      if (!boundPort) {
        return { verdict: "fail" as const, problems: ["selfCheck requires the server to be listening (server.address() has no port); call listenStub() first"] };
      }
      const base = `http://127.0.0.1:${boundPort}`;

      // 缺归因头 → 400（`ENG-008` 判据③）。
      const noAttribution = await fetch(`${base}/internal/kernel/llm/models`, { method: "POST" });
      if (noAttribution.status !== 400) {
        problems.push(`missing attribution must yield 400, got ${noAttribution.status}`);
      }
      // protocolVersion 不兼容 → 426。
      const badVersion = await fetch(`${base}/internal/kernel/llm/models`, {
        method: "POST",
        headers: { "x-ov-turn-id": "t", "x-ov-attribution": "a" },
        body: JSON.stringify({ protocolVersion: "9.9" }),
      });
      if (badVersion.status !== 426) {
        problems.push(`incompatible protocolVersion must yield 426, got ${badVersion.status}`);
      }
      // 端点不可达旋钮 → 503，随后复位。
      this.applyKnobs({ unreachable: ["/internal/kernel/usage"] });
      const unreachable = await fetch(`${base}/internal/kernel/usage`, {
        method: "POST",
        headers: { "x-ov-turn-id": "t", "x-ov-attribution": "a" },
        body: "{}",
      });
      if (unreachable.status !== 503) {
        problems.push(`knobbed-unreachable endpoint must yield 503, got ${unreachable.status}`);
      }
      this.applyKnobs({ unreachable: [] });
      const recovered = await fetch(`${base}/internal/kernel/usage`, {
        method: "POST",
        headers: { "x-ov-turn-id": "t", "x-ov-attribution": "a" },
        body: "{}",
      });
      if (recovered.status !== 202) {
        problems.push(`usage must return 202 after knob reset, got ${recovered.status}`);
      }
      return { verdict: problems.length === 0 ? "pass" : "fail", problems };
    },
    close() {
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** 监听并返回实际端口。host 缺省 127.0.0.1；dev 拓扑跨容器可达传 0.0.0.0（ENG-064）。 */
export function listenStub(stub: GatewayStub, host = "127.0.0.1"): Promise<number> {
  return new Promise((resolve, reject) => {
    stub.server.once("error", reject);
    stub.server.listen(stub.port, host, () => {
      const address = stub.server.address();
      resolve(typeof address === "object" && address ? address.port : stub.port);
    });
  });
}
