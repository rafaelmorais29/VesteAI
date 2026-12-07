import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import type { Garment, GarmentPage } from './types';

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
export const ACCESS_TOKEN_KEY = 'vesteai.access_token';
export const REFRESH_TOKEN_KEY = 'vesteai.refresh_token';

/**
 * Converte o caminho relativo devolvido pela API (`/media/...`) na URL
 * absoluta usada por `<img>`. URLs externas (Supabase Storage) passam direto.
 */
export function mediaUrl(path?: string | null): string | null {
  if (!path) return null;
  if (/^(https?:|blob:|data:)/.test(path)) return path;
  return `${API_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

class ApiClient {
  private client: AxiosInstance;
  private refreshRequest: Promise<string | null> | null = null;

  constructor() {
    this.client = axios.create({
      baseURL: `${API_URL}/api/v1`,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    this.client.interceptors.request.use(
      (config: InternalAxiosRequestConfig) => {
        const token = typeof window !== 'undefined' ? localStorage.getItem(ACCESS_TOKEN_KEY) : null;
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
      },
      (error) => Promise.reject(error)
    );

    this.client.interceptors.response.use(
      (response) => response,
      async (error: AxiosError) => {
        // A API devolve `{"error": {"message": "..."}}` (ou `{"detail": ...}`).
        // Guardamos a mensagem real no próprio erro para que as páginas
        // mostrem "E-mail já cadastrado" em vez de "Request failed 400".
        const payload = error.response?.data;
        if (payload && typeof payload === 'object') {
          const envelope = payload as { error?: { message?: string }; detail?: unknown };
          const fromEnvelope = typeof envelope.error?.message === 'string' ? envelope.error.message : null;
          const fromDetail = typeof envelope.detail === 'string' ? envelope.detail : null;
          const serverMessage = fromEnvelope ?? fromDetail;
          if (serverMessage) {
            error.message = serverMessage;
          }
        }

        if (error.response?.status === 401 && typeof window !== 'undefined') {
          const config = error.config as (InternalAxiosRequestConfig & { refreshed?: boolean }) | undefined;
          if (config && !config.refreshed) {
            config.refreshed = true;
            const current = localStorage.getItem(ACCESS_TOKEN_KEY);
            const token = current && config.headers.Authorization !== `Bearer ${current}`
              ? current
              : await this.refresh();
            if (token) return this.client.request(config);
          }
          this.clearToken();
          window.location.replace('/auth/login');
        }
        return Promise.reject(error);
      }
    );
  }

  setToken(token: string | null) {
    if (typeof window !== 'undefined' && token) {
      localStorage.setItem(ACCESS_TOKEN_KEY, token);
    } else if (typeof window !== 'undefined') {
      localStorage.removeItem(ACCESS_TOKEN_KEY);
    }
  }

  private async refresh() {
    if (!this.refreshRequest) {
      this.refreshRequest = this.requestNewSession().finally(() => {
        this.refreshRequest = null;
      });
    }
    return this.refreshRequest;
  }

  private async requestNewSession(): Promise<string | null> {
    const token = localStorage.getItem(REFRESH_TOKEN_KEY);
    if (!token) return null;
    try {
      const { data } = await axios.post<{ access_token: string; refresh_token: string }>(
        `${API_URL}/api/v1/auth/refresh`, null,
        { timeout: 12000, headers: { Authorization: `Bearer ${token}` } },
      );
      if (localStorage.getItem(REFRESH_TOKEN_KEY) !== token) return localStorage.getItem(ACCESS_TOKEN_KEY);
      this.setToken(data.access_token);
      localStorage.setItem(REFRESH_TOKEN_KEY, data.refresh_token);
      return data.access_token;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 401) return null;
      throw new Error('Não foi possível renovar a sessão. Tente novamente.');
    }
  }

  clearToken() {
    if (typeof window !== 'undefined') {
      localStorage.removeItem(ACCESS_TOKEN_KEY);
      localStorage.removeItem(REFRESH_TOKEN_KEY);
      localStorage.removeItem('access_token');
    }
  }

  async get<T>(url: string, params?: object) {
    const response = await this.client.get<T>(url, { params });
    return response.data;
  }

  async post<T>(url: string, data?: object) {
    const response = await this.client.post<T>(url, data, {
      timeout: url === '/ai/recommend' ? 65000 : undefined,
    });
    return response.data;
  }

  async put<T>(url: string, data?: object) {
    const response = await this.client.put<T>(url, data);
    return response.data;
  }

  async patch<T>(url: string, data?: object) {
    const response = await this.client.patch<T>(url, data);
    return response.data;
  }

  async delete<T>(url: string) {
    const response = await this.client.delete<T>(url);
    return response.data;
  }

  async upload<T>(url: string, formData: FormData, onProgress?: (progress: number) => void) {
    const response = await this.client.post<T>(url, formData, {
      timeout: 120000,
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          onProgress(Math.round((progressEvent.loaded * 100) / progressEvent.total));
        }
      },
    });
    return response.data;
  }

  async download(url: string) {
    const response = await this.client.get<Blob>(url, { responseType: 'blob' });
    const filename = /^attachment; filename="([a-z]+\.[a-z]+)"$/i.exec(
      String(response.headers['content-disposition'] ?? '')
    )?.[1];
    return { blob: response.data, filename };
  }

  async uploadPreview(url: string, data: FormData) {
    const response = await this.client.post<Blob>(url, data, {
      responseType: 'blob',
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }
}

export const api = new ApiClient();

export async function loadWardrobe(): Promise<Garment[]> {
  const result: Garment[] = [];
  for (let page = 1; ; page += 1) {
    const response = await api.get<GarmentPage>('/garments', { page, limit: 100 });
    result.push(...response.data);
    if (page >= response.meta.totalPages) return result;
  }
}
