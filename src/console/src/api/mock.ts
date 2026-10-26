import type { AuditData, AuditEvent } from './audit';
import type { Approval } from './approvals';
import type { ExtensionsData } from './extensions';
import type { KernelPluginsData } from './kernel-plugins';
import type { OverviewData } from './overview';

/**
 * MVP-1 占位数据（非实时）：仅在 ops-bff 不可达时作为回退展示，
 * UI 上必须以「占位」徽标如实标注（不伪造通过/不编造数字）。
 * 内容只含平台概念，无业务语义。
 */
export const MOCK_APPROVALS: Approval[] = [
  {
    id: 'apm-20261024-001',
    sessionId: 'sess-8f3a12c9',
    turnId: 'turn-04',
    tool: 'sandbox.exec',
    tenant: 'tenant-alpha',
    scenario: 'report-gen',
    requester: 'agent:runner-1',
    dangerous: true,
    status: 'pending',
    argsPreview: { cmd: 'rm -rf ./tmp/cache', cwd: '/workspace', token: '▮▮▮▮▮▮▮▮' },
    argsDigest: 'sha256:9c4f…e2a1',
    createdAt: '2026-10-24T16:20:00Z',
    expiresAt: '2026-10-24T16:50:00Z',
  },
  {
    id: 'apm-20261024-002',
    sessionId: 'sess-2b7e90d4',
    turnId: 'turn-11',
    tool: 'connector.fetch',
    tenant: 'tenant-beta',
    scenario: 'sync-daily',
    requester: 'agent:runner-2',
    status: 'pending',
    argsPreview: { url: 'https://example.com/feed', limit: 100, apiKey: '▮▮▮▮▮▮▮▮' },
    argsDigest: 'sha256:71ba…0d3c',
    createdAt: '2026-10-24T16:28:00Z',
    expiresAt: '2026-10-24T17:28:00Z',
  },
  {
    id: 'apm-20261024-003',
    sessionId: 'sess-c1d55f02',
    turnId: 'turn-02',
    tool: 'fs.export',
    tenant: 'tenant-alpha',
    requester: 'agent:runner-1',
    status: 'pending',
    argsPreview: { path: '/data/export.csv', truncate: '已截断(preview 64KiB上限)' },
    argsDigest: 'sha256:aa17…f9b2',
    createdAt: '2026-10-24T15:02:00Z',
    expiresAt: '2026-10-24T15:32:00Z',
  },
  {
    id: 'apm-20261024-004',
    sessionId: 'sess-4d0a7c11',
    turnId: 'turn-07',
    tool: 'sandbox.exec',
    tenant: 'tenant-gamma',
    requester: 'agent:runner-3',
    status: 'timeout',
    argsPreview: { cmd: 'migrate --stage', token: '▮▮▮▮▮▮▮▮' },
    argsDigest: 'sha256:5de0…88c4',
    createdAt: '2026-10-24T14:00:00Z',
    expiresAt: '2026-10-24T14:30:00Z',
  },
  {
    id: 'apm-20261024-005',
    sessionId: 'sess-9e2f40ab',
    turnId: 'turn-01',
    tool: 'connector.fetch',
    tenant: 'tenant-beta',
    requester: 'agent:runner-2',
    status: 'approved',
    argsPreview: { url: 'https://example.com/status', apiKey: '▮▮▮▮▮▮▮▮' },
    argsDigest: 'sha256:3f6c…d210',
    createdAt: '2026-10-24T11:10:00Z',
    decidedAt: '2026-10-24T11:18:00Z',
    decidedBy: 'ops-admin',
  },
  {
    id: 'apm-20261024-006',
    sessionId: 'sess-77aa01e6',
    turnId: 'turn-05',
    tool: 'tool.invoke',
    tenant: 'tenant-alpha',
    requester: 'agent:runner-1',
    status: 'rejected',
    reason: '目标环境与工单不符，驳回后由发起方重新提交',
    argsPreview: { target: 'staging', force: true, token: '▮▮▮▮▮▮▮▮' },
    argsDigest: 'sha256:e8d2…447b',
    createdAt: '2026-10-24T10:05:00Z',
    decidedAt: '2026-10-24T10:21:00Z',
    decidedBy: 'ops-admin',
  },
];

