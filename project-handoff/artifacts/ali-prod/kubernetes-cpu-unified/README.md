# Kubernetes CPU 工作空间

每次申请创建一个单机工作区，拥有独立的 Agent 和 HOME PVC。创建时选择集群，停止后保留 HOME 数据。

工作区内存请求并限制 128 GiB，使用 Pod 网络、非特权容器和独立 HOME，无宿主机目录挂载。支持 beast01、yunqiao、beast03、beast04。

beast04 使用机房代理 `172.31.119.3:10809` 出网。工作区通过内网连接机房中继 `derp.beast04.magikcloud.cn:30000`。beast04 的镜像拉取策略为 `IfNotPresent`。Ubuntu amd64/i386 工作区默认从中科大镜像安装启动依赖，同时保留 APT 仓库签名校验。

同集群的其他工作区可以通过 `<空间名>--<用户名>.coder-workspaces.svc` 访问运行中的工作区。名称以数字开头时带 `n--` 前缀，超过 63 个字符时会缩短并加上哈希。`WORKSPACE_SERVICE_HOST` 和 `WORKSPACE_PEERS` 均为本工作区的 DNS 地址。应用需监听可达接口并处理鉴权。

可自定义开发镜像；启动脚本会初始化 coder 用户和免密 sudo，继承集群代理。请把个人文件保存在 /home/coder。
