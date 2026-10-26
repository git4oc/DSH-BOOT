import type { ReactElement } from 'react';

/** 一级导航（10 + 1）：平台十项按值守频率递减排序，末尾为业务扩展分组位（02 §2.2） */
export interface NavItem {
  key: string;
  label: string;
  en: string;
  path: string;
  /** 审批项角标显示 pending 数（02 §2.4） */
  badge?: 'pending';
}

export const PLATFORM_NAV: NavItem[] = [
  { key: 'overview', label: '总览', en: 'Overview', path: '/overview' },
  { key: 'sessions', label: '会话', en: 'Sessions', path: '/sessions' },
  { key: 'approvals', label: '审批', en: 'Approvals', path: '/approvals', badge: 'pending' },
  { key: 'audit', label: '审计', en: 'Audit', path: '/audit' },
  { key: 'quota', label: '配额', en: 'Quota', path: '/quota' },
  { key: 'dsr', label: 'DSR', en: 'Data Requests', path: '/dsr' },
  { key: 'degradation', label: '降级', en: 'Degradation', path: '/degradation' },
  { key: 'upgrade-gates', label: '升级门禁', en: 'Upgrade Gates', path: '/upgrade-gates' },
  { key: 'domain-pool', label: '域池', en: 'Domain Pool', path: '/domain-pool' },
  { key: 'plugins', label: '内核插件', en: 'Kernel Plugins', path: '/plugins' },
];

export const EXT_GROUP = { key: 'extensions', label: '业务扩展', en: 'Extensions', path: '/extensions' };

/** 业务扩展路由前缀（03-技术架构 §0.2：前缀即隔离边界） */
export const EXT_ROUTE_PATTERN = '/ext/:id/*';

/** 单色描边图标（02 §7.4：与平台一致的 24px 描边风格） */
export function Icon({ name, className }: { name: string; className?: string }) {
  const cls = className ?? 'h-4.5 w-4.5 shrink-0';
  const base = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  let shape: ReactElement;
  switch (name) {
    case 'overview':
      shape = (
        <g {...base}>
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
        </g>
      );
      break;
    case 'sessions':
      shape = (
        <g {...base}>
          <path d="M4 5.5h16v11H8l-4 4z" />
        </g>
      );
      break;
    case 'approvals':
      shape = (
        <g {...base}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M8.4 12.2l2.4 2.4 4.8-5" />
        </g>
      );
      break;
    case 'audit':
      shape = (
        <g {...base}>
          <path d="M6 3.5h8.5L19 8v12.5H6z" />
          <path d="M9 11h6M9 14.5h6M9 18h4" />
        </g>
      );
      break;
    case 'quota':
      shape = (
        <g {...base}>
          <path d="M4 14.5a8 8 0 0 1 16 0" />
          <path d="M12 14.5L16 9" />
          <path d="M3.5 20.5h17" />
        </g>
      );
      break;
    case 'dsr':
      shape = (
        <g {...base}>
          <path d="M20 12a8 8 0 1 1-2.34-5.66" />
          <path d="M18.5 3v4h-4" />
        </g>
      );
      break;
    case 'degradation':
      shape = (
        <g {...base}>
          <path d="M3.5 6l6.5 6 4-3.5 6.5 7" />
          <path d="M20.5 11v4.5H16" />
        </g>
      );
      break;
    case 'upgrade-gates':
      shape = (
        <g {...base}>
          <path d="M12 3l7 2.8v6c0 4.6-3 7.6-7 9.2-4-1.6-7-4.6-7-9.2v-6z" />
          <path d="M9.5 12l1.8 1.8 3.5-3.6" />
        </g>
      );
      break;
    case 'domain-pool':
      shape = (
        <g {...base}>
          <ellipse cx="12" cy="5.5" rx="7" ry="2.8" />
          <path d="M5 5.5v13c0 1.55 3.13 2.8 7 2.8s7-1.25 7-2.8v-13" />
          <path d="M5 12c0 1.55 3.13 2.8 7 2.8s7-1.25 7-2.8" />
        </g>
      );
      break;
    case 'plugins':
      shape = (
        <g {...base}>
          <rect x="3.5" y="8" width="6" height="8" rx="1.5" />
          <rect x="14.5" y="8" width="6" height="8" rx="1.5" />
          <path d="M9.5 12h5M6.5 8V5.5M17.5 8V5.5M6.5 16v2.5M17.5 16v2.5" />
        </g>
      );
      break;
    case 'extensions':
      shape = (
        <g {...base}>
          <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.5" />
          <rect x="13" y="3.5" width="7.5" height="7.5" rx="1.5" />
          <rect x="3.5" y="13" width="7.5" height="7.5" rx="1.5" />
          <path d="M16.75 13.5v6.5M13.5 16.75H20" />
        </g>
      );
      break;
    case 'menu':
      shape = (
        <g {...base}>
          <path d="M4 7h16M4 12h16M4 17h16" />
        </g>
      );
      break;
    default:
      shape = <g {...base} />;
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cls}>
      {shape}
    </svg>
  );
}