export const MOCK_OVERVIEW: OverviewData = {
  health: [
    { name: '域外控制面', ok: true, checkedAt: '2026-10-24T16:58:00Z' },
    { name: '反向网关', ok: true, checkedAt: '2026-10-24T16:58:00Z' },
    { name: '隔离域池（热/温/零）', ok: false, checkedAt: '2026-10-24T16:55:00Z' },
    { name: '外部依赖（IdP/对象存储）', ok: true, checkedAt: '2026-10-24T16:58:00Z' },
  ],
  stats: {
    activeSessions24h: 42,
    pendingApprovals: 3,
    auditEventsToday: 1287,
    quotaTopTenant: 'tenant-alpha',
    dsrInProgress: 2,
    degradationLevel: 'L1',
  },
  sessionTrend: [
    { label: '00:00', turns: 12 },
    { label: '02:00', turns: 8 },
    { label: '04:00', turns: 6 },
    { label: '06:00', turns: 10 },
    { label: '08:00', turns: 18 },
    { label: '10:00', turns: 26 },
    { label: '12:00', turns: 31 },
    { label: '14:00', turns: 28 },
    { label: '16:00', turns: 33 },
  ],
  tokenByTenant: [
    { tenant: 'tenant-alpha', workspace: 120, user: 80, scenario: 60, connector: 40 },
    { tenant: 'tenant-beta', workspace: 90, user: 110, scenario: 30, connector: 20 },
    { tenant: 'tenant-gamma', workspace: 40, user: 30, scenario: 25, connector: 35 },
    { tenant: 'tenant-delta', workspace: 70, user: 45, scenario: 50, connector: 25 },
  ],
  events: [
    { id: 'ev-1', time: '16:52', type: 'alert', summary: '隔离域池温域水位超过 80%，建议值守关注' },
    { id: 'ev-2', time: '16:41', type: 'audit', summary: 'ops-admin 通过审批 apm-20261024-005（决策入 WORM 哈希链）' },
    { id: 'ev-3', time: '16:20', type: 'drift', summary: '连接器生命周期事件：feed-source 版本升级已授权' },
    { id: 'ev-4', time: '15:47', type: 'removal', summary: '未授权漂移域 drift-0c3 已摘除并留痕' },
    { id: 'ev-5', time: '15:12', type: 'audit', summary: '取证包导出 evb-9f2（范围：今日 00:00 起）' },
  ],
};

/** 审计事件原始数据（时间升序：最旧在前，便于构造连续哈希链；占位数据非实时） */
const RAW_AUDIT: Omit<AuditEvent, 'id' | 'hash' | 'prevHash'>[] = [
  { at: '2026-10-24T09:02:00Z', operator: 'ops-admin', actionClass: 'policy-change', resource: 'extensions/registry', summary: '扩展注册中心清单重载（2 条通过校验，1 条被拒）', outcome: 'success', detail: { registryVersion: 3, token: '▮▮▮▮▮▮▮▮' } },
  { at: '2026-10-24T10:21:00Z', operator: 'ops-admin', actionClass: 'approval', resource: 'approvals/apm-20261024-006', summary: '审批驳回：目标环境与工单不符', outcome: 'denied', detail: { reason: '目标环境与工单不符', token: '▮▮▮▮▮▮▮▮' } },
  { at: '2026-10-24T11:03:00Z', operator: 'agent:runner-2', actionClass: 'tool-verdict', resource: 'tools/connector.fetch', summary: '工具裁决：连接器调用被白名单拒绝', outcome: 'denied', detail: { tool: 'connector.fetch', apiKey: '▮▮▮▮▮▮▮▮' } },
  { at: '2026-10-24T11:18:00Z', operator: 'ops-admin', actionClass: 'approval', resource: 'approvals/apm-20261024-005', summary: '审批通过：连接器状态查询', outcome: 'success', detail: { decidedBy: 'ops-admin', apiKey: '▮▮▮▮▮▮▮▮' } },
  { at: '2026-10-24T12:40:00Z', operator: 'ops-admin', actionClass: 'credential-exception', resource: 'credentials/exception', summary: '凭证例外使用已记录（对象存储只读凭证）', outcome: 'success', detail: { scope: 'object-storage:read', secret: '▮▮▮▮▮▮▮▮' } },
  { at: '2026-10-24T13:05:00Z', operator: 'agent:runner-1', actionClass: 'allowlist-register-denied', resource: 'allowlist/tools', summary: '工具白名单注册被拒：清单哈希与声明不符', outcome: 'denied', detail: { declaredHash: 'sha256:…7fa1', token: '▮▮▮▮▮▮▮▮' } },
  { at: '2026-10-24T13:52:00Z', operator: 'ops-admin', actionClass: 'domain-gate', resource: 'domains/drift-0c3', summary: '域门禁校验：未授权漂移域进入摘除流程', outcome: 'success', detail: { domain: 'drift-0c3', fencingEpoch: 7 } },
  { at: '2026-10-24T14:30:00Z', operator: 'ops-viewer', actionClass: 'policy-change', resource: 'policies/quota', summary: '配额策略读取（只读角色，无变更）', outcome: 'success', detail: { role: 'ops-viewer' } },
  { at: '2026-10-24T15:12:00Z', operator: 'ops-admin', actionClass: 'policy-change', resource: 'evidence-packages/evb-9f2', summary: '取证包导出留痕（范围：今日 00:00 起）', outcome: 'success', detail: { range: '2026-10-24T00:00Z~', exportKey: '▮▮▮▮▮▮▮▮' } },
  { at: '2026-10-24T15:47:00Z', operator: 'ops-admin', actionClass: 'domain-gate', resource: 'domains/drift-0c3', summary: '未授权漂移域摘除完成并留痕', outcome: 'success', detail: { domain: 'drift-0c3', fencingEpoch: 8 } },
  { at: '2026-10-24T16:05:00Z', operator: 'agent:runner-3', actionClass: 'tool-verdict', resource: 'tools/sandbox.exec', summary: '工具裁决：沙箱执行被策略拒绝', outcome: 'denied', detail: { tool: 'sandbox.exec', token: '▮▮▮▮▮▮▮▮' } },
  { at: '2026-10-24T16:41:00Z', operator: 'ops-admin', actionClass: 'approval', resource: 'approvals/apm-20261024-001', summary: '危险操作审批进入待审队列（T_a 倒计时）', outcome: 'success', detail: { dangerous: true, token: '▮▮▮▮▮▮▮▮' } },
];

