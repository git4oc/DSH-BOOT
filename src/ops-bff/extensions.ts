/**
 * 扩展注册中心 MVP-1（静态注册表）：读取 src/extensions/fixtures/ 示例 manifest，
 * fail-closed 校验（03-技术架构.md §3.3 R1–R7 简化版），任一规则失败整体拒绝入册。
 *
 * 注册语义继承平台四注册表范式（平台事实 F3）：id 只增不改、同名拒绝不覆盖、
 * deprecated 标记退役。前缀即隔离边界：前端 `/ext/<id>/`、API `/api/ext/<id>/`。
 *
 * R1–R7 简化版（MVP-1 静态只读）：
 *   R1 id 格式 `[a-z0-9-]{1,32}` 且 id+version 不重复；R2 api.baseUrl === `/api/ext/<id>/`
 *   且前缀无冲突；R3 nav.routePrefix === `/ext/<id>` 且前缀无冲突；R4 roles 非空且
 *   均为后台 RBAC 已知角色；R5 sdkOperations 均在平台 SDK 34 操作白名单内（F7）；
 *   R6 kind=iframe|micro-frontend 必须声明 assetUrl 且 production 强制 https；
 *   R7 入册即计算 manifest sha512 完整性哈希并随清单返回（注册 API 与 WORM append
 *   接线在 M3 接入，本版为静态只读）。
 *
 * 示例 manifest 目录在防腐白名单内（anti-corruption-check fixtures/）。
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OPERATION_IDS } from "../../../dsh-boot/packages/sdk/src/index.ts";
import { OPS_RBAC } from "./auth.ts";

/** 扩展 manifest（声明式注册，业务功能唯一接入路径——防腐红线 2）。 */
export interface OpsExtensionManifest {
  readonly id: string;
  readonly version: string;
  readonly title: string;
  readonly nav: {
    readonly group: string;
    readonly order: number;
    readonly routePrefix: string;
  };
  readonly permissions: {
    readonly roles: readonly string[];
    readonly sdkOperations: readonly string[];
  };
  readonly mount: {
    readonly kind: "route" | "iframe" | "micro-frontend";
    readonly assetUrl?: string;
  };
  readonly api: {
    readonly baseUrl: string;
  };
}

/** 入册条目（R7：入册即计算完整性哈希）。 */
export interface RegisteredExtension {
  readonly manifest: OpsExtensionManifest;
  /** manifest 的 sha512 完整性哈希（R7 简化版：入册时计算）。 */
  readonly integrityHash: string;
  /** 平台四注册表范式：deprecated 标记退役（MVP-1 静态注册表恒为 false）。 */
  readonly deprecated: false;
  readonly registeredAt: string;
}

export interface RejectedManifest {
  readonly file: string;
  readonly reasons: readonly string[];
}

export interface ExtensionRegistry {
  readonly entries: readonly RegisteredExtension[];
  readonly rejected: readonly RejectedManifest[];
}

const ID_PATTERN = /^[a-z0-9-]{1,32}$/;

/**
 * fail-closed 校验（R1–R7 简化版）：返回违规原因列表，空数组 = 通过。
 * 任一规则失败即整体拒绝入册，不降级。
 */
