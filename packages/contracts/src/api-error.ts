export type ApiErrorCode =
  | 'validation_failed'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'invalid_credentials'
  | 'invalid_token'
  | 'internal';

/** `message` em pt-BR, pronta para exibir. */
export interface ApiError {
  statusCode: number;
  code: ApiErrorCode;
  message: string;
}