/**
 * MVP-2 审计占位数据：哈希链按时间序连续构造（prevHash = 上一条 hash），
 * 展示序为最新在前；页内 prevHash 复算可真实通过——复算逻辑与 live 数据一致。
 */
export const MOCK_AUDIT: AuditData = (() => {
  let prev = '';
  const events = RAW_AUDIT.map((e, i) => {
    const hash = `sha256:${String(i + 1).padStart(4, '0')}…${((i + 1) * 7919 % 65536).toString(16).padStart(4, '0')}`;
    const ev: AuditEvent = { ...e, id: `audit-${String(i + 1).padStart(4, '0')}`, prevHash: prev, hash };
    prev = hash;
    return ev;
  });
  return { events: [...events].reverse(), chain: { total: events.length, headHash: prev } };
})();

/**
 * MVP-3 扩展注册表占位数据（与 src/extensions/fixtures/ 同源）：
 * 仅在 ops-bff 不可达时作为回退展示，UI 以「占位数据」徽标如实标注。
 */
export const MOCK_EXTENSIONS: ExtensionsData = {
  extensions: [
    {
      manifest: {
        id: 'demo-extension',
        version: '0.1.0',
        title: '示例扩展（占位扩展，演示扩展注册中心 MVP-1）',
        nav: { group: '业务扩展', order: 1, routePrefix: '/ext/demo-extension' },
        permissions: {
          roles: ['ops-admin'],
          sdkOperations: ['listWorkspaces', 'listApprovals', 'getUsage'],
        },
        mount: { kind: 'route' },
        api: { baseUrl: '/api/ext/demo-extension/' },
      },
      integrityHash: 'sha512:占位（真实哈希由注册 API 入册时计算）',
      deprecated: false,
      registeredAt: '2026-10-24T17:00:00Z',
    },
  ],
  rejected: [
    { file: 'invalid-route-prefix.json', reasons: ['routePrefix 违反 R3：/ext/wrong-prefix'] },
  ],
  note: 'MVP-1 静态注册表：manifest 源 src/extensions/fixtures/（防腐白名单目录）；未注册/已拒绝扩展路由按 fail-closed 拒绝。',
};

/**
 * 内核插件占位数据（非实时）：仅在 ops-bff 不可达时作为回退展示，
 * UI 以「占位数据」徽标如实标注（不伪造 CLI 操作结果）。
 */
export const MOCK_KERNEL_PLUGINS: KernelPluginsData = {
  plugins: [
    { name: 'dsh-plugin-web-shell', version: '0.1.0', source: 'profile:default' },
    { name: 'dsh-plugin-observability', version: '0.1.0', source: 'profile:default' },
  ],
  note: 'MVP 占位数据（非实时）：内核插件清单由 dsh 官方 CLI 封装 API（t26）提供，ops-bff 就绪后接真。',
};
