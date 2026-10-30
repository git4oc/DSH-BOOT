/**
 * 扩展注册中心（MVP-3：注册 API 开放 + 全量 R1-R7 fail-closed 校验）。
 *
 * 设计依据：analysis/ops-console/03-技术架构.md §3.2（OpsExtensionManifest 接口）
 * 与 §3.3（注册协议与校验规则表）；00-管理后台设计方案.md §6。
 *
 * - 任何字段非法 = 整体拒绝入册（fail-closed，不降级）；
 * - R1 id 格式 + 同 id 同 version 拒绝（不静默覆盖）；R2 api.baseUrl 前缀即隔离
 *   边界 + 平台路由/既有扩展前缀不撞；R3 nav.routePrefix 前端路由不撞；
 *   R4 roles ∈ 后台 RBAC 已注册角色；R5 sdkOperations ⊆ SDK 34 操作白名单（F7，
 *   生成物不手写）；R6 生产资产 https + iframe/micro-frontend 必填 assetUrl +
 *   sandbox 不弱于保守默认；R7 manifest 全量 sha512 入册 + WORM append 失败
 *   → 注册回滚并拒绝（AUDIT_WORM_UNAVAILABLE）；
 * - 注册表状态为内存态（与 fixtures 合并展示；进程重启丢失已注册扩展——
 *   persisted:false 如实标注，与平台内存实现文化一致，杜绝伪造持久化）。
 *
 * 示例 manifest 目录在防腐白名单内（anti-corruption-check fixtures/）。
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OPERATION_IDS } from "../../../packages/sdk/src/index.ts";
import { OPS_RBAC } from "./auth.ts";

/** 扩展 manifest（声明式注册，业务功能唯一接入路径——防腐红线 2）。 */
export interface OpsExtensionManifest {
  /** 全局唯一 id：[a-z0-9-]{1,32}。注册后不可改名；派生前缀 /ext/<id> 与 /api/ext/<id>/。 */
  readonly id: string;
  /** semver。同 id 升级版本只增不改；退役走 deprecated 标记。 */
  readonly version: string;
  /** 导航与页面展示名（≤32 字符）。 */
  readonly title: string;
  readonly nav: {
    /** 受控枚举，防导航注入与无限膨胀；新分组值由后台版本管理，不由扩展自创。 */
    readonly group: "概览" | "会话与审批" | "数据与配额" | "扩展";
    /** 组内排序 0–999；同序号按 id 字典序稳定排序。 */
    readonly order: number;
    /** 前端挂载路由：必须 === `/ext/<id>`（校验规则 R3）。 */
    readonly routePrefix: string;
    readonly icon?: string;
  };
  readonly permissions: {
    /** 可见/可用角色：每一项必须已存在于后台 RBAC 策略（校验规则 R4）。 */
    readonly roles: readonly string[];
    /** 平台 SDK operationId 白名单 ⊆ 34 个操作（校验规则 R5）。 */
    readonly sdkOperations?: readonly string[];
  };
  readonly mount: {
    /** route：后台同壳路由渲染；iframe/micro-frontend：远程资产（R6）。 */
    readonly kind: "route" | "iframe" | "micro-frontend";
    /** kind=iframe|micro-frontend 时必填：远程资产 URL，生产环境强制 https（R6）。 */
    readonly assetUrl?: string;
    /** iframe sandbox 指令；缺省取后台保守默认（至少禁 same-origin + top-nav）。 */
    readonly sandbox?: string;
  };
  readonly api: {
    /** 扩展自有 API 基址：必须 === `/api/ext/<id>/`（校验规则 R2）——前缀即隔离边界。 */
    readonly baseUrl: string;
    /** 扩展 BFF 上游（反代目标）：仅允许内网地址。 */
    readonly upstream: string;
  };
  /** 扩展声明的文档/页面链接（ENG-067：≤8 项，url 仅 http(s)——校验规则 R8）；控制台 fail-closed 渲染。 */
  readonly links?: readonly { readonly label: string; readonly url: string }[];
}

/** 入册条目（R7：入册即计算 manifest sha512 完整性哈希）。 */
export interface RegisteredExtension {
  readonly manifest: OpsExtensionManifest;
  /** manifest 的 sha512 完整性哈希（R7）。 */
  readonly integrityHash: string;
  /** 平台四注册表范式：deprecated 标记退役。 */
  readonly deprecated: boolean;
  readonly registeredAt: string;
  /** 来源：fixtures（静态示例）或 registry（注册 API 写入）。 */
  readonly source: "fixtures" | "registry";
}

