/**
 * 内核插件管理（dsh CLI 封装，平台管理域功能——与域池/升级门禁同级）。
 *
 * CLI 是官方接口（/usr/local/bin/dsh，`dsh plugin --profile <name> <pnpm-args...>`
 * 转发 pnpm 管理 profile pluginSet）——**封装不是 hack**；source 如实标注
 * "cli-wrapper"，平台出正式 API 后可切换。
 *
 * 安全硬约束（03-技术架构.md §4 同款 fail-closed 口径）：
 * - execFile 无 shell：参数数组直传（shell: false），禁止字符串拼接进 shell；
 * - 包名/profile 名白名单正则 ^[a-z0-9@/._-]+$ 且不得以 "-" 开头（防参数注入：
 *   shell 元字符、空格、选项注入一律拒绝）；
 * - 超时保护：子进程超时杀掉（execFile timeout）。
 *
 * fail-closed：CLI 不可用 → 503 CLI_WRAPPER_UNAVAILABLE；pnpm 失败 → 透出
 * 退出码与 stderr，不伪造成功。
 */
import { execFile } from "node:child_process";

/** 包名/profile 名白名单：[a-z0-9@/._-]+ 且不以 "-" 开头（防 shell 元字符与参数注入）。 */
export const NAME_PATTERN = /^[a-z0-9@/._-]+$/;

export function isAllowedName(value: string): boolean {
  return NAME_PATTERN.test(value) && !value.startsWith("-");
}

/** 单次 CLI 执行结果（ok=false 时透出退出码与 stderr，不伪造成功）。 */
export interface CliResult {
  ok: boolean;
  /** CLI 不可用（二进制不存在等，ENOENT）→ 503 CLI_WRAPPER_UNAVAILABLE。 */
  unavailable?: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** CLI executor（可注入：契约测试不真跑 dsh）。 */
export type CliExecutor = (args: readonly string[]) => Promise<CliResult>;

/** 默认 executor：execFile 无 shell + 超时杀子进程（fail-closed 透出退出码与 stderr）。 */
export function defaultCliExecutor(dshPath = "/usr/local/bin/dsh", timeoutMs = 300_000): CliExecutor {
  return (args) => {
    return new Promise((resolve) => {
      execFile(dshPath, [...args], { timeout: timeoutMs, shell: false }, (error, stdout, stderr) => {
        if (error) {
          const unavailable = (error as NodeJS.ErrnoException).code === "ENOENT";
          const exitCode = typeof error.code === "number" ? error.code : -1;
          resolve({
            ok: false,
            unavailable,
            exitCode,
            stdout: String(stdout ?? ""),
            stderr: String(stderr ?? "") || error.message,
          });
          return;
        }
        resolve({ ok: true, exitCode: 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
      });
    });
  };
}

export interface KernelPluginInfo {
  readonly name: string;
  readonly version?: string;
  /** CLI 版本无版本信息时为 "-"（不伪造）。 */
  readonly source: "cli-wrapper";
}

export interface KernelPluginList {
  readonly source: "cli-wrapper";
  readonly profile: string;
  readonly plugins: readonly KernelPluginInfo[];
  /** CLI 原始输出（可诊断呈现，不伪造结构）。 */
  readonly raw: string;
}

/** 校验失败原因（包名/profile 名白名单）。 */
export function nameRejection(value: string, kind: "包名" | "profile 名"): string | undefined {
  if (typeof value !== "string" || value.length === 0) {
    return `${kind}必填`;
  }
  if (!NAME_PATTERN.test(value)) {
    return `${kind}含白名单外字符（仅允许 [a-z0-9@/._-]，拒绝 shell 元字符与空格）`;
  }
  if (value.startsWith("-")) {
    return `${kind}不得以 "-" 开头（防参数注入）`;
  }
  return undefined;
}

/** pnpm list --json 输出的防御性解析（解析失败回退 raw，不伪造结构）。 */
function parsePluginList(profile: string, raw: string): KernelPluginList {
  const fallback: KernelPluginList = { source: "cli-wrapper", profile, plugins: [], raw };
  try {
    const parsed = JSON.parse(raw) as unknown;
    const root = Array.isArray(parsed) ? parsed[0] : parsed;
    if (root === null || typeof root !== "object") return fallback;
    const dependencies = (root as { dependencies?: Record<string, { version?: string }> }).dependencies;
    if (dependencies === undefined || typeof dependencies !== "object") return fallback;
    const plugins = Object.entries(dependencies).map(([name, meta]) => ({
      name,
      version: typeof meta?.version === "string" ? meta.version : "-",
      source: "cli-wrapper" as const,
    }));
    return { source: "cli-wrapper", profile, plugins, raw };
  } catch {
    return fallback;
  }
}

/**
 * 列出 profile pluginSet：`dsh plugin --profile <name> list --json` 转发。
 * CLI 输出为 pnpm list --json 结构（name/version 防御性解析，失败回退 raw）。
 */
export function listKernelPlugins(profile: string, executor: CliExecutor): Promise<KernelPluginList & { result: CliResult }> {
  return executor(["plugin", "--profile", profile, "list", "--json"]).then((result) => {
    if (!result.ok) {
      return { source: "cli-wrapper" as const, profile, plugins: [], raw: result.stdout, result };
    }
    return { ...parsePluginList(profile, result.stdout), result };
  });
}

/** 封装 `dsh plugin --profile <name> add <pkg>`（参数数组直传，无 shell）。 */
export function addKernelPlugin(profile: string, pkg: string, executor: CliExecutor): Promise<CliResult> {
  return executor(["plugin", "--profile", profile, "add", pkg]);
}

/** 封装 `dsh plugin --profile <name> remove <pkg>`（参数数组直传，无 shell）。 */
export function removeKernelPlugin(profile: string, pkg: string, executor: CliExecutor): Promise<CliResult> {
  return executor(["plugin", "--profile", profile, "remove", pkg]);
}
