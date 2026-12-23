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

export function resolveApiUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return API_BASE_URL ? `${API_BASE_URL}${url.startsWith('/') ? '' : '/'}${url}` : url;
}

export function createIdempotencyKey(prefix = 'op'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function apiRequest<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    idempotencyKey?: string;
  } = {}
): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError(
      'Sin conexión a internet. Verificá tu conexión para sincronizar con la nube.',
      0,
      { code: 'OFFLINE_NETWORK' }
    );
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.idempotencyKey) {
    headers['X-Idempotency-Key'] = options.idempotencyKey;
  }

  let res: Response;
  try {
    res = await fetch(resolveApiUrl(url), {
      method: options.method || 'GET',
      headers,
      cache: 'no-store',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(
      'No se pudo conectar con el servidor. Verificá tu conexión a internet e intentá nuevamente.',
      0,
      { code: 'OFFLINE_NETWORK' }
    );
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    // Distinguish non-JSON gateway/404 responses (e.g. unrouted API endpoint or outage)
    if (!isJson || data === null) {
      if (res.status === 404 || res.status === 502 || res.status === 503 || res.status === 504) {
        throw new ApiError(
          'El servicio de autenticación no está disponible en este momento. Intentá nuevamente en unos minutos.',
          res.status,
          { code: 'BACKEND_UNAVAILABLE' }
        );
      }
      throw new ApiError(
        'No se recibió una respuesta válida del servidor. Intentá nuevamente.',
        res.status,
        { code: 'INVALID_SERVER_RESPONSE' }
      );
    }

    const fallbackByStatus =
      res.status === 401
        ? 'Correo electrónico o contraseña incorrectos. Verificá tus datos e intentá nuevamente.'
        : res.status === 403
        ? 'Tu cuenta no está autorizada para acceder a esta sección.'
        : res.status === 429
        ? 'Demasiados intentos fallidos. Esperá unos minutos antes de reintentar.'
        : res.status === 503
        ? 'El servicio en la nube no está disponible temporalmente. Intentá nuevamente en unos minutos.'
        : 'No se pudo completar la operación. Intentá nuevamente.';

    throw new ApiError(data?.error || fallbackByStatus, res.status, {
      code: data?.code,
      remainingAttempts: data?.remainingAttempts,
      remainingSeconds: data?.remainingSeconds,
    });
  }

  if (!isJson || data === null) {
    throw new ApiError(
      'Respuesta inesperada del servidor de autenticación.',
      res.status,
      { code: 'INVALID_SERVER_RESPONSE' }
    );
  }

  return data as T;
}