export interface RejectedManifest {
  readonly file: string;
  readonly reasons: readonly string[];
}

export interface ExtensionRegistry {
  readonly entries: readonly RegisteredExtension[];
  readonly rejected: readonly RejectedManifest[];
}

/** 注册表冲突检查上下文（既有 id/前缀状态；前缀 → 占用 id 映射）。 */
export interface RegistryState {
  readonly ids: Map<string, string>;
  /** API 前缀 → 占用扩展 id（同 id 升级不构成冲突）。 */
  readonly apiPrefixes: Map<string, string>;
  /** 前端路由前缀 → 占用扩展 id（同 id 升级不构成冲突）。 */
  readonly routePrefixes: Map<string, string>;
}

export function emptyRegistryState(): RegistryState {
  return { ids: new Map(), apiPrefixes: new Map(), routePrefixes: new Map() };
}

/** 平台保留 API 前缀（R2：扩展前缀不得与平台路由冲突）。 */
const RESERVED_API_PREFIXES = ["/api/ext-registry", "/api/auth", "/api/overview", "/api/approvals", "/api/extensions", "/api/audit", "/health"] as const;

const ID_PATTERN = /^[a-z0-9-]{1,32}$/;
const NAV_GROUPS = ["概览", "会话与审批", "数据与配额", "扩展"] as const;
/** iframe sandbox 保守默认禁用项（不弱于默认值校验，R6）。 */
const SANDBOX_FORBIDDEN = ["allow-same-origin", "allow-top-navigation"] as const;

function isInternalAddress(upstream: string): boolean {
  try {
    const url = new URL(upstream);
    const host = url.hostname;
    return host === "localhost" || host === "::1" || host.startsWith("127.") || host.startsWith("10.")
      || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host.startsWith("192.168.") || host.endsWith(".local");
  } catch {
    return false;
  }
}

function configuresProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * 全量 R1-R7 fail-closed 校验（03-技术架构.md §3.3 规则表）。
 * 返回违规原因码列表（沿用平台命名风格），空数组 = 通过。
 */
