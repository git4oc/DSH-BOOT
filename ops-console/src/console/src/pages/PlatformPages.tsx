import { fetchQuota, fetchDsr, fetchDegradation, fetchDomainPool } from '../api/management';
import { PlatformApiPage } from './PlatformApiPage';

/** 配额与计费页（MVP-2）：getUsage 映射（GET /v1/usage）；fail-closed 如实呈现 */
export function QuotaPage() {
  return (
    <PlatformApiPage
      title="配额与计费"
      desc="平台配额与计费归集（getUsage → GET /v1/usage）"
      fetcher={fetchQuota}
      capabilities={
        <ul className="list-disc space-y-1 pl-5 text-app-muted">
          <li>配额四维聚合视图（公平调度：超额按比例限速不连坐）</li>
          <li>exportUsage 用量导出（平台 API 开放后接入）</li>
        </ul>
      }
    />
  );
}

/** DSR 请求页（MVP-2）：八类清单 + 撤销窗口（SDK 无 DSR 查询操作——如实呈现） */
export function DsrPage() {
  return (
    <PlatformApiPage
      title="DSR 请求"
      desc="数据主体权利请求（DSR 八类清单 + 墓碑 + 撤销窗口）"
      fetcher={fetchDsr}
      capabilities={
        <ul className="list-disc space-y-1 pl-5 text-app-muted">
          <li>DSR 八类清单视图（删除证明：墓碑 + 撤销窗口倒计时）</li>
          <li>平台 SDK 34 操作不含 DSR 查询——缺能力 = 如实等待平台需求流程扩 API</li>
        </ul>
      }
    />
  );
}

/** 降级状态页（MVP-1 范围）：降级阶梯展示（SDK 无降级查询操作——如实呈现） */
export function DegradationPage() {
  return (
    <PlatformApiPage
      title="降级状态"
      desc="降级阶梯与软依赖健康（有界丢弃 + 墓碑 + 补传）"
      fetcher={fetchDegradation}
      capabilities={
        <ul className="list-disc space-y-1 pl-5 text-app-muted">
          <li>降级阶梯视图（强制力只来自域外：软依赖绝不阻断执行）</li>
          <li>平台 SDK 34 操作不含降级状态查询——缺能力 = 如实等待平台需求流程扩 API</li>
        </ul>
      }
    />
  );
}

/** 域池页（MVP-2）：隔离域三态 + 租约 + 摘除（listWorkspaces 映射；fail-closed 如实呈现） */
export function DomainPoolPage() {
  return (
    <PlatformApiPage
      title="域池"
      desc="隔离域三态（热/温/零）、租约、漂移与摘除"
      fetcher={fetchDomainPool}
      capabilities={
        <ul className="list-disc space-y-1 pl-5 text-app-muted">
          <li>域列表（热/温/零三态过滤）+ 单域详情（租约、fencing epoch、工具清单哈希比对）</li>
          <li>漂移事件区分授权/未授权；摘域键入确认（平台管理面写 API 开放后接入）</li>
        </ul>
      }
    />
  );
}
