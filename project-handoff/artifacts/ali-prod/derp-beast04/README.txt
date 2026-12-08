beast04 机房 DERP 中继

beast04 使用 Coder 原生 DERP-only Workspace Proxy 向 ali-prod 主控注册区域。主控为该区域分配编号并向客户端发布中继地址。升级时镜像版本应与主控一致。

访问路径
- 办公室连接 derp.beast04.magikcloud.cn:30000。公网 111.228.81.109:30000 经 DNAT 到 beast04-cpu-3 的 172.31.119.3:30000。
- beast04 工作区使用相同的域名和端口，机房内将域名解析至 172.31.119.3，并把该域名加入 NO_PROXY 和 no_proxy 以使用内网 NodePort。
- magik-gw 终止 TLS。专用 HTTPRoute 和 BackendTrafficPolicy 将 DERP 和 WebSocket 升级连接转到 coder-networking/derp-beast04。
- 机房中继通过 HTTPS 连接 https://coder.magikcloud.cn。工作区普通出网仍可使用其 HTTP/SOCKS5 代理。

部署
- Kubernetes 对象使用 beast04，命名空间为 coder-networking。
- 在主控创建名称为 beast04 的 Workspace Proxy，将它的注册令牌保存到 beast04 的 Secret derp-beast04-proxy，键为 token。这个 Secret 供中继向主控注册。
- 在 beast04 应用 01-relay.yaml，等待 Deployment 就绪。Pod 位于 beast04-cpu-3，使用普通 Pod 网络。
- 通过办公网访问 https://derp.beast04.magikcloud.cn:30000/healthz-report 和 /derp/latency-check 检查入口。检查 Coder 的 Workspace Proxies 列表，再从客户端执行 coder ping -n 20 <已运行的工作区> 验证实际路径。
- 该中继沿用 Coder 原生 DERP 协议的接入方式。工作区权限由 Coder 控制，独立的中继注册令牌不会对公网 DERP 客户端做登录认证。

下线
- 删除对应 Workspace Proxy 注册记录，核对主控发送的 DERP map 已移除 beast04。
- 在 beast04 删除 01-relay.yaml 里的对象；退役完成后删除专用 Secret。
