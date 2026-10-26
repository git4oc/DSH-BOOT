/**
 * ops-bff 入口：加载配置 → 组合依赖 → 监听 127.0.0.1（dev :7302，03-技术架构.md §2.4）。
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.ts";
import { createOpsBffServer } from "./server.ts";

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = join(here, "..", "..");

const config = loadConfig();
const pkg = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8")) as { version?: string };
const version = pkg.version ?? "0.0.0";
const fixturesDir = join(rootDir, "src", "extensions", "fixtures");

const server = createOpsBffServer({ config, version, fixturesDir });
server.listen(config.port, "127.0.0.1", () => {
  console.log(`[ops-bff] listening at http://127.0.0.1:${config.port} (platform: ${config.platformBaseUrl}, version: ${version})`);
});
