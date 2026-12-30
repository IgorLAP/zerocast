locals {
  aws_region = "sa-east-1"
  domain     = "zerocast.dev"
  api_domain = "api.${local.domain}"

  tags = {
    project    = "zerocast"
    managed_by = "terraform"
  }
}

# Região principal: Lambda, IAM e SSM.
# `profile` é passado explicitamente para que as credenciais da AWS venham do perfil local
# (SSO), e não de AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY, que na sessão do terminal
# guardam as credenciais do R2 usadas pelo backend. Veja docs/infra/fase-2.md.
provider "aws" {
  region  = local.aws_region
  profile = var.aws_profile

  default_tags {
    tags = local.tags
  }
}

# O certificado usado pelo CloudFront precisa estar em us-east-1.
provider "aws" {
  alias   = "us_east_1"
  region  = "us-east-1"
  profile = var.aws_profile

  default_tags {
    tags = local.tags
  }
}

# Token lido de CLOUDFLARE_API_TOKEN (permissão Zone:DNS:Edit só em zerocast.dev).
provider "cloudflare" {}

# Token lido de VERCEL_API_TOKEN (criado com escopo do time Hobby, carregado só na sessão do apply).
# Fica fora do SSM e do CI: o CI só roda validate, que não autentica (ADR 0018).
# O time é obrigatório: a conta Hobby é um time, e sem teamId a API responde forbidden ao token
# com escopo de time. O provider não lê o time de variável de ambiente.
provider "vercel" {
  team = var.vercel_team
}

data "aws_caller_identity" "current" {}
