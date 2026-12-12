# O Terraform NÃO cria os valores dos parâmetros, para que não fiquem no estado.
# O Igor cria no console, como SecureString (tier Standard, chave aws/ssm):
#   /zerocast/api/DATABASE_URL
#   /zerocast/api/RESEND_API_KEY
#   /zerocast/api/ORIGIN_SECRET
# A Lambda lê todos na partida a frio (GetParametersByPath em SSM_PREFIX).
locals {
  ssm_prefix   = "/zerocast/api/"
  ssm_path_arn = "arn:aws:ssm:${local.aws_region}:${data.aws_caller_identity.current.account_id}:parameter${trimsuffix(local.ssm_prefix, "/")}"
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
