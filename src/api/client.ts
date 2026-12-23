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

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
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
