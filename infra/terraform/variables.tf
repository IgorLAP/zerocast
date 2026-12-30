variable "aws_profile" {
  description = "Perfil local da AWS (ex.: SSO) usado no plan/apply. null usa a cadeia padrão de credenciais (ex.: OIDC no CI)."
  type        = string
  default     = null
}

variable "cloudflare_zone_id" {
  description = "Zone ID de zerocast.dev no Cloudflare (Overview do domínio, coluna da direita). Por variável para que o token precise só de Zone:DNS:Edit."
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.cloudflare_zone_id))
    error_message = "cloudflare_zone_id deve ter 32 caracteres hexadecimais."
  }
}

variable "vercel_team" {
  description = "ID do time da Vercel (Hobby) dono dos projetos: painel da Vercel > Settings > Team Basics > Team ID."
  type        = string

  validation {
    condition     = can(regex("^team_[A-Za-z0-9]+$", var.vercel_team))
    error_message = "vercel_team deve ser o Team ID da Vercel (começa com team_)."
  }
}

variable "origin_secret" {
  description = "Mesmo valor do parâmetro SSM /zerocast/api/ORIGIN_SECRET; o CloudFront o envia no cabeçalho x-origin-secret."
  type        = string
  sensitive   = true

  validation {
    condition     = can(regex("^[0-9a-f]{64}$", var.origin_secret))
    error_message = "origin_secret deve ter 64 caracteres hexadecimais minúsculos (gere com: openssl rand -hex 32)."
  }
}

variable "resend_dns_records" {
  description = "Registros DNS pedidos pelo Resend para verificar zerocast.dev, copiados do painel. name relativo à zona (ex.: send, resend._domainkey) ou completo."
  type = list(object({
    type     = string
    name     = string
    content  = string
    priority = optional(number)
  }))
  default = []

  validation {
    condition     = alltrue([for r in var.resend_dns_records : contains(["MX", "TXT", "CNAME"], r.type)])
    error_message = "resend_dns_records aceita só os tipos MX, TXT e CNAME."
  }

  validation {
    condition     = alltrue([for r in var.resend_dns_records : r.type != "MX" || r.priority != null])
    error_message = "Registros MX precisam de priority."
  }
}

variable "lambda_zip_path" {
  description = "Pacote da API usado só na criação da Lambda (pnpm nx build api); depois o CI publica o código."
  type        = string
  default     = "../../apps/api/dist/lambda/api.zip"
}

variable "cloudflare_account_id" {
  description = "Account ID da Cloudflare (painel > R2 > Overview, ou a URL do painel). Usado no lifecycle do bucket de mídia, no R2_ACCOUNT_ID do worker e no CLOUDFLARE_ACCOUNT_ID da guard."
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.cloudflare_account_id))
    error_message = "cloudflare_account_id deve ter 32 caracteres hexadecimais."
  }
}

variable "worker_reserved_concurrency" {
  description = "Concorrência reservada do worker (conversões simultâneas). O Terraform só a define na criação: a trava de custo a altera em tempo de execução."
  type        = number
  default     = 8

  validation {
    condition     = var.worker_reserved_concurrency >= 1
    error_message = "worker_reserved_concurrency deve ser pelo menos 1."
  }
}

variable "worker_zip_path" {
  description = "Pacote do worker usado só na criação da Lambda (pnpm nx build worker); depois o CI publica o código."
  type        = string
  default     = "../../apps/worker/dist/lambda/worker.zip"
}

variable "guard_zip_path" {
  description = "Pacote da guard usado só na criação da Lambda (pnpm nx build worker); depois o CI publica o código."
  type        = string
  default     = "../../apps/worker/dist/lambda/guard.zip"
}

variable "ffmpeg_layer_zip_path" {
  description = "Zip da layer do FFmpeg (arm64) com bin/ffmpeg e bin/ffprobe na raiz. Precisa existir em todo plan/apply: um zip diferente publica uma versão nova da layer."
  type        = string
}
