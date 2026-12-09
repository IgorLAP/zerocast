import type { Role } from './auth.js';

export interface Me {
  id: string;
  email: string;
  role: Role;
  emailConfirmed: boolean;
}

/** `updatedAt` em ISO 8601. */
export interface WatchProgress {
  filmSlug: string;
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: string;
}

export interface SaveProgressRequest {
  positionSeconds: number;
  durationSeconds: number;
}

/** `addedAt` em ISO 8601. */
export interface WatchlistItem {
  filmSlug: string;
  addedAt: string;
}
