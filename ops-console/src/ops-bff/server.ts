/**
 * ops-bff HTTP 服务（MVP-1/2/3）：无状态 BFF，状态唯一事实源是平台控制面。
 *
 * API 面（MVP-1 五件）：
 *   GET  /health                          健康端点（BFF 存活 + 平台控制面可达性 + 版本）
 *   POST /api/auth/login                  登录签发用户令牌（鉴权 gate 的一部分）
 *   GET  /api/overview                    关键指标聚合（会话/审批待决/配额，走平台 API）
 *   GET  /api/approvals                   审批收件箱（listApprovals 映射；fail-closed 不自动重试）
 *   POST /api/approvals/:id/decide        审批决策代理（decideApproval 映射；管理动作落 WORM 审计）
 *   GET  /api/extensions                  扩展注册中心清单（内存态与 fixtures 合并展示）
 *
 * API 面（MVP-2 审计检索台，只读，01-产品分析.md §2.3 P1）：
 *   GET  /api/audit                        审计事件检索（五元组审计键过滤；进程内 WORM 链，数据源如实标注）
 *   GET  /api/audit/export                 取证包导出（JSON|CSV + 完整性元数据；Content-Disposition 触发下载）
 *   GET  /api/audit/integrity              审计链完整性状态（哈希链重算 + WORM 内存态边界如实标注）
 *
 * API 面（MVP-3 扩展注册开放 + 资产反代，03-技术架构.md §3.3）：
 *   POST /api/extensions                  注册 API（全量 R1-R7 fail-closed；ops-admin；WORM policy-change 审计）
 *   GET  /api/ext/<id>/*                  扩展资产反向代理（未注册/已拒绝 → 404 fail-closed 不反代）
 *
 * API 面（内核插件管理，dsh CLI 封装，平台管理域）：
 *   GET  /api/kernel-plugins              列出 profile pluginSet（source 如实标注 cli-wrapper）
 *   POST /api/kernel-plugins/add          封装 dsh plugin add（白名单 + 无 shell + WORM 审计；仅 ops-admin）
 *   POST /api/kernel-plugins/remove       封装 dsh plugin remove（同上）
 *
 * 平台三种关系（03-技术架构.md §1.1，零 packages 改动）：
 *   SDK 操作消费 + JWT+RBAC 复用 + WORM 审计写入。
 */
import http from "node:http";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  authenticate,
  issueUserToken,
  OPS_RBAC,
  verifyPassword,
  type AuthOutcome,
} from "./auth.ts";
import { auditManagementAction, auditReady, createAuditLog } from "./audit.ts";
import { auditIntegrity, forensicsCsv, searchAuditEvents, type AuditEventView, type AuditSearchFilters } from "./audit-api.ts";
import {
  ExtensionRegistryStore,
  loadExtensionRegistry,
  validateManifest,
  type OpsExtensionManifest,
  type RegisteredExtension,
} from "./extensions.ts";
import { decideApproval, getPlatformHealth, getUsage, listApprovals, listWorkspaces, callPlatform } from "./platform.ts";
import { buildSessionIndex } from "./sessions.ts";
import { listGateStatuses } from "./upgrade-gates.ts";
import {
  addKernelPlugin,
  defaultCliExecutor,
  isAllowedName,
  listKernelPlugins,
  nameRejection,
  removeKernelPlugin,
  type CliExecutor,
} from "./kernel-plugins.ts";
import type { OpsBffConfig } from "./config.ts";

/** BFF 服务依赖（组合根注入）。 */
export interface OpsBffDeps {
  readonly config: OpsBffConfig;
  readonly version: string;
  readonly fixturesDir: string;
  /** 审计链（缺省自建；契约测试注入预填充链验证检索/导出/完整性）。 */
  readonly auditLog?: ReturnType<typeof createAuditLog>;
  /** dsh CLI executor（缺省 execFile 无 shell；契约测试注入假 executor 不真跑 CLI）。 */
  readonly cliExecutor?: CliExecutor;
}

