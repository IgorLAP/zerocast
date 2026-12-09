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
  429: { code: 'rate_limited', message: 'Muitas tentativas. Aguarde um pouco e tente de novo.' },
};

function isCoded(body: unknown): body is { code: ApiErrorCode; message: string } {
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
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const body = exception.getResponse();
      if (isCoded(body)) return { statusCode, code: body.code, message: body.message };
      const mapped = BY_STATUS[statusCode];
      return mapped ? { statusCode, ...mapped } : { ...INTERNAL, statusCode };
    }
    // Erros do body-parser (JSON malformado etc.) chegam com `status` 400.
    if ((exception as { status?: unknown } | null)?.status === 400) {
      return { statusCode: 400, ...BY_STATUS[400]! };
    }
    this.logger.error(
      exception instanceof Error ? (exception.stack ?? exception.message) : exception,
    );
    return INTERNAL;
  }
}