export function validateManifest(manifest: OpsExtensionManifest, state: RegistryState): string[] {
  const reasons: string[] = [];
  // ── R1：id 格式 + 同 id 同 version 拒绝（不静默覆盖）。
  const idOk = typeof manifest.id === "string" && ID_PATTERN.test(manifest.id);
  if (!idOk) {
    reasons.push("EXT_ID_INVALID（R1：id 必须为 [a-z0-9-]{1,32}）");
  } else {
    const previous = state.ids.get(manifest.id);
    if (previous !== undefined && previous === manifest.version) {
      reasons.push(`EXT_VERSION_DUPLICATE（R1：${manifest.id}@${manifest.version} 已存在——同 id 同 version 拒绝，不静默覆盖）`);
    }
  }
  // ── manifest 结构（§3.2：任何字段非法 = 整体拒绝入册）。
  if (typeof manifest.version !== "string" || manifest.version.length === 0) {
    reasons.push("EXT_MANIFEST_INVALID（version 必填）");
  }
  if (typeof manifest.title !== "string" || manifest.title.length === 0 || manifest.title.length > 32) {
    reasons.push("EXT_MANIFEST_INVALID（title 必填且 ≤32 字符）");
  }
  // ── R2：api.baseUrl 前缀即隔离边界 + 平台路由/既有扩展前缀不撞。
  const expectedApiPrefix = `/api/ext/${manifest.id}/`;
  if (manifest.api?.baseUrl !== expectedApiPrefix) {
    reasons.push(`EXT_API_PREFIX_INVALID（R2：api.baseUrl 必须为 ${expectedApiPrefix}）`);
  } else if (RESERVED_API_PREFIXES.some((reserved) => manifest.api.baseUrl.startsWith(reserved))) {
    reasons.push("EXT_API_PREFIX_CONFLICT（R2：前缀与平台路由冲突）");
  } else {
    const occupiedBy = state.apiPrefixes.get(manifest.api.baseUrl);
    if (occupiedBy !== undefined && occupiedBy !== manifest.id) {
      reasons.push(`EXT_API_PREFIX_CONFLICT（R2：前缀 ${manifest.api.baseUrl} 已被扩展 ${occupiedBy} 占用）`);
    }
  }
  if (typeof manifest.api?.upstream !== "string" || !isInternalAddress(manifest.api.upstream)) {
    reasons.push("EXT_MANIFEST_INVALID（api.upstream 必填且仅允许内网地址）");
  }
  // ── R3：nav.routePrefix 前端路由不撞。
  const expectedRoutePrefix = `/ext/${manifest.id}`;
  if (manifest.nav?.routePrefix !== expectedRoutePrefix) {
    reasons.push(`EXT_ROUTE_INVALID（R3：nav.routePrefix 必须为 ${expectedRoutePrefix}）`);
  } else {
    const occupiedBy = state.routePrefixes.get(manifest.nav.routePrefix);
    if (occupiedBy !== undefined && occupiedBy !== manifest.id) {
      reasons.push(`EXT_ROUTE_CONFLICT（R3：前端路由 ${manifest.nav.routePrefix} 已被扩展 ${occupiedBy} 占用）`);
    }
  }
  if (!NAV_GROUPS.includes(manifest.nav?.group as typeof NAV_GROUPS[number])) {
    reasons.push(`EXT_MANIFEST_INVALID（nav.group 必须为受控枚举 ${NAV_GROUPS.join("/")}）`);
  }
  if (typeof manifest.nav?.order !== "number" || !Number.isInteger(manifest.nav.order) || manifest.nav.order < 0 || manifest.nav.order > 999) {
    reasons.push("EXT_MANIFEST_INVALID（nav.order 必须为 0–999 整数）");
  }
  // ── R4：roles 非空且每一项 ∈ 后台 RBAC 已注册角色。
  const roles = manifest.permissions?.roles;
  if (!Array.isArray(roles) || roles.length === 0) {
    reasons.push("EXT_ROLE_UNKNOWN（R4：permissions.roles 非空）");
  } else {
    const known = Object.keys(OPS_RBAC.roles);
    const unknown = roles.filter((role) => !known.includes(role));
    if (unknown.length > 0) {
      reasons.push(`EXT_ROLE_UNKNOWN（R4：未知角色 ${unknown.join(", ")}，已知 ${known.join(", ")}）`);
    }
  }
  // ── R5：sdkOperations 每一项 ∈ SDK 34 操作白名单（可选字段，存在即校验）。
  const operations = manifest.permissions?.sdkOperations;
  if (operations !== undefined) {
    if (!Array.isArray(operations)) {
      reasons.push("EXT_SDK_OPERATION_UNKNOWN（R5：permissions.sdkOperations 必须为字符串数组）");
    } else {
      const unknown = operations.filter((op) => !OPERATION_IDS.includes(op));
      if (unknown.length > 0) {
        reasons.push(`EXT_SDK_OPERATION_UNKNOWN（R5：不在平台 SDK 34 操作白名单：${unknown.join(", ")}）`);
      }
    }
  }
  // ── R6：mount kind/assetUrl/sandbox。
  const kind = manifest.mount?.kind;
  if (kind !== "route" && kind !== "iframe" && kind !== "micro-frontend") {
    reasons.push("EXT_MOUNT_INVALID（R6：mount.kind 为 route|iframe|micro-frontend）");
  } else if (kind !== "route") {
    const assetUrl = manifest.mount.assetUrl;
    if (typeof assetUrl !== "string" || assetUrl.length === 0) {
      reasons.push("EXT_MOUNT_INVALID（R6：iframe/micro-frontend 必填 mount.assetUrl）");
    } else if (configuresProduction() && !assetUrl.startsWith("https://")) {
      reasons.push("EXT_ASSET_INSECURE（R6：生产环境远程资产必须 https）");
    }
    const sandbox = manifest.mount.sandbox;
    if (sandbox !== undefined && SANDBOX_FORBIDDEN.some((forbidden) => sandbox.includes(forbidden))) {
      reasons.push("EXT_MOUNT_INVALID（R6：sandbox 不弱于保守默认——禁 allow-same-origin/allow-top-navigation）");
    }
  }
  // ── R8：links 声明——label 非空、url 仅 http(s)（防 javascript: 注入）、总数 ≤ 8（ENG-067）。
  if (manifest.links !== undefined) {
    if (!Array.isArray(manifest.links) || manifest.links.length > 8) {
      reasons.push("EXT_LINKS_INVALID（R8：links 为数组且 ≤ 8 项）");
    } else {
      for (const link of manifest.links) {
        if (typeof link?.label !== "string" || link.label.length === 0 || link.label.length > 64) {
          reasons.push("EXT_LINKS_INVALID（R8：links[].label 必填且 ≤64 字符）");
          break;
        }
        if (
          typeof link?.url !== "string" ||
          !(link.url.startsWith("http://") || link.url.startsWith("https://"))
        ) {
          reasons.push("EXT_LINKS_INVALID（R8：links[].url 仅允许 http(s)——防 javascript: 注入）");
          break;
        }
      }
    }
  }
  return reasons;
}

