# Regras de ciclo de vida do bucket de mídia (criado à mão na fase 1). O recurso só precisa do
# nome do bucket e da conta, então o Terraform gerencia o lifecycle sem importar o bucket.
# Atenção: ele substitui TODAS as regras do bucket. A regra padrão do R2 (abortar uploads
# multipart incompletos após 7 dias) é repetida aqui para não se perder.
# O token do provider (CLOUDFLARE_API_TOKEN) precisa de Account → Workers R2 Storage → Edit,
# além do Zone:DNS:Edit que já tinha.
resource "cloudflare_r2_bucket_lifecycle" "media" {
  account_id  = var.cloudflare_account_id
  bucket_name = local.media_bucket

  rules = [
    {
      # Segmentos convertidos pelos runs da demonstração do pipeline.
      id         = "expira-demo-runs"
      enabled    = true
      conditions = { prefix = "demo/runs/" }
      delete_objects_transition = {
        condition = { type = "Age", max_age = 86400 }
      }
    },
    {
      # Masters dos runs (m/demo-{runId}/master.m3u8).
      id         = "expira-masters-demo"
      enabled    = true
      conditions = { prefix = "m/demo-" }
      delete_objects_transition = {
        condition = { type = "Age", max_age = 86400 }
      }
    },
    {
      id         = "Default Multipart Abort Rule"
      enabled    = true
      conditions = { prefix = "" }
      abort_multipart_uploads_transition = {
        condition = { type = "Age", max_age = 604800 }
      }
    },
  ]
}
