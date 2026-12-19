# O Terraform NÃO cria os valores dos parâmetros, para que não fiquem no estado.
# O Igor cria no console, como SecureString (tier Standard, chave aws/ssm):
#   /zerocast/api/DATABASE_URL
#   /zerocast/api/RESEND_API_KEY
#   /zerocast/api/ORIGIN_SECRET
# A Lambda lê todos na partida a frio (GetParametersByPath em SSM_PREFIX).
#
# Worker e guard (fase 3) leem o mesmo caminho, /zerocast/worker/:
#   /zerocast/worker/DATABASE_URL                (worker e guard)
#   /zerocast/worker/R2_ACCESS_KEY_ID            (worker; token do R2 só no bucket zerocast-media)
#   /zerocast/worker/R2_SECRET_ACCESS_KEY        (worker)
#   /zerocast/worker/CLOUDFLARE_ANALYTICS_TOKEN  (guard; Account Analytics: Read)
# R2_ACCOUNT_ID, R2_BUCKET e CLOUDFLARE_ACCOUNT_ID não são segredos: vêm do ambiente da
# Lambda (worker.tf e guard.tf). Um parâmetro com o mesmo nome no SSM sobrepõe o ambiente.
locals {
  ssm_prefix   = "/zerocast/api/"
  ssm_path_arn = "arn:aws:ssm:${local.aws_region}:${data.aws_caller_identity.current.account_id}:parameter${trimsuffix(local.ssm_prefix, "/")}"

  worker_ssm_prefix   = "/zerocast/worker/"
  worker_ssm_path_arn = "arn:aws:ssm:${local.aws_region}:${data.aws_caller_identity.current.account_id}:parameter${trimsuffix(local.worker_ssm_prefix, "/")}"
}

data "aws_iam_policy_document" "api_ssm" {
  statement {
    sid     = "ReadApiParameters"
    actions = ["ssm:GetParametersByPath"]
    # O caminho em si (é o recurso avaliado no GetParametersByPath) e os parâmetros abaixo dele.
    resources = [local.ssm_path_arn, "${local.ssm_path_arn}/*"]
  }

  statement {
    sid       = "DecryptViaSsm"
    actions   = ["kms:Decrypt"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${local.aws_region}.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "api_ssm" {
  name   = "ssm-read"
  role   = aws_iam_role.api.id
  policy = data.aws_iam_policy_document.api_ssm.json
}

# Usada pelo worker e pela guard (worker.tf e guard.tf).
data "aws_iam_policy_document" "worker_ssm" {
  statement {
    sid       = "ReadWorkerParameters"
    actions   = ["ssm:GetParametersByPath", "ssm:GetParameter"]
    resources = [local.worker_ssm_path_arn, "${local.worker_ssm_path_arn}/*"]
  }

  # SecureString com a chave gerenciada aws/ssm, só por intermédio do SSM.
  statement {
    sid       = "DecryptViaSsm"
    actions   = ["kms:Decrypt"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${local.aws_region}.amazonaws.com"]
    }
  }
}
