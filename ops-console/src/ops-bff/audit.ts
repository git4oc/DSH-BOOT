/**
 * 审计接线（03-技术架构.md §4.3）：后台管理动作映射平台 WORM 审计写入。
 *
 * - 审计类取自平台**六类封闭集**（平台事实 F5，不得新增审计类）：本 BFF 仅使用
 *   policy-change（扩展注册中心重载等管理动作）与 approval（审批代提交）两类；
 * - 五元组审计键按当前操作者 claims 构造（tenantId/isolationGroupId/workspaceId/
 *   agentId + serverName + rawName），与平台审计同格式、同 WORM、同哈希链；
 * - fail-closed：审计通道不可用 = 动作先被拒绝（AUDIT_WORM_UNAVAILABLE）——
 *   后台绝不出现"动作成功但没记上"的状态。
 *
 * 复用方式：相对路径 import 平台 control-plane session-ops 模块（平台契约测试同款
 * 引用模式，platform packages 零改动）。
 */
import {
  WormAuditLog,
  type AuditEvent,
  type MinimalAuditClass,
} from "../../../dsh-boot/packages/control-plane/src/session-ops/session-ops.ts";
import type { UserTokenClaims } from "../../../dsh-boot/packages/control-plane/src/identity-quota/identity.ts";

export function createAuditLog(): WormAuditLog {
  return new WormAuditLog();
}

/** 审计通道可用性前置检查（fail-closed：不可用即拒绝动作，动作先于调用发生）。 */
export function auditReady(log: WormAuditLog): boolean {
  return log.available;
}

/** 管理动作审计类（六类封闭集内取用）。 */
export type ManagementAuditClass = Extract<MinimalAuditClass, "policy-change" | "approval">;

/**
 * 构造管理动作审计事件并写入 WORM（append 失败即抛出 = 动作失败，调用方 fail-closed）。
 * 五元组：tenantId / isolationGroupId / workspaceId / agentId（操作者）+ serverName / rawName。
 */
export function auditManagementAction(
  log: WormAuditLog,
  claims: UserTokenClaims | undefined,
  action: { rawName: string; auditClass: ManagementAuditClass },
): { appended: true; hash: string } {
  const event: AuditEvent = {
    auditClass: action.auditClass,
    tenantId: claims?.tenantId ?? "unknown",
    isolationGroupId: claims?.isolationGroupId ?? "unknown",
    workspaceId: "-",
    agentId: claims?.sub ?? "unknown",
    serverName: "ops-bff",
    rawName: action.rawName,
    at: Date.now(),
  };
  const appended = log.append(event);
  return { appended: true, hash: appended.hash };
}
