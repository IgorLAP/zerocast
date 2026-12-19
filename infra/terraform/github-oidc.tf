# O GitHub Actions assume o papel de deploy via OIDC (sem chave fixa).
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_policy_document" "deploy_assume" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    # Só jobs do environment production deste repositório. O repositório usa o `sub`
    # imutável do GitHub, com os IDs numéricos do dono e do repositório: um repositório
    # recriado ou renomeado com o mesmo nome não herda esta confiança. Prefixo em
    # `gh api repos/IgorLAP/zerocast/actions/oidc/customization/sub` (sub_claim_prefix).
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:IgorLAP@47355583/zerocast@1487267216:environment:production"]
    }
  }
}

resource "aws_iam_role" "deploy" {
  name               = "zerocast-api-deploy"
  assume_role_policy = data.aws_iam_policy_document.deploy_assume.json
}

data "aws_iam_policy_document" "deploy" {
  statement {
    actions = [
      "lambda:UpdateFunctionCode",
      "lambda:GetFunction",
      "lambda:GetFunctionConfiguration",
    ]
    resources = [
      aws_lambda_function.api.arn,
      aws_lambda_function.worker.arn,
      aws_lambda_function.guard.arn,
    ]
  }
}

resource "aws_iam_role_policy" "deploy" {
  name   = "lambda-code-deploy"
  role   = aws_iam_role.deploy.id
  policy = data.aws_iam_policy_document.deploy.json
}
