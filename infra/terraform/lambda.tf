locals {
  lambda_name = "zerocast-api"
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${local.lambda_name}"
  retention_in_days = 14
}

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "api" {
  name               = "${local.lambda_name}-exec"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

# Logs básicos, restritos ao log group da função (criado acima, com retenção).
data "aws_iam_policy_document" "api_logs" {
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.api.arn}:*"]
  }
}

resource "aws_iam_role_policy" "api_logs" {
  name   = "logs"
  role   = aws_iam_role.api.id
  policy = data.aws_iam_policy_document.api_logs.json
}

# A API dispara as conversões (invocação assíncrona) e libera a trava de custo à mão,
# devolvendo a concorrência reservada do worker. Só no worker.
data "aws_iam_policy_document" "api_worker" {
  statement {
    actions   = ["lambda:InvokeFunction", "lambda:PutFunctionConcurrency"]
    resources = [aws_lambda_function.worker.arn]
  }
}

resource "aws_iam_role_policy" "api_worker" {
  name   = "worker-control"
  role   = aws_iam_role.api.id
  policy = data.aws_iam_policy_document.api_worker.json
}

resource "aws_lambda_function" "api" {
  function_name = local.lambda_name
  role          = aws_iam_role.api.arn
  runtime       = "nodejs24.x"
  architectures = ["arm64"]
  handler       = "index.handler"
  memory_size   = 512
  timeout       = 10

  # Limita abuso e mantém o uso dentro da cota gratuita.
  reserved_concurrent_executions = 5

  # Só para a criação; depois o CI publica o código (UpdateFunctionCode).
  filename = var.lambda_zip_path

  environment {
    variables = {
      NODE_ENV      = "production"
      APP_BASE_URL  = "https://${local.domain}"
      CORS_ORIGINS  = "https://${local.domain},https://${local.admin_domain}"
      COOKIE_DOMAIN = ".${local.domain}"
      MAILER        = "resend"
      MAIL_FROM     = "zerocast <no-reply@${local.domain}>"
      SSM_PREFIX    = local.ssm_prefix

      WORKER_INVOKER              = "aws"
      WORKER_FUNCTION_NAME        = aws_lambda_function.worker.function_name
      WORKER_TIMEOUT_S            = tostring(local.worker_timeout_s)
      WORKER_RESERVED_CONCURRENCY = tostring(var.worker_reserved_concurrency)
    }
  }

  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }

  depends_on = [
    aws_cloudwatch_log_group.api,
    aws_iam_role_policy.api_logs,
    aws_iam_role_policy.api_ssm,
    aws_iam_role_policy.api_worker,
  ]
}

# Function URL pública: quem barra o acesso direto é a API, exigindo x-origin-secret.
resource "aws_lambda_function_url" "api" {
  function_name      = aws_lambda_function.api.function_name
  authorization_type = "NONE"
}

# Com AuthType NONE, a política da função precisa liberar as duas ações
# (lambda:InvokeFunctionUrl e lambda:InvokeFunction pela Function URL).
# O console cria as duas sozinho; pela API/Terraform é preciso declarar.
resource "aws_lambda_permission" "url_public" {
  statement_id           = "FunctionURLAllowPublicAccess"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.api.function_name
  principal              = "*"
  function_url_auth_type = "NONE"
}

resource "aws_lambda_permission" "url_invoke" {
  statement_id             = "FunctionURLAllowInvokeAction"
  action                   = "lambda:InvokeFunction"
  function_name            = aws_lambda_function.api.function_name
  principal                = "*"
  invoked_via_function_url = true
}
