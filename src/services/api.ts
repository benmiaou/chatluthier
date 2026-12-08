/** Base URL for API calls. Empty string for dev (relative paths), full URL for production. */
const BASE = import.meta.env.VITE_API_BASE_URL || '';

interface RequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
  credentials?: RequestCredentials;
}

type BodyInit = Blob | FormData | URLSearchParams | ReadableStream<Uint8Array> | string;
type RequestCredentials = 'omit' | 'same-origin' | 'include';

/** Error thrown by apiFetch/apiUpload on non-2xx responses. Carries status + raw body. */
export class ApiError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(path: string, status: number, body: string) {
    super(`API ${path} failed (${status}): ${body}`);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }

  /** Parsed JSON body if the error response was JSON, null otherwise */
  json(): unknown {
    try {
      return JSON.parse(this.body);
    } catch {
      return null;
    }
  }
}

/** Read the body as text, tolerating test mocks that only implement json() */
async function readBody(res: Response): Promise<string> {
  if (typeof res.text === 'function') {
    return res.text();
  }
  try {
    return JSON.stringify(await res.json());
  } catch {
    return '';
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const text = await readBody(res);
  return (text ? JSON.parse(text) : null) as T;
}

/**
 * Central fetch wrapper: always sends credentials (JWT cookies), JSON content-type
 * (unless overridden), prefixes BASE, throws ApiError on non-2xx.
 */
export async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...options?.headers },
  });
  if (!res.ok) {
    throw new ApiError(path, res.status ?? 500, await readBody(res));
  }
  return parseJson<T>(res);
}

/** Upload wrapper for multipart FormData (no JSON content-type — browser sets the boundary). */
export async function apiUpload<T>(path: string, formData: FormData, method = 'POST'): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    body: formData,
    credentials: 'include',
  });
  if (!res.ok) {
    throw new ApiError(path, res.status ?? 500, await readBody(res));
  }
  return parseJson<T>(res);
}
