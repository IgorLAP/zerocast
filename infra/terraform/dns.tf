locals {
  # Nomes do Resend podem vir relativos (send, resend._domainkey), "@" ou completos.
  # A chave "tipo:nome" supõe no máximo um registro por tipo e nome (o caso do Resend:
  # TXT resend._domainkey, CNAME rsend, CNAME send, TXT _dmarc); uma chave repetida faz o plan falhar.
  resend_records = {
    for r in var.resend_dns_records :
    "${lower(r.type)}:${r.name}" => merge(r, {
      fqdn = (
        r.name == "@" ? local.domain :
        r.name == local.domain || endswith(r.name, ".${local.domain}") ? r.name :
        "${r.name}.${local.domain}"
      )
    })
  }
}

# api.zerocast.dev -> CloudFront, em modo DNS only (o TLS é do certificado ACM).
resource "cloudflare_dns_record" "api" {
  zone_id = var.cloudflare_zone_id
  type    = "CNAME"
  name    = local.api_domain
  content = aws_cloudfront_distribution.api.domain_name
  ttl     = 1
  proxied = false
  comment = "API (CloudFront) - Terraform"
}

resource "cloudflare_dns_record" "resend" {
  for_each = local.resend_records

  zone_id  = var.cloudflare_zone_id
  type     = each.value.type
  name     = each.value.fqdn
  content  = each.value.content
  priority = each.value.priority
  ttl      = 1
  proxied  = false
  comment  = "Resend (e-mail) - Terraform"
}
