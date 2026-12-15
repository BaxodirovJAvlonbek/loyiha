'use client';
let csrf = '';
export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
export function setCsrf(value: string) { csrf = value; }
export async function apiFile(path: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(`/api${path}`, { credentials: 'same-origin', cache: 'no-store', signal });
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('hotelos:unauthorized'));
    const body = await response.json().catch(() => ({}));
    throw new ApiError(response.status, body.message ?? 'Hujjatni olishning imkoni bo‘lmadi');
  }
  return response.blob();
}
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { method, credentials: 'same-origin', cache: 'no-store',
      headers: { 'content-type': 'application/json', ...(method !== 'GET' && csrf ? { 'x-csrf-token': csrf } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw new ApiError(0, 'Xizmat bilan aloqa uzildi. So‘rov holatini qayta tekshiring'); }
  const data = await response.json().catch(() => ({ message: 'Xizmat bilan aloqa yo‘q' }));
  if (!response.ok) {
    if (response.status === 401 && !['/auth/login', '/auth/me'].includes(path)) window.dispatchEvent(new Event('hotelos:unauthorized'));
    throw new ApiError(response.status, data.message ?? 'So‘rov bajarilmadi');
  }
  return data as T;
}
