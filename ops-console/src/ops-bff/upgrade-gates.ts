/**
 * 升级门禁状态（00-管理后台设计方案.md §5 升级门禁页数据源）。
 *
 * - 数据源：仓库门禁证据工件（evidence/GATE-00X/gate00X-report.json，由门禁脚本生成，
 *   AGENTS.md §5：禁止手工编辑）——只读，无改写入口（快照只读原则）；
 * - fail-closed：证据工件不可读即如实标注，不伪造门禁状态。
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/** 单道门禁状态视图（证据工件只读摘要）。 */
export interface GateStatusView {
  readonly gate: string;
  readonly verdict: string;
  readonly at: string;
  /** 证据工件是否就位（未跑过的门禁无工件，如实标注）。 */
  readonly evidenceAvailable: boolean;
  /** 证据工件路径（相对仓库根）。 */
  readonly evidencePath: string;
}

/** 从仓库门禁证据工件读取门禁状态（GATE-001…006；无工件如实标注 evidenceAvailable=false）。 */
export function listGateStatuses(repoRoot: string): { gates: readonly GateStatusView[]; source: string } {
  const evidenceDir = join(repoRoot, "evidence");
  const view: GateStatusView[] = [];
  for (let i = 1; i <= 6; i += 1) {
    const gate = `GATE-00${i}`;
    const dir = join(evidenceDir, gate);
    // 证据命名不统一（GATE-001 report / GATE-002 summary）——多候选如实探测
    const reportPath = [`gate00${i}-report.json`, `gate00${i}-summary.json`]
      .map((name) => join(dir, name))
      .find((path) => existsSync(path));
    let evidenceAvailable = false;
    let verdict = "no-evidence";
    let at = "";
    if (reportPath !== undefined) {
      try {
        // 证据工件字段差异（report: verdict/at；summary: conclusion/ranAt）——统一映射
        const parsed = JSON.parse(readFileSync(reportPath, "utf8")) as {
          verdict?: string;
          conclusion?: string;
          at?: string;
          ranAt?: string;
        };
        verdict = parsed.verdict ?? parsed.conclusion ?? "unknown";
        at = parsed.at ?? parsed.ranAt ?? "";
        evidenceAvailable = true;
      } catch {
        verdict = "evidence-unreadable";
      }
    }
    view.push({ gate, verdict, at, evidenceAvailable, evidencePath: `evidence/${gate}/` });
  }
  void readdirSync;
  return { gates: view, source: "repo-evidence-artifacts" };
}
