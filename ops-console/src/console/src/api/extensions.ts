import { fetchJson } from './client';

/** 扩展 manifest（声明式注册；与 ops-bff extensions.ts 同构，防御式归一） */
export interface ExtensionManifest {
  id: string;
  version: string;
  title: string;
  nav?: { group?: string; order?: number; routePrefix?: string };
  permissions?: { roles?: string[]; sdkOperations?: string[] };
  mount?: { kind?: string; assetUrl?: string };
  api?: { baseUrl?: string };
  /** 任务契约 embed.entry（动态加载扩展模块）；与 mount.assetUrl 等价处理 */
  embed?: { type?: string; entry?: string };
  /** 扩展模块声明的文档/页面链接（如系统架构蓝图）；fail-closed 仅渲染显式声明项 */
  links?: { label: string; url: string }[];
}

export interface RegisteredExtension {
  manifest: ExtensionManifest;
  /** R7：入册即计算完整性哈希（sha512） */
  integrityHash?: string;
  deprecated?: boolean;
  registeredAt?: string;
}

export interface RejectedManifest {
  file?: string;
  reasons?: string[];
}

export interface ExtensionsData {
  extensions: RegisteredExtension[];
  rejected: RejectedManifest[];
  note?: string;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function normalizeManifest(raw: unknown): ExtensionManifest | null {
  const r = asRecord(raw) ?? {};
  const id = str(r.id);
  if (!id) return null;
  const nav = asRecord(r.nav) ?? {};
  const permissions = asRecord(r.permissions) ?? {};
  const mount = asRecord(r.mount) ?? {};
  const api = asRecord(r.api) ?? {};
  const embed = asRecord(r.embed) ?? undefined;
  return {
    id,
    version: str(r.version, '0.0.0'),
    title: str(r.title, id),
    nav: {
      group: str(nav.group, '业务扩展'),
      order: typeof nav.order === 'number' ? nav.order : 0,
      routePrefix: str(nav.routePrefix) || undefined,
    },
    permissions: {
      roles: strArray(permissions.roles),
      sdkOperations: strArray(permissions.sdkOperations),
    },
    mount: {
      kind: str(mount.kind) || undefined,
      assetUrl: str(mount.assetUrl) || undefined,
    },
    api: { baseUrl: str(api.baseUrl) || undefined },
    embed: embed ? { type: str(embed.type) || undefined, entry: str(embed.entry) || undefined } : undefined,
    links: Array.isArray(r.links)
      ? (r.links as unknown[])
          .map((l) => {
            const rec = asRecord(l) ?? {};
            return { label: str(rec.label), url: str(rec.url) };
          })
          .filter((l): l is { label: string; url: string } => Boolean(l.label && l.url))
      : undefined,
  };
}

function normalizeExtensions(raw: unknown): ExtensionsData {
  const r = asRecord(raw) ?? {};
  const entries: unknown[] = Array.isArray(r.extensions) ? (r.extensions as unknown[]) : [];
  const extensions: RegisteredExtension[] = [];
  for (const entry of entries) {
    // 兼容两种形态：manifest 直出 / { manifest, integrityHash } 包装
    const wrapper = asRecord(entry);
    const manifestRaw = wrapper && asRecord(wrapper.manifest) ? wrapper.manifest : entry;
    const manifest = normalizeManifest(manifestRaw);
    if (!manifest) continue;
    const w = wrapper ?? {};
    extensions.push({
      manifest,
      integrityHash: str(w.integrityHash) || undefined,
      deprecated: w.deprecated === true,
      registeredAt: str(w.registeredAt) || undefined,
    });
  }
  const rejected: RejectedManifest[] = Array.isArray(r.rejected)
    ? (r.rejected as unknown[]).map((x) => {
        const rr = asRecord(x) ?? {};
        return { file: str(rr.file) || undefined, reasons: strArray(rr.reasons) };
      })
    : [];
  return { extensions, rejected, note: str(r.note) || undefined };
}

/** GET /api/extensions：注册中心清单（入册 + 已拒绝 + 说明）；防御式归一 */
export async function fetchExtensions(): Promise<ExtensionsData> {
  const raw = await fetchJson<unknown>('/extensions');
  return normalizeExtensions(raw);
}

/** 扩展可嵌入模块入口：embed.entry 优先，回落 mount.assetUrl（同一契约语义） */
export function embedEntry(manifest: ExtensionManifest): string | undefined {
  return manifest.embed?.entry ?? manifest.mount?.assetUrl ?? undefined;
}