export function validateManifest(
  manifest: OpsExtensionManifest,
  seenIds: Map<string, string>,
): string[] {
  const reasons: string[] = [];
  if (typeof manifest.id !== "string" || !ID_PATTERN.test(manifest.id)) {
    reasons.push("EXT_ID_INVALID（R1：id 必须为 [a-z0-9-]{1,32}）");
  } else {
    const previous = seenIds.get(manifest.id);
    if (previous !== undefined) {
      reasons.push(`EXT_ID_DUPLICATE（R1：id ${manifest.id} 与 ${previous} 重复——id 只增不改）`);
    }
  }
  if (typeof manifest.version !== "string" || manifest.version.length === 0) {
    reasons.push("EXT_VERSION_MISSING（R1：version 必填）");
  }
  if (manifest.api?.baseUrl !== `/api/ext/${manifest.id}/`) {
    reasons.push(`EXT_API_PREFIX_INVALID（R2：api.baseUrl 必须为 /api/ext/${manifest.id}/）`);
  }
  if (manifest.nav?.routePrefix !== `/ext/${manifest.id}`) {
    reasons.push(`EXT_ROUTE_PREFIX_INVALID（R3：nav.routePrefix 必须为 /ext/${manifest.id}）`);
  }
  const roles = manifest.permissions?.roles;
  if (!Array.isArray(roles) || roles.length === 0) {
    reasons.push("EXT_ROLES_EMPTY（R4：permissions.roles 非空）");
  } else {
    const known = Object.keys(OPS_RBAC.roles);
    const unknown = roles.filter((role) => !known.includes(role));
    if (unknown.length > 0) {
      reasons.push(`EXT_ROLES_UNKNOWN（R4：未知角色 ${unknown.join(", ")}，已知 ${known.join(", ")}）`);
    }
  }
  const operations = manifest.permissions?.sdkOperations;
  if (!Array.isArray(operations) || operations.length === 0) {
    reasons.push("EXT_SDK_OPERATIONS_EMPTY（R5：permissions.sdkOperations 非空）");
  } else {
    const unknown = operations.filter((op) => !OPERATION_IDS.includes(op));
    if (unknown.length > 0) {
      reasons.push(`EXT_SDK_OPERATION_UNKNOWN（R5：不在平台 SDK 34 操作白名单：${unknown.join(", ")}）`);
    }
  }
  const kind = manifest.mount?.kind;
  if (kind !== "route" && kind !== "iframe" && kind !== "micro-frontend") {
    reasons.push("EXT_MOUNT_KIND_INVALID（R6：mount.kind 为 route|iframe|micro-frontend）");
  } else if (kind !== "route") {
    const assetUrl = manifest.mount.assetUrl;
    if (typeof assetUrl !== "string" || assetUrl.length === 0) {
      reasons.push("EXT_ASSET_URL_MISSING（R6：iframe/micro-frontend 必须声明 assetUrl）");
    } else if (assetUrl.startsWith("https://") === false) {
      reasons.push("EXT_ASSET_INSECURE（R6：远程资产必须 https）");
    }
  }
  return reasons;
}

/** 从 fixtures 目录加载并校验静态注册表（fail-closed：非法 manifest 整体拒绝并披露）。 */
export function loadExtensionRegistry(fixturesDir: string): ExtensionRegistry {
  const entries: RegisteredExtension[] = [];
  const rejected: RejectedManifest[] = [];
  const seenIds = new Map<string, string>();
  const seenApiPrefixes = new Set<string>();
  const seenRoutePrefixes = new Set<string>();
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
    const reasons = validateManifest(manifest, seenIds);
    const apiPrefixConflict = seenApiPrefixes.has(manifest.api?.baseUrl ?? "");
    const routePrefixConflict = seenRoutePrefixes.has(manifest.nav?.routePrefix ?? "");
    if (apiPrefixConflict) reasons.push(`EXT_API_PREFIX_CONFLICT（R2：前缀 ${manifest.api?.baseUrl} 已被占用）`);
    if (routePrefixConflict) reasons.push(`EXT_ROUTE_PREFIX_CONFLICT（R3：前缀 ${manifest.nav?.routePrefix} 已被占用）`);
    if (reasons.length > 0) {
      rejected.push({ file: name, reasons });
      continue;
    }
    seenIds.set(manifest.id, manifest.version);
    seenApiPrefixes.add(manifest.api.baseUrl);
    seenRoutePrefixes.add(manifest.nav.routePrefix);
    entries.push({
      manifest,
      integrityHash: createHash("sha512").update(JSON.stringify(manifest), "utf8").digest("hex"),
      deprecated: false,
      registeredAt: new Date().toISOString(),
    });
  }
  return { entries, rejected };
}

/** fixtures 目录定位（相对仓库根；dev 用本仓相对路径）。 */
export function fixturesDirFor(rootDir: string): string {
  return join(rootDir, "src", "extensions", "fixtures");
}
