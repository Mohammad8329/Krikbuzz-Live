export type UserRole = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface HealthResponse {
  status: 'ok';
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export interface ErrorResponse {
  error: string;
  details?: string[];
}

export type SimulateAction = 'start' | 'stop' | 'step';
