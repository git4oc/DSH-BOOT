import { fetchJson } from './client';

export interface HealthItem {
  name: string;
  ok: boolean;
  checkedAt: string;
}

export interface OverviewStats {
  activeSessions24h: number;
  pendingApprovals: number;
  auditEventsToday: number;
  quotaTopTenant: string;
  dsrInProgress: number;
  degradationLevel: string;
}

export interface TrendPoint {
  label: string;
  turns: number;
}

export interface TenantToken {
  tenant: string;
  workspace: number;
  user: number;
  scenario: number;
  connector: number;
}

export type EventType = 'alert' | 'audit' | 'drift' | 'removal';

export interface EventItem {
  id: string;
  time: string;
  type: EventType;
  summary: string;
}

export interface OverviewData {
  health: HealthItem[];
  stats: OverviewStats;
  sessionTrend: TrendPoint[];
  tokenByTenant: TenantToken[];
  events: EventItem[];
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

export function normalizeOverview(raw: unknown): OverviewData {
  const r = asRecord(raw) ?? {};
  const stats = asRecord(r.stats) ?? {};
  return {
    health: Array.isArray(r.health)
      ? r.health.map((h) => {
          const hh = asRecord(h) ?? {};
          return { name: str(hh.name, '-'), ok: hh.ok === true, checkedAt: str(hh.checkedAt, '-') };
        })
      : [],
    stats: {
      activeSessions24h: num(stats.activeSessions24h),
      pendingApprovals: num(stats.pendingApprovals),
      auditEventsToday: num(stats.auditEventsToday),
      quotaTopTenant: str(stats.quotaTopTenant, '-'),
      dsrInProgress: num(stats.dsrInProgress),
      degradationLevel: str(stats.degradationLevel, 'L0'),
    },
    sessionTrend: Array.isArray(r.sessionTrend)
      ? r.sessionTrend.map((p) => {
          const pp = asRecord(p) ?? {};
          return { label: str(pp.label, '-'), turns: num(pp.turns) };
        })
      : [],
    tokenByTenant: Array.isArray(r.tokenByTenant)
      ? r.tokenByTenant.map((t) => {
          const tt = asRecord(t) ?? {};
          return {
            tenant: str(tt.tenant, '-'),
            workspace: num(tt.workspace),
            user: num(tt.user),
            scenario: num(tt.scenario),
            connector: num(tt.connector),
          };
        })
      : [],
    events: Array.isArray(r.events)
      ? r.events.map((e, i) => {
          const ee = asRecord(e) ?? {};
          const type = str(ee.type);
          const allowed: EventType[] = ['alert', 'audit', 'drift', 'removal'];
          return {
            id: str(ee.id) || `event-${i}`,
            time: str(ee.time, '-'),
            type: (allowed as string[]).includes(type) ? (type as EventType) : 'audit',
            summary: str(ee.summary, '-'),
          };
        })
      : [],
  };
}

export async function fetchOverview(): Promise<OverviewData> {
  const raw = await fetchJson<unknown>('/overview');
  return normalizeOverview(raw);
}
