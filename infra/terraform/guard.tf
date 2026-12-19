locals {
  guard_name = "zerocast-guard"
}

resource "aws_cloudwatch_log_group" "guard" {
  name              = "/aws/lambda/${local.guard_name}"
  retention_in_days = 14
}

resource "aws_iam_role" "guard" {
  name               = "${local.guard_name}-exec"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "guard" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.guard.arn}:*"]
  }

  # Medição do consumo do mês: estas ações não aceitam restrição por recurso.
  statement {
    sid       = "MeasureUsage"
    actions   = ["cloudwatch:GetMetricStatistics", "lambda:ListFunctions", "sqs:ListQueues"]
    resources = ["*"]
  }

  # Trava (concorrência reservada 0) e montagem do master: só no worker.
  statement {
    sid       = "ControlWorker"
    actions   = ["lambda:PutFunctionConcurrency", "lambda:InvokeFunction"]
    resources = [aws_lambda_function.worker.arn]
  }
}

resource "aws_iam_role_policy" "guard" {
  name   = "guard"
  role   = aws_iam_role.guard.id
  policy = data.aws_iam_policy_document.guard.json
}

resource "aws_iam_role_policy" "guard_ssm" {
  name   = "ssm-read"
  role   = aws_iam_role.guard.id
  policy = data.aws_iam_policy_document.worker_ssm.json
}

resource "aws_lambda_function" "guard" {
  function_name = local.guard_name
  role          = aws_iam_role.guard.arn
  runtime       = "nodejs24.x"
  architectures = ["arm64"]
  handler       = "index.handler"
  memory_size   = 256
  timeout       = 60

  # Uma medição por vez.
  reserved_concurrent_executions = 1

  # Só para a criação; depois o CI publica o código (UpdateFunctionCode).
  filename = var.guard_zip_path

  environment {
    variables = {
      NODE_ENV              = "production"
      SSM_PREFIX            = local.worker_ssm_prefix
      WORKER_FUNCTION_NAME  = aws_lambda_function.worker.function_name
      WORKER_TIMEOUT_S      = tostring(local.worker_timeout_s)
      CLOUDFLARE_ACCOUNT_ID = var.cloudflare_account_id
    }
  }

  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }

  depends_on = [
    aws_cloudwatch_log_group.guard,
    aws_iam_role_policy.guard,
    aws_iam_role_policy.guard_ssm,
  ]
}

# Cada execução agendada conta como no máximo uma medição: sem novas tentativas assíncronas
# (uma falha repetida contaria duas vezes para a falha fechada).
resource "aws_lambda_function_event_invoke_config" "guard" {
  function_name                = aws_lambda_function.guard.function_name
  maximum_retry_attempts       = 0
  maximum_event_age_in_seconds = 1800
}

# Agendamento de hora em hora, com papel próprio que só pode invocar a guard.
data "aws_iam_policy_document" "scheduler_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_iam_role" "guard_scheduler" {
  name               = "${local.guard_name}-scheduler"
  assume_role_policy = data.aws_iam_policy_document.scheduler_assume.json
}

data "aws_iam_policy_document" "guard_scheduler" {
  statement {
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.guard.arn]
  }
}

resource "aws_iam_role_policy" "guard_scheduler" {
  name   = "invoke-guard"
  role   = aws_iam_role.guard_scheduler.id
  policy = data.aws_iam_policy_document.guard_scheduler.json
}

resource "aws_scheduler_schedule" "guard" {
  name                = "${local.guard_name}-hourly"
  description         = "Mede o consumo do mês e aciona a trava de custo do worker."
  schedule_expression = "rate(1 hour)"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.guard.arn
    role_arn = aws_iam_role.guard_scheduler.arn

    # Sem novas tentativas do agendador: um tick, uma medição.
    retry_policy {
      maximum_retry_attempts       = 0
      maximum_event_age_in_seconds = 300
    }
  }
}
