locals {
  # https://<id>.lambda-url.sa-east-1.on.aws/ -> <id>.lambda-url.sa-east-1.on.aws
  function_url_host = trimsuffix(trimprefix(aws_lambda_function_url.api.function_url, "https://"), "/")
  origin_id         = "lambda-function-url"
}

data "aws_cloudfront_cache_policy" "caching_disabled" {
  name = "Managed-CachingDisabled"
}

# Política gerenciada (o plano CloudFront Free não aceita política de origem customizada).
# Repassa todos os cabeçalhos do visitante exceto Host (a Function URL exige o próprio
# domínio), todos os cookies e query strings, e os cabeçalhos de localização do visitante,
# entre eles CloudFront-Viewer-Address, de onde a API tira o IP do cliente.
data "aws_cloudfront_origin_request_policy" "all_viewer_except_host" {
  name = "Managed-AllViewerExceptHostHeader"
}

resource "aws_cloudfront_distribution" "api" {
  enabled         = true
  comment         = "zerocast API (${local.api_domain})"
  aliases         = [local.api_domain]
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_All"

  origin {
    origin_id   = local.origin_id
    domain_name = local.function_url_host

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }

    custom_header {
      name  = "x-origin-secret"
      value = var.origin_secret
    }
  }

  default_cache_behavior {
    target_origin_id         = local.origin_id
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    compress                 = true
    cache_policy_id          = data.aws_cloudfront_cache_policy.caching_disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer_except_host.id
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.api.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }

  lifecycle {
    # O plano CloudFront Free (assinado no console, passo 6 do guia) associa uma web ACL própria.
    ignore_changes = [web_acl_id]
  }
}
