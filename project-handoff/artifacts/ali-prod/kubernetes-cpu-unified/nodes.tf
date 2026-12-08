locals {
  workspace_name = lower(data.coder_workspace.me.name)
  owner_name     = lower(data.coder_workspace_owner.me.name)

  # Service names on clusters using RFC 1035 validation must start with a letter.
  service_label = "${can(regex("^[0-9]", local.workspace_name)) ? "n--" : ""}${local.workspace_name}--${local.owner_name}"
  service_name  = length(local.service_label) <= 63 ? local.service_label : "${substr(local.service_label, 0, 46)}-${substr(sha256(local.service_label), 0, 16)}"
  service_host  = "${local.service_name}.coder-workspaces.svc"
}

resource "kubernetes_service_v1" "main_dns" {
  count = data.coder_workspace.me.start_count
  metadata {
    name      = local.service_name
    namespace = "coder-workspaces"
  }
  spec {
    cluster_ip = "None"
    selector   = { "app.kubernetes.io/instance" = "coder-workspace-${data.coder_workspace.me.id}" }
  }
}
