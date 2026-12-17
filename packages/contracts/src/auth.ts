export type Role = 'user' | 'demo_admin' | 'admin';

export interface RegisterRequest {
  email: string;
  password: string;
  acceptedPrivacy: true;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface ConfirmEmailRequest {
  token: string;
}

export interface DeleteAccountRequest {
  password: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  password: string;
}
