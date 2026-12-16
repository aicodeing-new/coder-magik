# Kubernetes GPU 工作空间

每次申请创建一个单机工作区，拥有独立的 Agent 和 HOME PVC。创建时选择集群，停止后保留 HOME 数据。

GPU 数量只能选择 0 卡或 8 卡，默认 8 卡。选择 0 卡时不申请 GPU。工作区使用宿主网络。beast01、beast03、beast04 和 yunqiao 使用 NVIDIA，mars2 使用 MetaX。NVIDIA 工作区挂载 `/data-store`。

GPU 模板的 `/dev/shm` 使用内存型 `emptyDir`，上限为 100 GiB。选择 8 卡时，`coder` 会话和从会话启动的进程继承 `CAP_IPC_LOCK`，锁页内存的软、硬上限均为 `unlimited`。

在 beast04 申请整机 8 张独占 GPU 时，若运行时未提供 IMEX 目录，启动脚本会使用节点驱动注册的设备号，在容器的 `/dev/nvidia-caps-imex-channels/channel0` 创建设备并授权给 `coder`。已有工作区更新模板并重建后生效。

beast04 使用机房代理 `172.31.119.3:10809` 出网。工作区通过内网连接机房中继 `derp.beast04.magikcloud.cn:30000`。

所有集群的每台机器均将宿主机 /data/models 只读挂载到容器内的 /data/models。宿主机目录必须存在，目录内容不会随 HOME PVC 迁移，也不会自动同步其他节点。读取文件仍受宿主机目录权限约束。

同集群的其他工作区可以通过 `<空间名>--<用户名>.coder-workspaces.svc` 访问运行中的工作区。名称以数字开头时带 `n--` 前缀，超过 63 个字符时会缩短并加上哈希。`WORKSPACE_SERVICE_HOST` 和 `WORKSPACE_PEERS` 均为本工作区的 DNS 地址。地址解析到宿主机 IP，同节点上的应用需使用不同的监听端口。应用需监听可达接口并处理鉴权。

可自定义开发镜像，镜像拉取策略为 IfNotPresent：节点已有镜像时直接使用，缺失时才拉取。启动脚本会初始化 coder 用户和免密 sudo，继承集群代理。请把个人文件保存在 /home/coder。

Ubuntu amd64/i386 镜像启动时默认使用中科大 APT 镜像，可通过 CODER_APT_MIRROR 指定其他 Ubuntu 镜像地址（例如 https://mirrors.tuna.tsinghua.edu.cn/ubuntu）。同时支持 sources.list 和 DEB822 .sources，保留原配置备份。基础工具安装仅查询 Ubuntu 源，原有 NVIDIA、PPA 等第三方源保留。其他发行版沿用镜像原配置。

每台机器还将宿主机 /data2/models 只读挂载到容器 /data2/models，hostPath 类型为 DirectoryOrCreate。目录缺失时由 kubelet 在工作区所在节点创建空目录；现有目录及内容沿用。目录创建不会自动挂载磁盘或同步模型。

HOME PVC 保留 fsGroup 1000，并使用 OnRootMismatch：卷根目录的组和权限符合要求时，kubelet 跳过递归权限调整；不匹配时仍执行修正。此策略不跳过启动脚本对历史 root 文件的迁移。
