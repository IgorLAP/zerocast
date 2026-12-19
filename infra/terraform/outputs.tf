output "cloudfront_domain_name" {
  description = "Domínio do CloudFront (destino do CNAME api.zerocast.dev)."
  value       = aws_cloudfront_distribution.api.domain_name
}

output "cloudfront_distribution_id" {
  description = "ID da distribuição (para assinar o plano CloudFront Free no console)."
  value       = aws_cloudfront_distribution.api.id
}

output "lambda_function_name" {
  description = "Nome da função atualizada pelo CI."
  value       = aws_lambda_function.api.function_name
}

output "lambda_function_url" {
  description = "Function URL (acesso direto deve responder 403, sem x-origin-secret)."
  value       = aws_lambda_function_url.api.function_url
}

output "deploy_role_arn" {
  description = "Papel assumido pelo GitHub Actions (variável AWS_DEPLOY_ROLE_ARN do environment production)."
  value       = aws_iam_role.deploy.arn
}

output "worker_function_name" {
  description = "Lambda do worker de conversão (atualizada pelo CI)."
  value       = aws_lambda_function.worker.function_name
}

output "guard_function_name" {
  description = "Lambda da guard de custo (atualizada pelo CI)."
  value       = aws_lambda_function.guard.function_name
}

output "worker_dlq_url" {
  description = "Fila com as invocações do worker que esgotaram as tentativas."
  value       = aws_sqs_queue.worker_dlq.url
}

output "ffmpeg_layer_arn" {
  description = "Versão da layer do FFmpeg em uso pelo worker."
  value       = aws_lambda_layer_version.ffmpeg.arn
}
