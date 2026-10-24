import { postJson } from './client';

export interface LoginResult {
  token: string;
  tokenType: string;
  expiresIn: number;
}

/**
 * POST /api/auth/login：口令校验 → 签发用户令牌。
 * 错误如实透出（ApiError.code/message）：401 CREDENTIALS_INVALID / 503 JWT_CHANNEL_UNCONFIGURED / 403 RBAC_ROLE_UNKNOWN。
 */
export async function login(username: string, password: string, role: string): Promise<LoginResult> {
  return postJson<LoginResult>('/auth/login', { username, password, role });
}
