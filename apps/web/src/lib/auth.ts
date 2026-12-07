import { api, API_URL, ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY } from './api';

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

export interface CurrentUser {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: string;
  email_verified: boolean;
  created_at: string;
}

export function saveSession(token: TokenPair) {
  if (typeof window === 'undefined') return;
  api.setToken(token.access_token);
  localStorage.setItem(REFRESH_TOKEN_KEY, token.refresh_token);
}

export function getSession(): { accessToken: string | null; refreshToken: string | null } {
  if (typeof window === 'undefined') return { accessToken: null, refreshToken: null };
  return {
    accessToken: localStorage.getItem(ACCESS_TOKEN_KEY),
    refreshToken: localStorage.getItem(REFRESH_TOKEN_KEY),
  };
}

export function clearSession() {
  if (typeof window === 'undefined') return;
  api.clearToken();
}

async function readError(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body?.error?.message === 'string') return body.error.message;
    if (typeof body?.detail === 'string') return body.detail;
    if (Array.isArray(body?.detail) && body.detail[0]?.msg) return body.detail[0].msg as string;
  } catch {
    /* ignored */
  }
  return response.status >= 500
    ? 'O serviço de autenticação está indisponível. Tente novamente em instantes.'
    : `Não foi possível autenticar (erro ${response.status}).`;
}

export async function recoverPassword(input: { email: string } | { token: string; new_password: string }) {
  const path = 'token' in input ? '/reset-password/confirm' : '/reset-password';
  const response = await fetch(`${API_URL}/api/v1/auth${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  if (!response.ok) {
    if (response.status === 401 && 'token' in input) throw new Error('O link expirou. Solicite outro.');
    throw new Error(await readError(response));
  }
  return (await response.json() as { message: string }).message;
}

type AuthenticationResult = TokenPair | { verification_required: true };

export async function confirmEmail(token: string, password: string): Promise<void> {
  const response = await fetch(`${API_URL}/api/v1/auth/verify-email`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }),
  });
  if (response.status === 401) throw new Error('Link expirado. Entre com sua senha para solicitar outro.');
  if (!response.ok) throw new Error(await readError(response));
}

async function authenticate(path: 'login' | 'register', body: string | URLSearchParams, contentType: string) {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/v1/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    });
  } catch {
    throw new Error('Não foi possível conectar ao VesteAI. Verifique a conexão e tente novamente.');
  }
  if (!response.ok) throw new Error(await readError(response));
  const result = (await response.json()) as AuthenticationResult;
  if ('access_token' in result) saveSession(result);
  return result;
}

export function login(email: string, password: string): Promise<AuthenticationResult> {
  const body = new URLSearchParams({ username: email.trim(), password });
  return authenticate('login', body, 'application/x-www-form-urlencoded');
}

export async function register(input: {
  email: string;
  password: string;
  full_name: string;
}): Promise<AuthenticationResult> {
  return authenticate('register', JSON.stringify({ ...input, email: input.email.trim() }), 'application/json');
}

export async function fetchCurrentUser(): Promise<CurrentUser> {
  const token = getSession().accessToken;
  if (!token) throw new Error('Sessão expirada');
  api.setToken(token);
  return api.get<CurrentUser>('/auth/me');
}

export function requireSession(): string | null {
  const { accessToken } = getSession();
  if (!accessToken) {
    if (typeof window !== 'undefined') window.location.href = '/auth/login';
    return null;
  }
  api.setToken(accessToken);
  return accessToken;
}
