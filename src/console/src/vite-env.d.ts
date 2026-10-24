/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 环境标识 chip：dev / staging / prod（默认 dev） */
  readonly VITE_OPS_ENV?: string;
  /** ops-bff API 基址；默认同源 /api（dev 下由 Vite 代理到 ops-bff） */
  readonly VITE_OPS_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
