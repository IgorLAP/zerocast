locals {
  worker_name = "zerocast-worker"

  # Fonte única do timeout do worker: a API e a guard recebem o mesmo valor em WORKER_TIMEOUT_S
  # (base do vencimento das renditions `processing`).
  worker_timeout_s = 300

  # Bucket de mídia (criado à mão na fase 1, fora do Terraform).
  media_bucket = "zerocast-media"
}

resource "aws_cloudwatch_log_group" "worker" {
  name              = "/aws/lambda/${local.worker_name}"
  retention_in_days = 14
}

# FFmpeg e FFprobe estáticos para arm64: o zip traz bin/ffmpeg e bin/ffprobe, que a Lambda
# monta em /opt/bin. Um zip novo (hash diferente) publica uma versão nova da layer.
resource "aws_lambda_layer_version" "ffmpeg" {
  layer_name               = "ffmpeg"
  description              = "FFmpeg e FFprobe estáticos (arm64) em /opt/bin."
  filename                 = var.ffmpeg_layer_zip_path
  source_code_hash         = filebase64sha256(var.ffmpeg_layer_zip_path)
  compatible_runtimes      = ["nodejs24.x"]
  compatible_architectures = ["arm64"]
}

# Invocações assíncronas que esgotam as tentativas vão para cá (retenção de 14 dias).
resource "aws_sqs_queue" "worker_dlq" {
  name                      = "${local.worker_name}-dlq"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
}

resource "aws_iam_role" "worker" {
  name               = "${local.worker_name}-exec"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "worker" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.worker.arn}:*"]
  }

  # O destino on_failure da invocação assíncrona usa o papel da própria função.
  statement {
    sid       = "SendToDlq"
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.worker_dlq.arn]
  }
}

resource "aws_iam_role_policy" "worker" {
  name   = "worker"
  role   = aws_iam_role.worker.id
  policy = data.aws_iam_policy_document.worker.json
}

resource "aws_iam_role_policy" "worker_ssm" {
  name   = "ssm-read"
  role   = aws_iam_role.worker.id
  policy = data.aws_iam_policy_document.worker_ssm.json
}

resource "aws_lambda_function" "worker" {
  function_name = local.worker_name
  role          = aws_iam_role.worker.arn
  runtime       = "nodejs24.x"
  architectures = ["arm64"]
  handler       = "index.handler"
  layers        = [aws_lambda_layer_version.ffmpeg.arn]

  # Ponto de partida dentro do orçamento: uma rendition por invocação.
  memory_size = 2048
  timeout     = local.worker_timeout_s

  ephemeral_storage {
    size = 512
  }

  # Teto de conversões simultâneas. A trava de custo zera esse valor em tempo de execução
  # (a guard e a liberação manual pela API), por isso o Terraform não o reverte.
  reserved_concurrent_executions = var.worker_reserved_concurrency

  # Só para a criação; depois o CI publica o código (UpdateFunctionCode).
  filename = var.worker_zip_path

  environment {
    variables = {
      NODE_ENV      = "production"
      SSM_PREFIX    = local.worker_ssm_prefix
      R2_ACCOUNT_ID = var.cloudflare_account_id
      R2_BUCKET     = local.media_bucket
      FFMPEG_PATH   = "/opt/bin/ffmpeg"
      FFPROBE_PATH  = "/opt/bin/ffprobe"
    }
  }

  lifecycle {
    ignore_changes = [filename, source_code_hash, reserved_concurrent_executions]
  }

  depends_on = [
    aws_cloudwatch_log_group.worker,
    aws_iam_role_policy.worker,
    aws_iam_role_policy.worker_ssm,
  ]
}

# A API (e a guard, na montagem) invocam o worker de forma assíncrona: uma nova tentativa,
# no máximo 15 minutos de fila, e o que falhar vai para a DLQ.
resource "aws_lambda_function_event_invoke_config" "worker" {
  function_name                = aws_lambda_function.worker.function_name
  maximum_retry_attempts       = 1
  maximum_event_age_in_seconds = 900

  destination_config {
    on_failure {
      destination = aws_sqs_queue.worker_dlq.arn
    }
  }

  depends_on = [aws_iam_role_policy.worker]
}
