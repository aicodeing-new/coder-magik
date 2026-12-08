# Kubernetes GPU 工作空间

网页创建时选择 1 至 4 台机器。选择多台会创建独立工作空间，例如 aitest-1 和 aitest-2，可分别停止、启动和删除。每台调度到同一集群的不同节点，拥有独立 Agent 和 HOME PVC。机器数量和集群在创建后固定。停止后保留磁盘。

每台申请 0 至 8 张 GPU。beast01、beast03、beast04、yunqiao 使用 NVIDIA，mars2 使用 MetaX。单机使用宿主网络，多机使用 Pod 网络。原有 NVIDIA 单机仍挂载 /data-store。

beast04 使用机房代理 `172.31.119.3:10809` 出网。工作区通过内网连接机房中继 `derp.beast04.magikcloud.cn:30000`。

所有集群的每台机器均将宿主机 /data/models 只读挂载到容器内的 /data/models。宿主机目录必须存在，目录内容不会随 HOME PVC 迁移，也不会自动同步其他节点。读取文件仍受宿主机目录权限约束。

同一集群中的其他空间可以用 Kubernetes DNS 访问运行中的节点。主机名为 <空间名>--<用户名>.coder-workspaces.svc，批量成员各自使用工作空间名。单工作空间内的附加节点在 Service 名末尾加 --n1、--n2、--n3。数字开头的名称加 n-- 以满足 Service 命名规则，超过 63 个字符时缩短并加哈希。运行 `echo "$WORKSPACE_SERVICE_HOST"` 查看本机地址，`printf '%s\n' $WORKSPACE_PEERS` 列出全部节点。应用需监听可达接口，自行处理鉴权。GPU 单机使用宿主机 IP，同节点服务需使用不同端口。

可自定义开发镜像，镜像拉取策略为 IfNotPresent：节点已有镜像时直接使用，缺失时才拉取。启动脚本会初始化 coder 用户和免密 sudo，继承集群代理。请把个人文件保存在 /home/coder。

Ubuntu amd64/i386 镜像启动时默认使用中科大 APT 镜像，可通过 CODER_APT_MIRROR 指定其他 Ubuntu 镜像地址（例如 https://mirrors.tuna.tsinghua.edu.cn/ubuntu）。同时支持 sources.list 和 DEB822 .sources，保留原配置备份。基础工具安装仅查询 Ubuntu 源，原有 NVIDIA、PPA 等第三方源保留。其他发行版沿用镜像原配置。

每台机器还将宿主机 /data2/models 只读挂载到容器 /data2/models，hostPath 类型为 DirectoryOrCreate。目录缺失时由 kubelet 在工作区所在节点创建空目录；现有目录及内容沿用。目录创建不会自动挂载磁盘或同步模型。

HOME PVC 保留 fsGroup 1000，并使用 OnRootMismatch：卷根目录的组和权限符合要求时，kubelet 跳过递归权限调整；不匹配时仍执行修正。此策略不跳过启动脚本对历史 root 文件的迁移。
