import { useCallback, useEffect, useRef, useState } from 'react';

export type ApiState<T> =
  | { kind: 'loading' }
  | { kind: 'live'; data: T }
  | { kind: 'mock'; data: T; detail?: string }; // ops-bff 不可达时的占位数据（UI 如实标注，非实时）

/**
 * 数据获取 hook：成功 → live；失败 → 回退占位数据并标注 mock（不伪造实时数据）。
 * 每页空态/加载态/错误态三态齐备（02 §5.5）。
 */
export function useApi<T>(fetcher: () => Promise<T>, mock: T): { state: ApiState<T>; retry: () => void } {
  const [state, setState] = useState<ApiState<T>>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const mockRef = useRef(mock);
  mockRef.current = mock;

  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    fetcherRef
      .current()
      .then((data) => {
        if (alive) setState({ kind: 'live', data });
      })
      .catch((e: unknown) => {
        // 失败回退：占位数据并以「占位数据」徽标如实标注，绝不冒充实时报；错误详情供 UI 呈现
        if (alive) setState({ kind: 'mock', data: mockRef.current, detail: e instanceof Error ? e.message : undefined });
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  const retry = useCallback(() => setTick((t) => t + 1), []);
  return { state, retry };
}