/** manifest 的 sha512 完整性哈希（R7）。 */
export function manifestIntegrityHash(manifest: OpsExtensionManifest): string {
  return createHash("sha512").update(JSON.stringify(manifest), "utf8").digest("hex");
}

/** 从 fixtures 目录加载静态示例注册表（fail-closed：非法 manifest 整体拒绝并披露）。 */
export function loadExtensionRegistry(fixturesDir: string): ExtensionRegistry {
  const entries: RegisteredExtension[] = [];
  const rejected: RejectedManifest[] = [];
  const state = emptyRegistryState();
  let files: string[];
  try {
    files = readdirSync(fixturesDir).filter((name) => name.endsWith(".json")).sort();
  } catch {
    return { entries, rejected: [{ file: fixturesDir, reasons: ["EXT_FIXTURES_DIR_MISSING"] }] };
  }
  for (const name of files) {
    const file = join(fixturesDir, name);
    let manifest: OpsExtensionManifest;
    try {
      manifest = JSON.parse(readFileSync(file, "utf8")) as OpsExtensionManifest;
    } catch (error) {
      rejected.push({ file: name, reasons: [`EXT_MANIFEST_INVALID（JSON 不可解析：${String(error)}）`] });
      continue;
    }
    const reasons = validateManifest(manifest, state);
    if (reasons.length > 0) {
      rejected.push({ file: name, reasons });
      continue;
    }
    state.ids.set(manifest.id, manifest.version);
    state.apiPrefixes.set(manifest.api.baseUrl, manifest.id);
    state.routePrefixes.set(manifest.nav.routePrefix, manifest.id);
    entries.push({
      manifest,
      integrityHash: manifestIntegrityHash(manifest),
      deprecated: false,
      registeredAt: new Date().toISOString(),
      source: "fixtures",
    });
  }
  return { entries, rejected };
}

/**
 * 内存态注册表（注册 API 写入；进程重启丢失——persisted:false 如实标注）。
 * 注册成功即入册并可被 GET /api/extensions 列出；与 fixtures 合并展示。
 */
export class ExtensionRegistryStore {
  private readonly registered = new Map<string, RegisteredExtension>();

  /** 当前注册状态（供 R1-R2-R3 冲突校验：fixtures + 已注册）。 */
  state(fixtures: readonly RegisteredExtension[]): RegistryState {
    const state = emptyRegistryState();
    for (const entry of fixtures) {
      state.ids.set(entry.manifest.id, entry.manifest.version);
      state.apiPrefixes.set(entry.manifest.api.baseUrl, entry.manifest.id);
      state.routePrefixes.set(entry.manifest.nav.routePrefix, entry.manifest.id);
    }
    for (const entry of this.registered.values()) {
      state.ids.set(entry.manifest.id, entry.manifest.version);
      state.apiPrefixes.set(entry.manifest.api.baseUrl, entry.manifest.id);
      state.routePrefixes.set(entry.manifest.nav.routePrefix, entry.manifest.id);
    }
    return state;
  }

  /** 入册（校验通过后调用；R7 回滚由调用方负责）。 */
  register(manifest: OpsExtensionManifest, source: "fixtures" | "registry" = "registry"): RegisteredExtension {
    const entry: RegisteredExtension = {
      manifest,
      integrityHash: manifestIntegrityHash(manifest),
      deprecated: false,
      registeredAt: new Date().toISOString(),
      source,
    };
    this.registered.set(manifest.id, entry);
    return entry;
  }

  /** R7 回滚：WORM append 失败时移除刚入册的条目。 */
  rollback(id: string): void {
    this.registered.delete(id);
  }

  /** 查找已注册扩展（fixtures 与内存注册合并；同 id 以注册 API 写入为准）。 */
  find(id: string, fixtures: readonly RegisteredExtension[]): RegisteredExtension | undefined {
    if (this.registered.has(id)) return this.registered.get(id);
    return fixtures.find((entry) => entry.manifest.id === id);
  }

  /** 与 fixtures 合并展示（同 id 以注册 API 写入为准）。 */
  list(fixtures: readonly RegisteredExtension[]): RegisteredExtension[] {
    const merged = new Map<string, RegisteredExtension>();
    for (const entry of fixtures) merged.set(entry.manifest.id, entry);
    for (const entry of this.registered.values()) merged.set(entry.manifest.id, entry);
    return [...merged.values()].sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
  }
}
