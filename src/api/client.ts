export class ApiError extends Error {
  status: number;
  code?: string;
  remainingAttempts?: number;
  remainingSeconds?: number;

  constructor(
    message: string,
    status: number,
    extra?: { code?: string; remainingAttempts?: number; remainingSeconds?: number }
  ) {
    super(message);
    this.status = status;
    this.code = extra?.code;
    this.remainingAttempts = extra?.remainingAttempts;
    this.remainingSeconds = extra?.remainingSeconds;
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

function resolveApiUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return API_BASE_URL ? `${API_BASE_URL}${url.startsWith('/') ? '' : '/'}${url}` : url;
}

export async function apiRequest<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(resolveApiUrl(url), {
    method: options.method || 'GET',
    headers,
    cache: 'no-store',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data?.error || 'Error al procesar la solicitud.', res.status, {
      code: data?.code,
      remainingAttempts: data?.remainingAttempts,
      remainingSeconds: data?.remainingSeconds,
    });
  }

  return data as T;
}
