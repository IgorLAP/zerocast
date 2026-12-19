import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { ApiError, ApiErrorCode } from '@zerocast/contracts';
import type { Response } from 'express';

const INTERNAL: ApiError = {
  statusCode: 500,
  code: 'internal',
  message: 'Erro interno. Tente novamente.',
};

const BY_STATUS: Record<number, { code: ApiErrorCode; message: string }> = {
  400: {
    code: 'validation_failed',
    message: 'Dados inválidos. Revise os campos e tente novamente.',
  },
  401: { code: 'unauthenticated', message: 'Faça login para continuar.' },
  403: { code: 'forbidden', message: 'Você não tem permissão para isso.' },
  404: { code: 'not_found', message: 'Não encontrado.' },
  413: { code: 'validation_failed', message: 'Requisição grande demais.' },
  429: { code: 'rate_limited', message: 'Muitas tentativas. Aguarde um pouco e tente de novo.' },
};

function isCoded(body: unknown): body is { code: ApiErrorCode; message: string; runId?: unknown } {
  return (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as { code?: unknown }).code === 'string' &&
    typeof (body as { message?: unknown }).message === 'string'
  );
}

/** Converte qualquer exceção no formato `ApiError`, sem vazar detalhes internos. */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const error = this.toApiError(exception);
    res.status(error.statusCode).json(error);
  }

  private toApiError(exception: unknown): ApiError {
    const error = this.build(exception);
    if (error.statusCode >= 500) {
      this.logger.error(
        exception instanceof Error ? (exception.stack ?? exception.message) : exception,
      );
    }
    return error;
  }

  private build(exception: unknown): ApiError {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const body = exception.getResponse();
      if (isCoded(body)) {
        const error: ApiError = { statusCode, code: body.code, message: body.message };
        if (typeof body.runId === 'string') error.runId = body.runId;
        return error;
      }
      return fromStatus(statusCode);
    }
    // Erros do body-parser/http-errors chegam com `status`/`statusCode` 4xx.
    const raw = exception as { status?: unknown; statusCode?: unknown } | null;
    const status = [raw?.status, raw?.statusCode].find(
      (value): value is number => typeof value === 'number' && value >= 400 && value < 500,
    );
    return status ? fromStatus(status) : INTERNAL;
  }
}

function fromStatus(statusCode: number): ApiError {
  if (statusCode >= 500) return { ...INTERNAL, statusCode };
  const mapped = BY_STATUS[statusCode];
  if (mapped) return { statusCode, ...mapped };
  return { statusCode, code: 'validation_failed', message: 'Requisição inválida.' };
}
