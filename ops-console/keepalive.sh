#!/bin/bash
# ops-console 预览栈保活 v2（2026-10-26）
# console(3092) + ops-bff(7306) 已迁入 ops-console-stack 常驻容器（restart: always，
# 由 Docker 管理，会话回收/容器重启均自愈），本脚本只维护平台拓扑 7305
# （拓扑是 dev 编排，掉线时 /api/overview 平台指标如实标注 unavailable，其余页面不受影响）
while true; do
  node -e "fetch('http://127.0.0.1:7305/healthz',{signal:AbortSignal.timeout(2000)}).then(r=>{process.exit(r.status===200?0:1)}).catch(()=>process.exit(1))" 2>/dev/null || (
    cd /workspace/dsh-boot/dsh-boot && DSH_GATEWAY_PORT=7305 DSH_GATEWAY_HOST=0.0.0.0 setsid nohup pnpm dev:up > /tmp/topology.log 2>&1 < /dev/null &
  )
  sleep 60
done
