// Exact origins only. Plain HTTP is permitted solely on loopback for local reception.
export function browserOrigins(): string[] {
  const values = (process.env.WEB_ORIGINS ?? process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',').map(value => value.trim());
  return [...new Set(values.map(value => {
    const url = new URL(value);
    if (url.origin !== value || url.username || url.password || url.hostname.includes('*')
      || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
      throw new Error('WEB_ORIGINS must contain exact HTTPS origins or HTTP loopback origins');
    }
    return value;
  }))];
}

export function secureBrowserCookie(origin: string | undefined): boolean {
  // Never trust caller-supplied X-Forwarded-Proto. Login/logout are origin-guarded.
  return origin && browserOrigins().includes(origin) ? new URL(origin).protocol === 'https:' : process.env.NODE_ENV === 'production';
}
