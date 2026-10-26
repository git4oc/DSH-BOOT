import { useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { addKernelPlugin, fetchKernelPlugins, removeKernelPlugin, type KernelPlugin } from '../api/kernel-plugins';
import { MOCK_KERNEL_PLUGINS } from '../api/mock';
import { useApi } from '../hooks/useApi';
import { Badge } from '../ui/Badge';
import { DataSourceBadge, EmptyState, PageHeader } from '../ui/PageHeader';

interface OperationFeedback {
  ok: boolean;
  code?: string;
  message: string;
  detail?: string;
}

/** CLI 错误如实透出（登录页同款红色告警块模式）：503 CLI 不可用 / 4xx 白名单拒绝 / pnpm 失败，不伪造成功 */
function describeError(e: unknown): OperationFeedback {
  if (e instanceof ApiError) {
    if (e.code === 'CLI_UNAVAILABLE' || e.status === 503) {
      return { ok: false, code: e.code, message: 'dsh CLI 不可用——确认后台 CLI 环境后重试（不伪造成功）', detail: e.message };
    }
    if (e.code === 'BFF_UNREACHABLE') {
      return { ok: false, code: e.code, message: 'ops-bff 未运行——操作未执行，本页不伪造成功', detail: e.message };
    }
    if (e.status >= 400 && e.status < 500) {
      return { ok: false, code: e.code, message: '请求被拒绝——包名未通过白名单校验或参数无效，核对后重试（fail-closed）', detail: e.message };
    }
    return { ok: false, code: e.code, message: e.message };
  }
  return { ok: false, code: 'UNKNOWN', message: '操作失败——未知错误，请重试' };
}

/** 内核插件管理页：dsh 官方 CLI 封装管理 profile pluginSet（平台管理域，零业务语义） */
export function PluginsPage() {
  const { state, retry } = useApi(() => fetchKernelPlugins(), MOCK_KERNEL_PLUGINS);
  const [packageName, setPackageName] = useState('');
  const [profile, setProfile] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<OperationFeedback | null>(null);

  if (state.kind === 'loading') {
    return (
      <div className="space-y-4">
        <PageHeader title="内核插件" />
        <div className="h-40 animate-pulse rounded-lg bg-app-surface-2" />
      </div>
    );
  }

  const live = state.kind === 'live';

  const submitAdd = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const r = await addKernelPlugin(packageName.trim(), profile);
      if (r.ok) {
        setFeedback({ ok: true, message: `已添加 ${packageName.trim()}（CLI exit ${r.exitCode ?? 0}）`, detail: r.stdout });
      } else {
        setFeedback({ ok: false, code: 'CLI_FAILED', message: `CLI 执行失败（exit ${r.exitCode ?? '?'}）`, detail: r.stderr ?? r.stdout });
      }
      retry();
    } catch (err) {
      setFeedback(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const submitRemove = async (plugin: KernelPlugin) => {
    setBusy(true);
    setFeedback(null);
    try {
      const r = await removeKernelPlugin(plugin.name, plugin.profile);
      if (r.ok) {
        setFeedback({ ok: true, message: `已移除 ${plugin.name}（CLI exit ${r.exitCode ?? 0}）`, detail: r.stdout });
      } else {
        setFeedback({ ok: false, code: 'CLI_FAILED', message: `CLI 执行失败（exit ${r.exitCode ?? '?'}）`, detail: r.stderr ?? r.stdout });
      }
      setConfirming(null);
      setConfirmText('');
      retry();
    } catch (err) {
      setFeedback(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const plugins = state.data.plugins;

  return (
    <div className="space-y-4">
      <PageHeader
        title="内核插件"
        desc="dsh 官方 CLI 封装管理 profile pluginSet（平台管理域）"
        actions={<DataSourceBadge kind={live ? 'live' : 'mock'} detail={state.kind === 'mock' ? state.detail : undefined} onRetry={retry} />}
      />

      {state.data.note && (
        <p className="rounded border border-app-border bg-app-surface px-2 py-1.5 text-app-muted">{state.data.note}</p>
      )}

      {/* 操作结果如实呈现：CLI 退出码 + stderr 透出，不伪造成功 */}
      {feedback && (
        <div
          className={`rounded border px-3 py-2 ${
            feedback.ok
              ? 'border-success-border bg-success-bg text-success-fg'
              : 'border-danger-border bg-danger-bg text-danger-fg'
          }`}
          role="alert"
        >
          <Badge tone={feedback.ok ? 'success' : 'danger'} dot>
            {feedback.ok ? 'CLI_OK' : feedback.code ?? 'OPERATION_FAILED'}
          </Badge>
          <p className="mt-1">{feedback.message}</p>
          {feedback.detail && <p className="mt-1 break-all font-mono text-xs opacity-80">{feedback.detail}</p>}
        </div>
      )}

      {/* 内核插件清单（插件名/版本/来源 + 刷新） */}
      <section className="rounded-lg border border-app-border bg-app-surface">
        <header className="flex items-center justify-between border-b border-app-border px-3 py-2">
          <h2 className="text-sm font-semibold">
            插件清单（profile pluginSet）
            <Badge tone="neutral">{plugins.length} 个</Badge>
          </h2>
          <button
            type="button"
            onClick={() => retry()}
            className="rounded border border-app-border px-2 py-1 text-xs text-app-muted hover:bg-app-hover"
          >
            刷新
          </button>
        </header>
        {plugins.length === 0 ? (
          <div className="p-3">
            <EmptyState>暂无已安装内核插件——CLI 清单为空或未接入</EmptyState>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left">
              <thead>
                <tr className="border-b border-app-border text-xs text-app-muted">
                  <th className="px-3 py-2 font-medium">插件名</th>
                  <th className="px-3 py-2 font-medium">版本</th>
                  <th className="px-3 py-2 font-medium">来源</th>
                  <th className="px-3 py-2 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {plugins.map((p) => (
                  <tr key={p.name} className="border-b border-app-border">
                    <td className="px-3 py-2 font-mono text-xs">{p.name}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{p.version}</td>
                    <td className="px-3 py-2 font-mono text-xs text-app-muted">
                      {p.source}
                      {p.profile ? ` · ${p.profile}` : ''}
                    </td>
                    <td className="px-3 py-2">
                      {confirming === p.name ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={confirmText}
                            onChange={(e) => setConfirmText(e.target.value)}
                            placeholder={`键入 ${p.name} 以确认移除`}
                            className="w-56 rounded border border-app-border bg-app-surface px-2 py-1 text-xs text-app-text"
                          />
                          <button
                            type="button"
                            disabled={busy || confirmText !== p.name}
                            onClick={() => submitRemove(p)}
                            className="rounded bg-danger px-2 py-1 text-xs text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            确认移除
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirming(null);
                              setConfirmText('');
                            }}
                            className="rounded border border-app-border px-2 py-1 text-xs text-app-muted hover:bg-app-hover"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirming(p.name);
                            setConfirmText('');
                          }}
                          className="rounded border border-app-border px-2 py-1 text-xs text-app-muted hover:bg-app-hover hover:text-app-text"
                          title="移除需键入插件名确认（fail-closed）"
                        >
                          移除
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 添加插件表单（包名 + 可选 profile） */}
      <section className="rounded-lg border border-app-border bg-app-surface p-4">
        <h2 className="text-sm font-semibold">添加插件</h2>
        <p className="mt-0.5 text-app-muted">经 dsh 官方 CLI 封装写入 profile pluginSet；操作留痕进平台审计（policy-change）。</p>
        <form onSubmit={submitAdd} className="mt-3 flex flex-wrap items-end gap-3">
          <label className="block text-xs text-app-muted">
            包名
            <input
              type="text"
              value={packageName}
              onChange={(e) => setPackageName(e.target.value)}
              required
              placeholder="如 dsh-plugin-observability"
              className="mt-1 w-64 rounded border border-app-border bg-app-surface px-2 py-1.5 font-mono text-app-text"
            />
          </label>
          <label className="block text-xs text-app-muted">
            可选 profile
            <input
              type="text"
              value={profile}
              onChange={(e) => setProfile(e.target.value)}
              placeholder="如 default"
              className="mt-1 w-40 rounded border border-app-border bg-app-surface px-2 py-1.5 font-mono text-app-text"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !packageName.trim()}
            className="rounded bg-app-accent px-3 py-1.5 font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? '执行中…' : '添加插件'}
          </button>
        </form>
        {!live && (
          <p className="mt-2 text-warning-fg">占位数据——添加/移除需连接 ops-bff 与后台 CLI（本页不伪造操作结果）。</p>
        )}
      </section>
    </div>
  );
}
