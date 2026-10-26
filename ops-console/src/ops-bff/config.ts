/**
 * ops-bff 配置（环境变量注入）。
 *
 * 零自有数据库——状态唯一事实源是平台控制面（ops-console AGENTS.md 工程约定）。
 * 设计依据：analysis/ops-console/03-技术架构.md §2.3/§2.4。
 */
export interface OpsBffConfig {
  /** 平台控制面基址（dev 拓扑：`pnpm dev:up` 网关桩 :7301）。 */
  readonly platformBaseUrl: string;
  /** ops-bff 监听端口（03-技术架构.md §2.4：dev :7302）。 */
  readonly port: number;
  /** 用户令牌签名 secret（未注入 ⇒ 用户令牌通道不可用，登录路由 503 fail-closed）。 */
  readonly authSecret: string | undefined;
  /** 登录口令（未注入 ⇒ 登录一律拒绝，fail-closed；timing-safe 校验）。 */
  readonly authPassword: string | undefined;
  /** 机读静态令牌（未注入 ⇒ 仅用户令牌通道）。 */
  readonly machineToken: string | undefined;
  /** 用户令牌 TTL（秒）。 */
  readonly userTokenTtlSeconds: number;
  /** 扩展注册表持久化路径（MVP-4：文件背书，重启不丢；未注入 ⇒ 持久化关闭，persisted:false 如实标注）。 */
  readonly registryPath: string | undefined;
  /** 扩展嵌入令牌 TTL（秒；MVP-4 t30 短 TTL 缺省 300——只授权 /api/ext/<id>/* 资产路径）。 */
  readonly embedTokenTtlSeconds: number;
  /** 部署环境（production 时扩展资产强制 https，R6 简化版）。 */
  readonly env: "development" | "production";
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): OpsBffConfig {
  const parsed = Number.parseInt(env.OPS_BFF_PORT ?? "7302", 10);
  const port = Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : 7302;
  return {
    platformBaseUrl: env.DSH_BOOT_URL ?? "http://127.0.0.1:7301",
    port,
    authSecret: env.OPS_AUTH_SECRET,
    authPassword: env.OPS_AUTH_PASSWORD,
    machineToken: env.OPS_AUTH_TOKEN,
    userTokenTtlSeconds: 3600,
    registryPath: env.OPS_EXTENSION_REGISTRY_PATH,
    embedTokenTtlSeconds: 300,
    env: env.NODE_ENV === "production" ? "production" : "development",
  };
}
