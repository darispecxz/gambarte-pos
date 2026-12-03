export interface LoginRequest {
  usuario: string;
  password: string;
  id_agencia: number;
}

export interface AgenciaInfo {
  id_agencia: number;
  cod_agencia: string;
  descripcion: string;
  abreviatura: string;
}

export interface UserInfo {
  cod_usuario: number;
  login: string;
  nombre: string;
  email: string;
}

export interface RolInfo {
  id_rol: number;
  descripcion: string;
}

/**
 * Datos de la sesión que el POS mantiene en memoria. El access token NO vive
 * aquí (se guarda aparte en memoria) y el refresh token NUNCA llega al cliente:
 * viaja en una cookie HttpOnly gestionada por la API.
 */
export interface AuthSession {
  user: UserInfo;
  agencia: AgenciaInfo;
  rol: RolInfo;
}

/** Cuerpo devuelto por /auth/login y /auth/refresh. */
export interface AuthResponse {
  token: string;
  expires_in: number;
  absolute_expires_at: number; // unix (segundos): tope absoluto de 8 h
  user: UserInfo;
  agencia: AgenciaInfo;
  rol: RolInfo;
}

/** Motivo por el que una sesión terminó o se bloqueó (para mensajes de UI). */
export type SessionEndReason = 'idle' | 'absoluto' | 'expirado' | 'revocado' | 'manual';
