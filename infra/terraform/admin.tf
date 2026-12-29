locals {
  admin_domain = "admin.${local.domain}"
}

# Painel admin (Angular, SPA estática) na Vercel Hobby. Projeto, domínio e DNS ficam no mesmo
# Terraform para nascerem e morrerem juntos: o CNAME nunca sobra apontando para um projeto
# apagado (subdomain takeover, spec da fase 4, §6 item 4). O site (zerocast-web) continua fora
# do Terraform (ADR 0004).
resource "vercel_project" "admin" {
  name = "zerocast-admin"

  git_repository = {
    type              = "github"
    repo              = "IgorLAP/zerocast"
    production_branch = "main"
  }

  # Sem framework: o build gera arquivos estáticos e nada roda como função (custo zero).
  # Build e saída repetem apps/admin/vercel.json, que também traz rewrites e cabeçalhos (CSP).
  root_directory   = "apps/admin"
  build_command    = "pnpm nx build admin"
  output_directory = "dist/browser"
}

resource "vercel_project_domain" "admin" {
  project_id = vercel_project.admin.id
  domain     = local.admin_domain
}

# Alvo do CNAME recomendado pela Vercel para este projeto (cada projeto tem o seu, no formato
# <hash>.vercel-dns-0xx.com). Lido depois de o domínio entrar no projeto.
data "vercel_domain_config" "admin" {
  domain             = vercel_project_domain.admin.domain
  project_id_or_name = vercel_project_domain.admin.project_id
}

# admin.zerocast.dev -> Vercel, em modo DNS only (a Vercel emite o certificado e exige o proxy
# do Cloudflare desligado, como no site).
resource "cloudflare_dns_record" "admin" {
  zone_id = var.cloudflare_zone_id
  type    = "CNAME"
  name    = local.admin_domain
  content = trimsuffix(data.vercel_domain_config.admin.recommended_cname, ".")
  ttl     = 1
  proxied = false
  comment = "Admin (Vercel) - Terraform"
}
