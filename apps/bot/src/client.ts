export class ServiceError extends Error {
  constructor(readonly status: number, message: string, readonly operation?: string) { super(message); }
}
export type InternalCall = <T>(path: string, body: unknown) => Promise<T>;
export function internalClient(baseUrl: string, secret: string): InternalCall {
  const url = new URL(baseUrl);
  if (!['http:', 'https:'].includes(url.protocol) || secret.length < 32) throw new Error('Worker connection configuration is invalid');
  return async <T>(path: string, body: unknown): Promise<T> => {
    let response: Response;
    try { response = await fetch(new URL(`/internal/${path}`, url), { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(45000), redirect: 'error' }); }
    catch { throw new ServiceError(503, 'Xizmat bilan aloqa yo‘q. Keyinroq yangilang', path); }
    if (!response.ok) {
      // Never relay internal errors, tokens, URLs or raw database/Telegram exceptions.
      const failure = response.status === 409 ? await response.json().catch(() => ({})) as { message?: unknown } : {};
      const explanation = typeof failure.message === 'string' ? failure.message : '';
      const conflict = explanation.startsWith('Maʼmuriy cheklov') ? 'Maʼmuriy cheklov: xona xizmatdan tashqari. Administratorga murojaat qiling.' : explanation.includes('oldingi yashash') ? 'Vazifa oldingi yashashga tegishli. Administrator eng oxirgi vazifani tekshirsin.' : explanation.startsWith('Xona band') ? 'Xona band yoki faol yashash mavjud. Qabulxona ketishni tekshirishi kerak.' : 'Holat o‘zgargan yoki bildirishnoma allaqachon yuborilgan. Yangilang';
      const safe = response.status === 401 ? 'Ulanish faol emas yoki kod muddati tugagan. Administratorga murojaat qiling' : response.status === 403 ? 'Bu amal uchun ruxsat yo‘q yoki urinishlar chegarasi tugagan' : response.status === 409 ? conflict : 'Amal bajarilmadi. Maʼlumotlarni yangilab, qayta urinib ko‘ring';
      throw new ServiceError(response.status, safe, path);
    }
    return await response.json() as T;
  };
}
