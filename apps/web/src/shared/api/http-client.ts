export const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const isFormData = options.body instanceof FormData;
  if (!isFormData) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  const res = await fetch(`${API_URL}${path}`, { ...options, headers, credentials: "include" });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(res.status, body.message ?? "error de red", body);
  }
  if (res.status === 204) return undefined as T;
  // Algunos endpoints (ej. use-cases que devuelven Promise<void> sin
  // @HttpCode(204) explícito) responden 200 con cuerpo vacío — res.json()
  // lanza un SyntaxError real de parseo en ese caso, no solo en 204.
  return res.json().catch(() => undefined as T);
}

/** Descarga un archivo (p. ej. CSV) con la sesión actual. */
export async function apiDownload(path: string): Promise<Blob> {
  const headers = new Headers();
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  const res = await fetch(`${API_URL}${path}`, { headers, credentials: "include" });
  if (!res.ok) throw new ApiError(res.status, res.statusText);
  return res.blob();
}
