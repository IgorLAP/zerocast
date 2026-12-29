export type ApiErrorCode =
  | 'validation_failed'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'invalid_credentials'
  | 'invalid_token'
  | 'email_not_confirmed'
  | 'unknown_clip'
  | 'cost_lock'
  | 'run_in_progress'
  | 'daily_quota'
  | 'worker_unavailable'
  | 'email_send_failed'
  | 'internal';

/** `message` em pt-BR, pronta para exibir. */
export interface ApiError {
  statusCode: number;
  code: ApiErrorCode;
  message: string;
  /** Com `run_in_progress`: o run ativo da conta. */
  runId?: string;
}