interface JsonBody {
  [key: string]: unknown;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

/** 从 Authorization 头提取令牌（Bearer &lt;token&gt; 或裸令牌）。 */
function bearerToken(req: http.IncomingMessage): string | undefined {
  const raw = req.headers.authorization;
  if (raw === undefined || raw.length === 0) return undefined;
  return raw.startsWith("Bearer ") ? raw.slice("Bearer ".length) : raw;
}

/** 读取 JSON 请求体（≤ 64 KiB，与平台审批参数 preview 上限对齐）。 */
function readJsonBody(req: http.IncomingMessage): Promise<JsonBody | undefined> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 65536) {
        resolve(undefined);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (text.length === 0) return resolve({});
      try {
        const parsed = JSON.parse(text) as JsonBody;
        resolve(typeof parsed === "object" && parsed !== null ? parsed : undefined);
      } catch {
        resolve(undefined);
      }
    });
    req.on("error", () => resolve(undefined));
  });
}

/** 启动 ops-bff HTTP 服务（监听 127.0.0.1）。 */
export function createOpsBffServer(deps: OpsBffDeps): http.Server {
  const { config } = deps;
  const auditLog = deps.auditLog ?? createAuditLog();
  const cliExecutor = deps.cliExecutor ?? defaultCliExecutor();
  const fixtures = loadExtensionRegistry(deps.fixturesDir);
  const registry = new ExtensionRegistryStore();
  return http.createServer((req, res) => {
    void handle(deps, auditLog, cliExecutor, fixtures, registry, req, res).catch((error) => {
      sendJson(res, 500, { error: "INTERNAL", detail: String(error instanceof Error ? error.message : error) });
    });
  });

  async function handle(
    deps: OpsBffDeps,
    auditLog: ReturnType<typeof createAuditLog>,
    cliExecutor: CliExecutor,
    fixtures: ReturnType<typeof loadExtensionRegistry>,
    registry: ExtensionRegistryStore,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${deps.config.port}`);
    const pathname = url.pathname;

    // GET /health：BFF 存活 + 平台控制面可达性 + 版本（探针永远 200，可达性在体内如实呈现）。
    if (pathname === "/health" && req.method === "GET") {
      const health = await getPlatformHealth(config);
      sendJson(res, 200, {
        status: health.reachable ? "ok" : "degraded",
        version: deps.version,
        platform: { url: config.platformBaseUrl, reachable: health.reachable, detail: health.detail },
      });
      return;
    }

    // POST /api/auth/login：口令校验（timing-safe）→ signUserToken。
    if (pathname === "/api/auth/login" && req.method === "POST") {
      if (config.authSecret === undefined) {
        sendJson(res, 503, { error: "JWT_CHANNEL_UNCONFIGURED", detail: "OPS_AUTH_SECRET 未注入，用户令牌通道不可用" });
        return;
      }
      const body = await readJsonBody(req);
      if (body === undefined) {
        sendJson(res, 400, { error: "BODY_INVALID" });
        return;
      }
      const username = typeof body.username === "string" ? body.username : undefined;
      const password = typeof body.password === "string" ? body.password : undefined;
      const role = typeof body.role === "string" ? body.role : "ops-admin";
      if (username === undefined || !verifyPassword(password, config.authPassword)) {
        sendJson(res, 401, { error: "CREDENTIALS_INVALID" });
        return;
      }
      if (!(role in OPS_RBAC.roles)) {
        sendJson(res, 403, { error: "RBAC_ROLE_UNKNOWN", detail: `已知角色 ${Object.keys(OPS_RBAC.roles).join(", ")}` });
        return;
      }
      sendJson(res, 200, { token: issueUserToken(config, username, role), tokenType: "Bearer", expiresIn: config.userTokenTtlSeconds });
      return;
    }

    // /api/* 鉴权 gate：verifyUserToken + rbacCheck（fail-closed，平台拒绝码原样透出）。
    const auth: AuthOutcome = authenticate(config, bearerToken(req));
    if (!auth.ok) {
      sendJson(res, 401, { error: auth.reason ?? "TOKEN_MISSING" });
      return;
    }

    // GET /api/overview：关键指标聚合（逐指标如实标注可用性，不伪造数据）。
    if (pathname === "/api/overview" && req.method === "GET") {
      const [workspaces, approvals, usage] = await Promise.all([
        listWorkspaces(config),
        listApprovals(config),
        getUsage(config),
      ]);
      sendJson(res, 200, {
        platform: { url: config.platformBaseUrl },
        metrics: {
          workspaces: metric(workspaces),
          approvalsPending: metric(approvals),
          usage: metric(usage),
        },
      });
      return;
    }

    // GET /api/approvals：审批收件箱（listApprovals 映射；fail-closed 不自动重试）。
    if (pathname === "/api/approvals" && req.method === "GET") {
      const result = await listApprovals(config);
      if (!result.ok) {
        sendJson(res, 502, platformUnavailable(result, "/v1/approvals", config.platformBaseUrl));
        return;
      }
      sendJson(res, 200, result.body);
      return;
    }

    // POST /api/approvals/:id/decide：审批决策代理（decideApproval 映射；管理动作落 WORM）。
    const decideMatch = pathname.match(/^\/api\/approvals\/([^/]+)\/decide$/);
    if (decideMatch !== null && req.method === "POST") {
      if (auth.claims?.role !== "ops-admin") {
        // ops-bff 路由级策略（只读角色不做管理动作）；非平台拒绝码，语义见 03-技术架构.md §4.2。
        sendJson(res, 403, { error: "OPS_ROLE_FORBIDDEN", detail: "审批决策仅 ops-admin 可执行" });
        return;
      }
      // fail-closed 前置：审计通道不可用 = 动作先被拒绝（AUDIT_WORM_UNAVAILABLE）。
      if (!auditReady(auditLog)) {
        sendJson(res, 503, { error: "AUDIT_WORM_UNAVAILABLE", detail: "审计通道不可用，动作被拒绝（记不下即拒绝）" });
        return;
      }
      const body = await readJsonBody(req);
      if (body === undefined || typeof body.sessionId !== "string" || body.sessionId.length === 0) {
        sendJson(res, 400, { error: "BODY_INVALID", detail: "sessionId 必填（decideApproval 路径需 (sessionId, approvalId)）" });
        return;
      }
      const approvalId = decodeURIComponent(decideMatch[1] ?? "");
      // 审批失败不自动重试：单次平台调用，non-2xx 即 fail-closed 返回。
      const result = await decideApproval(config, body.sessionId, approvalId, body);
      if (!result.ok) {
        sendJson(res, 502, platformUnavailable(result, `/v1/sessions/{id}/approvals/${approvalId}`, config.platformBaseUrl));
        return;
      }
      // 管理动作映射平台 WORM 审计写入（approval 类；append 失败即动作失败）。
      const audit = auditManagementAction(auditLog, auth.claims, {
        rawName: `approvals/${approvalId}/decide`,
        auditClass: "approval",
      });
      sendJson(res, 200, { decision: "submitted", approvalId, audit: { hash: audit.hash } });
      return;
    }

    // POST /api/extensions：注册 API（MVP-3，03-技术架构.md §3.3）。
    // 全量 R1-R7 fail-closed 校验 → 入册 → WORM policy-change 审计（append 失败 = 注册回滚并拒绝）。
    if (pathname === "/api/extensions" && req.method === "POST") {
      if (auth.claims?.role !== "ops-admin") {
        sendJson(res, 403, { error: "OPS_ROLE_FORBIDDEN", detail: "扩展注册仅 ops-admin 可执行（03-技术架构.md §3.3）" });
        return;
      }
      // fail-closed 前置：审计通道不可用 = 注册先被拒绝（R7）。
      if (!auditReady(auditLog)) {
        sendJson(res, 503, { error: "AUDIT_WORM_UNAVAILABLE", detail: "审计通道不可用，注册被拒绝（R7 fail-closed）" });
        return;
      }
      const body = await readJsonBody(req);
      if (body === undefined) {
        sendJson(res, 400, { error: "BODY_INVALID" });
        return;
      }
      const manifest = body as unknown as OpsExtensionManifest;
      const reasons = validateManifest(manifest, registry.state(fixtures.entries));
      if (reasons.length > 0) {
        sendJson(res, 422, { error: "EXT_REGISTRATION_REJECTED", reasons });
        return;
      }
      const entry = registry.register(manifest);
      try {
        // 注册/升级动作 → 平台 WORM 审计（六类封闭集内 policy-change；rawName=ext-registry/<id>@<version>）。
        auditManagementAction(auditLog, auth.claims, {
          rawName: `ext-registry/${manifest.id}@${manifest.version}`,
          auditClass: "policy-change",
        });
      } catch (error) {
        // R7：WORM append 失败 → 注册回滚并拒绝，绝不出现"入册但没记上"。
        registry.rollback(manifest.id);
        sendJson(res, 503, {
          error: "AUDIT_WORM_UNAVAILABLE",
          detail: `WORM append 失败，注册已回滚并拒绝（R7）：${String(error instanceof Error ? error.message : error)}`,
        });
        return;
      }
      sendJson(res, 201, { registered: entry });
      return;
    }

    // GET /api/extensions：注册中心清单（内存态与 fixtures 合并展示；persisted:false 如实标注）。
    if (pathname === "/api/extensions" && req.method === "GET") {
      sendJson(res, 200, {
        extensions: registry.list(fixtures.entries),
        rejected: fixtures.rejected,
        registry: {
          persisted: false,
          note: "注册表为内存态：进程重启丢失注册 API 写入的扩展（fixtures 静态示例除外）——如实标注，杜绝伪造持久化。",
        },
      });
      return;
    }

    // GET /api/ext/<id>/*：扩展资产反向代理（MVP-3）。
    // 未注册/已退役 → 404 fail-closed 不反代；可见性按 permissions.roles 二次过滤（§3.3）。
    const extMatch = pathname.match(/^\/api\/ext\/([^/]+)(\/.*)?$/);
    if (extMatch !== null && (req.method === "GET" || req.method === "POST")) {
      const extId = decodeURIComponent(extMatch[1] ?? "");
      const entry: RegisteredExtension | undefined = registry.find(extId, fixtures.entries);
      if (entry === undefined || entry.deprecated) {
        sendJson(res, 404, { error: "EXT_NOT_REGISTERED", detail: `扩展 ${extId} 未注册或已退役——fail-closed 不反代` });
        return;
      }
      if (auth.claims?.role !== undefined && !entry.manifest.permissions.roles.includes(auth.claims.role)) {
        sendJson(res, 403, { error: "EXT_FORBIDDEN", detail: `扩展 ${extId} 可见角色：${entry.manifest.permissions.roles.join(", ")}` });
        return;
      }
      const subPath = extMatch[2] ?? "/";
      // 归因三元组随请求传播（03-技术架构.md §4.3：扩展 id/操作者/租户）。
      const upstream = await fetch(`${entry.manifest.api.upstream}${subPath}${url.search}`, {
        method: req.method,
        headers: {
          "x-ext-id": extId,
          "x-ext-operator": auth.claims?.sub ?? "unknown",
          "x-ext-tenant": auth.claims?.tenantId ?? "unknown",
        },
        signal: AbortSignal.timeout(5000),
      }).catch(() => undefined);
      if (upstream === undefined) {
        sendJson(res, 502, {
          error: "EXT_UPSTREAM_UNAVAILABLE",
          detail: `扩展上游不可达（${entry.manifest.api.upstream}）——fail-closed 如实呈现，不伪造响应`,
        });
        return;
      }
      const upstreamBody = await upstream.text();
      res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/octet-stream" });
      res.end(upstreamBody);
      return;
    }

    // GET /api/audit：审计检索台（MVP-2 合规场景 P1，只读）。
    // 数据源与限制如实标注：进程内 WORM 审计链（平台 WormAuditLog 模块同格式同哈希链）；
    // 平台控制面未暴露审计读 API（SDK 34 操作无审计检索操作）——不伪造平台侧数据。
    if (pathname === "/api/audit" && req.method === "GET") {
      if (!auditReady(auditLog)) {
        sendJson(res, 503, { error: "AUDIT_WORM_UNAVAILABLE", detail: "审计通道不可用，检索被拒绝（fail-closed）" });
        return;
      }
      const filters: AuditSearchFilters = {
        agentId: url.searchParams.get("agentId") ?? undefined,
        auditClass: url.searchParams.get("auditClass") ?? undefined,
        rawName: url.searchParams.get("rawName") ?? undefined,
        tenantId: url.searchParams.get("tenantId") ?? undefined,
        atFrom: parseEpoch(url.searchParams.get("atFrom")),
        atTo: parseEpoch(url.searchParams.get("atTo")),
      };
      const result = searchAuditEvents(auditLog, filters);
      sendJson(res, 200, {
        source: {
          chain: "ops-bff-in-process-worm",
          platformApi: {
            available: false,
            reason:
              "平台控制面未暴露审计读 API（SDK 34 操作无审计检索操作，dev 桩无审计路由）；平台侧审计链读取需平台层改动（零平台层改动的 MVP-2 仅可检索本进程链）——不伪造平台侧数据。",
          },
        },
        total: result.total,
        events: result.events,
        integrity: result.integrity,
      });
      return;
    }

    // GET /api/audit/export：取证包导出（JSON|CSV + 审计链完整性元数据；Content-Disposition 触发下载）。
    if (pathname === "/api/audit/export" && req.method === "GET") {
      if (!auditReady(auditLog)) {
        sendJson(res, 503, { error: "AUDIT_WORM_UNAVAILABLE", detail: "审计通道不可用，导出被拒绝（fail-closed）" });
        return;
      }
      const integrity = auditIntegrity(auditLog);
      const pack = auditLog.exportForensicsPack();
      const events: AuditEventView[] = pack.events.map((event, index) => ({ index, event, hash: pack.hashes[index] ?? "" }));
      const stamp = new Date().toISOString().replaceAll(":", "-");
      if (url.searchParams.get("format") === "csv") {
        res.writeHead(200, {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="audit-export-${stamp}.csv"`,
        });
        res.end(forensicsCsv(events));
        return;
      }
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="audit-export-${stamp}.json"`,
      });
      res.end(JSON.stringify({
        exportedAt: new Date().toISOString(),
        integrity,
        events,
      }));
      return;
    }

    // GET /api/audit/integrity：审计链完整性状态（哈希链重算 + WORM 内存态边界如实标注）。
    if (pathname === "/api/audit/integrity" && req.method === "GET") {
      if (!auditReady(auditLog)) {
        sendJson(res, 503, { error: "AUDIT_WORM_UNAVAILABLE", detail: "审计通道不可用，状态查询被拒绝（fail-closed）" });
        return;
      }
      sendJson(res, 200, auditIntegrity(auditLog));
      return;
    }

    // GET /api/kernel-plugins：列出 profile pluginSet（dsh CLI 封装，source 如实标注 cli-wrapper）。
    if (pathname === "/api/kernel-plugins" && req.method === "GET") {
      const profile = url.searchParams.get("profile") ?? "web";
      const profileRejection = nameRejection(profile, "profile 名");
      if (profileRejection !== undefined) {
        sendJson(res, 400, { error: "NAME_INVALID", detail: profileRejection });
        return;
      }
      const listed = await listKernelPlugins(profile, cliExecutor);
      if (!listed.result.ok) {
        if (listed.result.unavailable === true) {
          sendJson(res, 503, { error: "CLI_WRAPPER_UNAVAILABLE", detail: "dsh CLI 不可用——fail-closed 如实呈现" });
          return;
        }
        sendJson(res, 502, {
          error: "CLI_COMMAND_FAILED",
          exitCode: listed.result.exitCode,
          stderr: listed.result.stderr,
          detail: "dsh CLI 调用失败——透出退出码与 stderr，不伪造成功",
        });
        return;
      }
      sendJson(res, 200, {
        source: "cli-wrapper",
        profile,
        plugins: listed.plugins,
        note: "内核插件管理为 dsh 官方 CLI 封装（平台管理域）；平台出正式 API 后可切换。",
      });
      return;
    }

    // POST /api/kernel-plugins/add|remove：封装 dsh 官方 CLI（仅 ops-admin；白名单 + 无 shell + WORM 审计）。
    const pluginActionMatch = pathname.match(/^\/api\/kernel-plugins\/(add|remove)$/);
    if (pluginActionMatch !== null && req.method === "POST") {
      const action = pluginActionMatch[1] ?? "";
      if (auth.claims?.role !== "ops-admin") {
        sendJson(res, 403, { error: "OPS_ROLE_FORBIDDEN", detail: "内核插件管理动作仅 ops-admin 可执行" });
        return;
      }
      const body = await readJsonBody(req);
      if (body === undefined) {
        sendJson(res, 400, { error: "BODY_INVALID" });
        return;
      }
      const profile = typeof body.profile === "string" ? body.profile : "";
      const pkg = typeof body.pkg === "string" ? body.pkg : "";
      const profileRejection = nameRejection(profile, "profile 名");
      const pkgRejection = nameRejection(pkg, "包名");
      if (profileRejection !== undefined || pkgRejection !== undefined) {
        // 白名单/注入防护：shell 元字符、空格、选项注入一律拒绝。
        sendJson(res, 400, {
          error: "NAME_INVALID",
          detail: profileRejection ?? pkgRejection,
        });
        return;
      }
      // fail-closed 前置：审计通道不可用 = 动作先被拒绝（R7 同款口径）。
      if (!auditReady(auditLog)) {
        sendJson(res, 503, { error: "AUDIT_WORM_UNAVAILABLE", detail: "审计通道不可用，插件管理动作被拒绝（fail-closed）" });
        return;
      }
      const args = ["plugin", "--profile", profile, action, pkg];
      const result = await cliExecutor(args);
      if (!result.ok) {
        if (result.unavailable === true) {
          sendJson(res, 503, { error: "CLI_WRAPPER_UNAVAILABLE", detail: "dsh CLI 不可用——fail-closed 如实呈现" });
          return;
        }
        sendJson(res, 502, {
          error: "CLI_COMMAND_FAILED",
          exitCode: result.exitCode,
          stderr: result.stderr,
          detail: "dsh CLI 调用失败——透出退出码与 stderr，不伪造成功",
        });
        return;
      }
      // 管理动作映射平台 WORM 审计写入（policy-change；rawName=kernel-plugin/<pkg>）。
      const audit = auditManagementAction(auditLog, auth.claims, {
        rawName: `kernel-plugin/${pkg}`,
        auditClass: "policy-change",
      });
      sendJson(res, 200, { action, profile, pkg, audit: { hash: audit.hash } });
      return;
    }

    // GET /api/sessions：自建会话索引（MVP-1 前置工程；服务端分页 + 必选时间范围）。
    // 平台 /v1/sessions 优先；dev 桩不可用 → 回退审计事件聚合视图（数据源如实标注）。
    if (pathname === "/api/sessions" && req.method === "GET") {
      const atFrom = parseEpoch(url.searchParams.get("atFrom"));
      const atTo = parseEpoch(url.searchParams.get("atTo"));
      if (atFrom === undefined || atTo === undefined) {
        sendJson(res, 400, { error: "TIMERANGE_REQUIRED", detail: "atFrom 与 atTo（epoch ms）必填——会话检索必选时间范围（02 §3.2）" });
        return;
      }
      const page = Math.max(1, parseEpoch(url.searchParams.get("page")) ?? 1);
      const pageSize = Math.min(100, Math.max(1, parseEpoch(url.searchParams.get("pageSize")) ?? 20));
      const platform = await callPlatform<unknown>(config, "/v1/sessions", { method: "GET" });
      if (platform.ok) {
        // 平台响应形状归一：openapi 契约是 Page + {items: Session[]}——归一为数组供前端表格渲染，
        // 防止对象直塞 sessions 字段导致前端 .map 崩溃白屏（ENG-064 实测修复）。
        const raw = platform.body as { items?: unknown } | unknown[] | undefined;
        const items = Array.isArray(raw)
          ? raw
          : Array.isArray((raw as { items?: unknown })?.items)
            ? ((raw as { items: unknown[] }).items)
            : [];
        sendJson(res, 200, { source: "platform-api", total: items.length, page, pageSize, sessions: items });
        return;
      }
      if (!auditReady(auditLog)) {
        sendJson(res, 503, { error: "AUDIT_WORM_UNAVAILABLE", detail: "审计通道不可用，会话索引被拒绝（fail-closed）" });
        return;
      }
      const index = buildSessionIndex(auditLog, { atFrom, atTo, page, pageSize });
      sendJson(res, 200, index);
      return;
    }

    // GET /api/quota：配额与计费（getUsage 映射 GET /v1/usage；fail-closed 不伪造）。
    if (pathname === "/api/quota" && req.method === "GET") {
      const result = await getUsage(config);
      if (!result.ok) {
        sendJson(res, 502, platformUnavailable(result, "/v1/usage", config.platformBaseUrl));
        return;
      }
      sendJson(res, 200, result.body);
      return;
    }

    // GET /api/domain-pool：隔离域池（listWorkspaces 映射 GET /v1/workspaces；fail-closed 不伪造）。
    if (pathname === "/api/domain-pool" && req.method === "GET") {
      const result = await listWorkspaces(config);
      if (!result.ok) {
        sendJson(res, 502, platformUnavailable(result, "/v1/workspaces", config.platformBaseUrl));
        return;
      }
      sendJson(res, 200, result.body);
      return;
    }

    // GET /api/dsr：DSR 请求（SDK 34 操作无 DSR 查询操作——如实呈现缺能力，不伪造）。
    if (pathname === "/api/dsr" && req.method === "GET") {
      const result = await callPlatform<unknown>(config, "/v1/dsr", { method: "GET" });
      if (!result.ok) {
        sendJson(res, 502, {
          ...platformUnavailable(result, "/v1/dsr", config.platformBaseUrl),
          detail: "SDK 34 操作不含 DSR 查询操作（00-管理后台设计方案.md §7 实测发现）——缺能力 = 如实等待平台需求流程扩 API，不伪造数据。",
        });
        return;
      }
      sendJson(res, 200, result.body);
      return;
    }

    // GET /api/degradation：降级状态（SDK 无降级查询操作——如实呈现缺能力，不伪造）。
    if (pathname === "/api/degradation" && req.method === "GET") {
      const result = await callPlatform<unknown>(config, "/v1/degradation", { method: "GET" });
      if (!result.ok) {
        sendJson(res, 502, {
          ...platformUnavailable(result, "/v1/degradation", config.platformBaseUrl),
          detail: "SDK 34 操作不含降级状态查询操作——缺能力 = 如实等待平台需求流程扩 API，不伪造数据。",
        });
        return;
      }
      sendJson(res, 200, result.body);
      return;
    }

    // GET /api/upgrade-gates：升级门禁状态（数据源 = 仓库门禁证据工件，只读无改写入口）。
    if (pathname === "/api/upgrade-gates" && req.method === "GET") {
      const candidates = [join(process.cwd(), ".."), process.cwd()];
      const repoRoot = candidates.find((candidate) => existsSync(candidate));
      if (repoRoot === undefined) {
        sendJson(res, 503, {
          error: "GATE_EVIDENCE_UNAVAILABLE",
          detail: "门禁证据工件不可读（evidence/ 不在预期路径）——fail-closed 不伪造门禁状态",
        });
        return;
      }
      sendJson(res, 200, listGateStatuses(repoRoot));
      return;
    }

    sendJson(res, 404, { error: "NOT_FOUND", path: pathname });
  }
}

/** 指标聚合的逐项可用性（dev 环境差异如实标注，不伪造数据）。 */
function metric(result: { ok: boolean; status: number; body: unknown; transportError?: string }): unknown {
  if (result.ok) return { available: true, data: result.body };
  return {
    available: false,
    platformStatus: result.status,
    transportError: result.transportError,
    reason: "PLATFORM_UNAVAILABLE",
  };
}

/** epoch ms 查询参数解析（非法/缺失返回 undefined，不猜测）。 */
function parseEpoch(raw: string | null): number | undefined {
  if (raw === null || raw.length === 0) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

/** 平台调用失败的诚实响应（含 dev 环境差异标注，不伪造）。 */
function platformUnavailable(result: { status: number; transportError?: string }, path: string, platformBaseUrl: string): Record<string, unknown> {
  return {
    error: "PLATFORM_UNAVAILABLE",
    platformStatus: result.status,
    transportError: result.transportError,
    path,
    note: `dev 拓扑控制面（dev:up 网关桩，当前 ${platformBaseUrl}）仅实现 /healthz 与 /internal/kernel/*；/v1/* 业务会话面在 dev 桩上不可用——本响应如实标注环境差异，不伪造数据。`,
  };
}
