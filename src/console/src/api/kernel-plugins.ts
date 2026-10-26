import { fetchJson, postJson } from './client';

/** 内核插件（dsh 官方 CLI 封装管理 profile pluginSet——平台管理域） */
export interface KernelPlugin {
  name: string;
  version: string;
  source: string;
  profile?: string;
}

export interface KernelPluginsData {
  plugins: KernelPlugin[];
  note?: string;
}

/** CLI 操作结果：退出码 + stderr 原样透出（不伪造成功） */
export interface CliOperationResult {
  ok: boolean;
  exitCode?: number;
  stdout?: string;
  stderr?: string;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

/** GET /api/kernel-plugins：内核插件清单（插件名/版本/来源/可选 profile）；防御式归一 */
export async function fetchKernelPlugins(): Promise<KernelPluginsData> {
  const raw = await fetchJson<unknown>('/kernel-plugins');
  const r = asRecord(raw) ?? {};
  const list = Array.isArray(r.plugins) ? (r.plugins as unknown[]) : [];
  const plugins = list.map((x) => {
    const p = asRecord(x) ?? {};
    return {
      name: str(p.name) || '（未命名）',
      version: str(p.version, '0.0.0'),
      source: str(p.source, '未知'),
      profile: str(p.profile) || undefined,
    };
  });
  return { plugins, note: str(r.note) || undefined };
}

/** CLI 操作结果防御式归一：ok 以显式 ok 或 exitCode === 0 判定（不伪造成功） */
function normalizeCliResult(raw: unknown): CliOperationResult {
  const r = asRecord(raw) ?? {};
  const exitCode = typeof r.exitCode === 'number' ? r.exitCode : undefined;
  return {
    ok: r.ok === true || exitCode === 0,
    exitCode,
    stdout: str(r.stdout) || undefined,
    stderr: str(r.stderr) || undefined,
  };
}

/** POST /api/kernel-plugins/add：添加插件（CLI 封装）；错误如实透出（503 CLI_UNAVAILABLE / 4xx 白名单拒绝） */
export async function addKernelPlugin(packageName: string, profile?: string): Promise<CliOperationResult> {
  const raw = await postJson<unknown>('/kernel-plugins/add', {
    packageName,
    profile: profile?.trim() || undefined,
  });
  return normalizeCliResult(raw);
}

/** POST /api/kernel-plugins/remove：移除插件（CLI 封装，UI 键入确认流）；错误如实透出 */
export async function removeKernelPlugin(packageName: string, profile?: string): Promise<CliOperationResult> {
  const raw = await postJson<unknown>('/kernel-plugins/remove', {
    packageName,
    profile: profile?.trim() || undefined,
  });
  return normalizeCliResult(raw);
}
