Coder 机房 DERP 中继

复用 derp-beast04/01-relay.yaml 的 Coder 原生 DERP-only Workspace Proxy、容器安全配置及 Gateway 升级策略。生产主控通过 Workspace Proxy 注册自动发布区域，保留 ali-prod 内置区域 999。

机房入口
| 机房 | Pod 节点 | 公网域名及端口 | 工作区 DNS 应返回的内网 IP |
| beast01 | b300-cpu-219 | derp.beast01.magikcloud.cn:30000 | 172.16.2.219 |
| beast03 | beast03-cpu-3 | derp.beast03.magikcloud.cn:30000 | 192.168.200.3 |
| mars2 | gpu-master-137 | derp.mars2.magikcloud.cn:30000 | 10.55.17.137 |
| yunqiao | yunqiao-cpu-22 | derp.yunqiao.magikcloud.cn:443 | 10.251.106.156 |

部署对象位于计算集群的 coder-networking 命名空间，HTTPRoute 指向 envoy-gateway-system/magik-gw 的 HTTPS listener。beast01、beast03、mars2 公网使用既有 DNAT 和 HTTPS NodePort 30000。云桥使用现有公网 HTTPS 443，集群内通过 Gateway Service ClusterIP 进入同一 TLS listener。

部署和验证
1. 参照 derp-beast04/README.txt，在生产 Coder 为目标机房单独创建 Workspace Proxy。只将其注册令牌保存到该机房的 coder-networking/derp-<机房>-proxy Secret，键为 token。
2. 在本目录运行 python3 render.py <机房>。先对清单执行 kubectl apply --dry-run=server，再部署。确认 Gateway 路由 Accepted、ResolvedRefs 以及 Deployment Ready。
3. 在 kube-system/coredns 的根区域增加对应单域名 hosts 记录。beast01、beast03、mars2 使用与 beast04 相同的独立 hosts 块。云桥在已有 hosts 块内加一行，CoreDNS 根区域只允许一个 hosts 插件。CoreDNS 使用 reload 自动加载。
4. 在 coder-workspaces/coder-workspace-proxy ConfigMap 的 NO_PROXY 和 no_proxy 中追加机房 DERP 域名。旧容器会在重建后重新读取这两个环境变量，CoreDNS 覆盖对当前使用集群 DNS 的 Pod 即可生效。
5. 从办公室执行 coder netcheck，确认区域 healthy 和 can_exchange_messages 为 true。从工作区 Pod 确认域名解析到表中的内网 IP，再从办公室运行 coder ping --num 10 <工作区>，看每条 pong 的实际区域。客户端会按连接选择中继，也可能建立直连。

下线时从控制面移除对应 Workspace Proxy，确认 DERP map 已移除该区域，再清理该集群的专用部署、路由、升级策略及注册 Secret。分别从 CoreDNS 和工作区代理 ConfigMap 移除该域名的追加项。
